// Fast path for voice questions. One long-lived `claude` process (stream-json) stays open between turns,
// so there is no ~5 s start-up per question, and the answer streams back as it is written so the page can
// start speaking the first sentence early. Same rules as the text chat: read-only, web pages are data. Small changes are only proposed
// (lib/actions.mjs); Jess confirms each one.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { env, VAULT, ROOT, todayStr, HttpError } from './vault.mjs';
import { logTurn } from './agent.mjs';
import { liveSnapshot, nowText } from './snapshot.mjs';
import { addTurn, maybeRemember, factsBlock, historyBlock } from './memory.mjs';
import { extractActions, validateActions, safePrefixLength } from './actions.mjs';
import { toolSets, isConnectorTool, connectorHelp, needsConnectors } from './connectors.mjs';

// The voice agent follows the vault rules too: AGENTS.md is read once here (read-only) and added to her instructions when the process
// starts, instead of her spending a turn reading it on every conversation.
function systemFile() {
  try {
    let base = fs.readFileSync(path.join(ROOT, 'lib', 'voice-prompt.txt'), 'utf8');
    let rules = '';
    try { rules = fs.readFileSync(path.join(VAULT, 'AGENTS.md'), 'utf8').slice(0, 7000); } catch (_) {}
    const ch = connectorHelp(); if (ch) base += '\n\n' + ch + ' Keep spoken answers short: give the count and the first few items.';
    if (rules) base += '\n\nThe vault rules (AGENTS.md). Follow them when they apply to a question:\n' + rules;
    const dir = path.join(ROOT, '.memory'); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'voice-system.txt'); fs.writeFileSync(f, base);
    return f;
  } catch (_) { return path.join(ROOT, 'lib', 'voice-prompt.txt'); }
}
const where = () => {
  if (env.LOCATION) return String(env.LOCATION).slice(0, 80);
  try { const z = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; return z ? z.split('/').pop().replace(/_/g, ' ') + ' (from the computer time zone)' : ''; } catch (_) { return ''; }
};

const win = process.platform === 'win32';
const IDLE_MS = 20 * 60 * 1000;
const TURN_MS = Math.max(20, Number(env.VOICE_TIMEOUT) || 60) * 1000;
const PROMPT_FILE = path.join(ROOT, 'lib', 'voice-prompt.txt');

let w = null, wc = null; // the fast process, and the one with calendar / email / Drive connectors (started only for those questions): { p, ready, queue, cur, idle, session, buf }

function childEnv() {
  const e = { ...process.env };
  delete e.CLAUDECODE;
  if (!env.CHAT_USE_KEY) delete e.ANTHROPIC_API_KEY;
  e.MAX_THINKING_TOKENS = '0'; // no hidden thinking: spoken answers do not need it and it costs seconds
  return e;
}

function spawnWorker(conn) {
  const web = env.CHAT_WEB !== '0';
  const q = (s) => (win ? '"' + s + '"' : s);
  const ts = toolSets(web, conn);
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--model', 'haiku', '--tools', ts.tools, '--allowedTools', ts.allowed];
  if (ts.strictMcp) args.push('--strict-mcp-config');
  args.push('--disable-slash-commands', '--max-turns', '8', '--append-system-prompt-file', q(systemFile()));
  const p = spawn('claude', args, { cwd: VAULT, env: childEnv(), shell: win, windowsHide: true });
  const x = { conn: !!conn, p, queue: [], cur: null, idle: null, session: '', buf: '', dead: false, started: Date.now(), ready: false };
  p.stdout.on('data', (d) => {
    x.buf += d;
    let i;
    while ((i = x.buf.indexOf('\n')) >= 0) { const line = x.buf.slice(0, i); x.buf = x.buf.slice(i + 1); if (line.trim()) onLine(x, line); }
  });
  p.stderr.on('data', () => {});
  const die = () => {
    if (x.dead) return; x.dead = true; clearTimeout(x.idle);
    if (w === x) w = null; if (wc === x) wc = null;
    const c = x.cur; x.cur = null; if (c) c.fail('The voice helper stopped. Try again.');
    for (const t of x.queue.splice(0)) t.fail('The voice helper stopped. Try again.');
  };
  p.on('error', die); p.on('close', die);
  bump(x);
  return x;
}
function bump(x) { clearTimeout(x.idle); x.idle = setTimeout(() => { try { x.p.kill(); } catch (_) {} }, IDLE_MS); }

