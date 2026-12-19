// Morning brief: once a day (default from 07:00, until noon) the server asks R.E.N.E.E. for a short brief and keeps it in .memory/brief.json
// (outside the vault). The agent panel shows it. She only reads here: any change she might propose is dropped, nothing is written to the vault.
// .env: BRIEF=0 turns it off, BRIEF_HOUR=7 sets the hour.
import fs from 'node:fs';
import path from 'node:path';
import { env, ROOT, todayStr } from './vault.mjs';
import { chatAsk } from './chat.mjs';

const FILE = path.join(ROOT, '.memory', 'brief.json');
const ON = env.BRIEF !== '0';
const HOUR = Math.min(11, Math.max(0, Number(env.BRIEF_HOUR || 7)));
const PROMPT = "Morning brief for today. Start straight with the content, no title or greeting. Plain text, no markdown, at most 90 words, short sentences. Cover: today's calendar events (convert times to my time zone), tasks due today and overdue ones, anything slipping or that I should not forget, and anything important and unread in my email. Skip any part with nothing in it. Do not list stats or habits unless something needs attention. Do not propose changes.";
let running = false, failedAt = 0, timer = null;

function read() { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return null; } }
function write(o) { try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(o)); } catch { /* the brief is just not kept */ } }

export function briefStatus() {
  const b = read();
  const today = !!(b && b.date === todayStr() && b.text);
  return { ok: true, on: ON, hour: HOUR, today, date: b ? b.date : '', text: today ? b.text : '', at: b ? b.at : '', seen: !!(b && b.seen) };
}
export function briefSeen() { const b = read(); if (b) { b.seen = true; write(b); } return briefStatus(); }

export async function briefRun(force = false) {
  if (running) return { ok: false, error: 'A brief is already being written.' };
  if (!force && briefStatus().today) return briefStatus();
  running = true;
  try {
    const r = await chatAsk({ text: PROMPT, web: false });
    if (!r || !r.ok || !r.text) { failedAt = Date.now(); return { ok: false, error: (r && r.error) || 'No brief came back.' }; }
    write({ date: todayStr(), text: String(r.text).trim().slice(0, 1500), at: new Date().toISOString(), seen: false });
    console.log('[brief] written (' + r.ms + ' ms)');
    return briefStatus();
  } catch (e) {
    failedAt = Date.now();
    return { ok: false, error: String((e && e.message) || e).slice(0, 240) };
  } finally { running = false; }
}

export function startBrief() {
  if (!ON || timer) return;
  timer = setInterval(() => {
    const h = new Date().getHours();
    if (h < HOUR || h >= 12 || running || Date.now() - failedAt < 15 * 60 * 1000) return;
    if (briefStatus().today) return;
    briefRun(false).catch(() => {});
  }, 60 * 1000);
  if (timer.unref) timer.unref();
}