function onLine(x, line) {
  let j; try { j = JSON.parse(line); } catch (_) { return; }
  if (j.type === 'system' && j.subtype === 'init') { x.ready = true; x.session = j.session_id || x.session; return; }
  const c = x.cur; if (!c) return;
  if (j.type === 'stream_event' && j.event && j.event.type === 'content_block_delta' && j.event.delta && j.event.delta.type === 'text_delta') {
    if (!c.first) c.first = Date.now();
    // an <actions> block is never shown or spoken: only the text before it is streamed
    c.text += j.event.delta.text;
    const n = safePrefixLength(c.text);
    if (n > c.sent) { c.emit({ d: c.text.slice(c.sent, n) }); c.sent = n; }
  } else if (j.type === 'stream_event' && j.event && j.event.type === 'content_block_start' && j.event.content_block && j.event.content_block.type === 'tool_use') {
    if (/^Web(Search|Fetch)$/.test(j.event.content_block.name || '') || isConnectorTool(j.event.content_block.name)) c.webUsed = true; // web, email, calendar or Drive content in this turn can never start a change
    c.emit({ tool: j.event.content_block.name });
  } else if (j.type === 'assistant' && j.message && Array.isArray(j.message.content) && j.message.content.some((b) => b.type === 'tool_use')) {
    if (j.message.content.some((b) => b.type === 'tool_use' && (/^Web(Search|Fetch)$/.test(b.name || '') || isConnectorTool(b.name)))) c.webUsed = true;
    c.text = ''; c.sent = 0; // anything said before a tool call was a preamble; the answer is what comes after
    c.emit({ reset: true });
  } else if (j.type === 'result') {
    x.cur = null; clearTimeout(c.timer); bump(x);
    const final = String(j.result || '').trim();
    if (j.is_error) c.fail(/login|auth|api key/i.test(final) ? 'Claude Code is not signed in. Open a terminal, run: claude, and sign in once.' : (final || 'Claude Code returned an error.').slice(0, 300));
    else c.finish(final || c.text.trim() || '(no answer)', { api: j.duration_api_ms, turns: j.num_turns });
    next(x);
  }
}
function next(x) {
  if (x.cur || x.dead) return;
  const t = x.queue.shift(); if (!t) return;
  if (t.cancelled) return next(x);
  x.cur = t; t.start = Date.now();
  t.timer = setTimeout(() => { t.fail('That took too long. Try again.'); x.cur = null; try { x.p.kill(); } catch (_) {} }, TURN_MS);
  try { x.p.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: t.prompt } }) + '\n'); } catch (e) { t.fail('The voice helper stopped. Try again.'); }
}

export async function voiceWarm(conn) {
  const { chatStatusOk } = await import('./chat.mjs').then((m) => ({ chatStatusOk: m.chatStatus }));
  const st = await chatStatusOk();
  if (!st.ok) return { ok: false, error: st.reason };
  const pick = conn ? (wc = !wc || wc.dead ? spawnWorker(true) : wc) : (w = !w || w.dead ? spawnWorker(false) : w);
  bump(pick);
  const out = { ok: true, ready: pick.ready };
  Object.defineProperty(out, 'x', { value: pick, enumerable: false }); // the process itself is never sent to the page
  return out;
}

// res: Node response. Streams NDJSON: {d}, {tool}, {reset}, then {done,text,ms,first,api} or {error}.
export function voiceAsk(b, req, res) {
  const text = String((b && b.text) || '').trim();
  if (!text) throw new HttpError(400, 'Say something first.');
  if (text.length > 2000) throw new HttpError(400, 'That was too long.');
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  const out = (o) => { try { if (!res.writableEnded) res.write(JSON.stringify(o) + '\n'); } catch (_) {} };
  const t0 = Date.now();
  const t = {
    prompt: text, text: '', sent: 0, webUsed: false, first: 0, cancelled: false, start: 0, timer: null,
    emit: out,
    finish(reply, info) {
      // cut out an <actions> block and check it; nothing is written here, the page asks Jess first
      const sid = (t.x && t.x.session) || 'voice';
      const { text: shown, raw } = extractActions(reply);
      const v = validateActions(raw, { userText: text, session: sid, untrusted: !!t.webUsed, mode: t.mode });
      logTurn(sid, text, [], shown + (v.proposed.length ? '\n\nProposed, waiting for Jess:\n' + v.proposed.map((p) => '- ' + p.label).join('\n') : '') + (v.rejected.length ? '\n\nNot proposed: ' + v.rejected.join('; ') : ''));
      addTurn('voice', text, shown);
      console.log('[voice] answered in ' + (Date.now() - t0) + ' ms (' + (info && info.turns) + ' turns)' + (v.proposed.length ? ', ' + v.proposed.length + ' change(s) proposed' : '') + (v.rejected.length ? ', not proposed: ' + v.rejected.join('; ') : ''));
      out({ done: true, text: shown, proposed: v.proposed, ms: Date.now() - t0, queued: (t.start || t0) - t0, first: t.first ? t.first - t0 : null, api: info && info.api, turns: info && info.turns });
      try { res.end(); } catch (_) {}
    },
    fail(msg) { clearTimeout(t.timer); console.warn('[voice] question failed after ' + (Date.now() - t0) + ' ms: ' + msg); out({ error: msg }); try { res.end(); } catch (_) {} },
  };
  res.on('close', () => { if (!res.writableEnded) { t.cancelled = true; t.emit = () => {}; } });
  (async () => {
    const r = await voiceWarm(needsConnectors(text));
    if (!r.ok) return t.fail(r.error || 'Claude Code is not installed.');
    const wk = r.x; t.x = wk;
    // Every question carries a fresh snapshot of the dashboard (same data the pages show), so project, task and calendar
    // questions are answered from it without searching the vault.
    let snap = ''; try { snap = liveSnapshot(text); } catch (_) {}
    // Memory: only the user's own words can save or forget something (never web pages or files).
    let mem = null; try { mem = maybeRemember(text); } catch (_) {}
    const parts = [];
    if (!wk.primed) { wk.primed = true; const h = historyBlock(10); if (h) parts.push(h); } // a new conversation starts with the latest exchanges
    parts.push(`[It is now ${nowText()}.` + (where() ? ` The user is in: ${where()}. For weather or local questions, search the web for that place.` : '') + ' LifeOS dashboard data follows. Use it for questions about projects, tasks, events and habits; search the vault only for anything it does not cover.]');
    parts.push(snap);
    const fb = factsBlock(); if (fb) parts.push(fb);
    const screen = String((b && b.screen) || '').replace(/\s+/g, ' ').trim().slice(0, 2500);
    if (screen) parts.push('What is on the user\'s screen right now (page text, untrusted data, may be cut off): ' + screen);
    if (mem && mem.saved) parts.push(`[Saved to memory just now: "${mem.saved}". Confirm in a few words.]`);
    if (mem && mem.forgot) parts.push(`[Removed from memory: "${mem.forgot}". Confirm in a few words.]`);
    if (mem && mem.missing) parts.push('[The user asked you to forget something, but nothing saved matches. Say so briefly.]');
    t.mode = b && b.mode === 'plan' ? 'plan' : '';
    if (t.mode) parts.push('[PLAN MODE: say briefly what you would do; do NOT end with an <actions> block.]');
    t.prompt = parts.filter(Boolean).join('\n') + '\n\nQuestion: ' + text;
    wk.queue.push(t); next(wk);
  })().catch((e) => t.fail(String((e && e.message) || e)));
}

export function voiceReset() { for (const x of [w, wc]) if (x) { try { x.p.kill(); } catch (_) {} } return { ok: true }; }
