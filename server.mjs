// LifeOS web app server. Serves the dashboard and a small API over the vault. No dependencies.
import { chatStatus, chatAsk, chatAskStream, chatWarm } from './lib/chat.mjs';
import { agentUpload } from './lib/agent.mjs';
import { voiceAsk, voiceWarm, voiceReset } from './lib/voice.mjs';
import { gitStatus, gitSyncRun } from './lib/gitsync.mjs';
import { nativeStatus, nativeWarm, nativeStt, nativeTts } from './lib/voicenative.mjs';
import { phoneHealthList, phoneHealthSave } from './lib/phonehealth.mjs';
import * as sync from './lib/sync.mjs';
import http from 'node:http';
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { actionDone, actionDeclined } from './lib/actions.mjs';
import { autosyncStatus, autosyncSet, startAutosync } from './lib/autosync.mjs';
import { listNudges, nudgeDismiss } from './lib/nudges.mjs';
import { profileStatus, profileRun, startProfile } from './lib/profile.mjs';
import { listFacts, setProfile, forgetFact } from './lib/memory.mjs';
import { briefStatus, briefSeen, briefRun, startBrief } from './lib/brief.mjs';
import { themedFile, themeOf } from './lib/theme.mjs';
import { gymImportRun, gymImportStatus, startGymImport } from './lib/gymimport.mjs';
import { mirrorHistory, mirrorStatus } from './lib/gymmirror.mjs';
import { vaultHistory } from './lib/gymvault.mjs';
import { trainSummary } from './lib/trainsummary.mjs';
import { ROOT, VAULT, PORT, HOST, HttpError, exists, env, setTimeZone } from './lib/vault.mjs';
import { getHabits, setHabit } from './lib/habits.mjs';
import { listReviews, createReview, binReview } from './lib/reviews.mjs';
import { listTasks, createTask, editTask, setTaskDone, deleteTask } from './lib/tasks.mjs';
import { getDaily, setDaily, listEvents, createEvent, deleteEvent, editEvent } from './lib/daily.mjs';
import { listProjects, createProject, patchProject, binProject } from './lib/projects.mjs';
import { listEntries, addEntry, removeEntry, clearAll as finClearAll, clearUnreadable as finClear } from './lib/finance.mjs';
import { listHealth, addHealth, removeHealth } from './lib/healthlogs.mjs';
import { getSpiritual, addChapter, removeChapter, setPlan, addVerse } from './lib/spiritual.mjs';
import { listMma, mmaWeeks, addMma, removeMma, clearUnreadable as mmaClear } from './lib/mma.mjs';
import { listAreas, search, resolve } from './lib/areas.mjs';
import { buildGraph } from './lib/graph.mjs';
import { listLibrary, createNote, updateNote, moveNote, binNote, attachFile, detachFile, readAttachment } from './lib/library.mjs';

const PUBLIC = path.join(ROOT, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

// COOP/COEP make the page cross-origin isolated, which lets the voice models use several CPU threads (Firefox, and Chrome without WebGPU).
const ISO = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' };
const send = (res, status, body, headers = {}) => { res.writeHead(status, { 'Cache-Control': 'no-store', ...ISO, ...headers }); res.end(body); };
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8' });
async function readBody(req, limit = 1_000_000) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw new HttpError(413, 'Too large.'); chunks.push(c); }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { throw new HttpError(400, 'Bad JSON.'); }
}

async function readRaw(req, limit = 110 * 1024 * 1024) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw new HttpError(413, 'Too large.'); chunks.push(c); }
  return Buffer.concat(chunks);
}
// Everything the phone is allowed to reach. Pairing, device list and the pairing code are for the PC itself only.
async function syncApi(req, res, url) {
  const p = url.pathname, q = url.searchParams, m = req.method;
  const local = sync.isLoopback(req.socket.remoteAddress);
  if (p === '/api/sync/code' && m === 'GET') { if (!local) throw new HttpError(403, 'Only on the PC.'); return json(res, 200, sync.newPairingCode()); }
  if (p === '/api/sync/devices' && m === 'GET') { if (!local) throw new HttpError(403, 'Only on the PC.'); return json(res, 200, sync.listDevices()); }
  let r = p.match(/^\/api\/sync\/devices\/(\w+)$/);
  if (r && m === 'DELETE') { if (!local) throw new HttpError(403, 'Only on the PC.'); return json(res, 200, sync.revokeDevice(r[1])); }
  if (p === '/api/sync/pair' && m === 'POST') return json(res, 200, sync.pairDevice(await readBody(req, 10_000)));
  const dev = sync.authDevice(req);
  if (p === '/api/sync/info' && m === 'GET') return json(res, 200, sync.info());
  if (p === '/api/sync/manifest' && m === 'GET') return json(res, 200, sync.manifest());
  if (p === '/api/sync/plan' && m === 'POST') return json(res, 200, sync.plan(await readBody(req, 20_000_000), dev));
  if (p === '/api/sync/file' && m === 'GET') { const f = sync.readFile(q.get('path')); return send(res, 200, f.buf, { 'Content-Type': 'application/octet-stream', 'X-Hash': f.hash }); }
  if (p === '/api/sync/file' && m === 'PUT') return json(res, 200, sync.writeFile(q.get('path'), q.get('expect') || 'none', await readRaw(req), q.get('hash')));
  if (p === '/api/sync/resolve' && m === 'POST') return json(res, 200, sync.resolve(q.get('path'), q.get('base'), await readRaw(req)));
  if (p === '/api/sync/bin' && m === 'POST') { const b = await readBody(req, 100_000); return json(res, 200, sync.binOnPc(b.path, b.expect)); }
  if (p === '/api/sync/done' && m === 'POST') return json(res, 200, sync.finish(dev));
  throw new HttpError(404, 'No such endpoint.');
}

async function api(req, res, url) {
  const p = url.pathname, q = url.searchParams, m = req.method;
  if (p === '/api/chat/status' && m === 'GET') return json(res, 200, await chatStatus());
  if (p === '/api/agent/upload' && m === 'POST') return json(res, 200, agentUpload(await readBody(req, 30_000_000)));
  if (p === '/api/actions/done' && m === 'POST') return json(res, 200, actionDone(await readBody(req, 4000)));
  if (p === '/api/actions/declined' && m === 'POST') return json(res, 200, actionDeclined(await readBody(req, 4000)));
  if (p === '/api/tz' && m === 'POST') { if (!sync.isLoopback(req.socket.remoteAddress)) return json(res, 403, { error: 'Local only.' }); const b = await readBody(req, 500); return json(res, 200, setTimeZone(b && b.tz)); }
  if (p === '/api/nudges' && m === 'GET') return json(res, 200, listNudges());
  if (p === '/api/nudges/dismiss' && m === 'POST') { const b = await readBody(req, 500); return json(res, 200, nudgeDismiss(b && b.id)); }
  if (p === '/api/memory' && m === 'GET') { if (!sync.isLoopback(req.socket.remoteAddress)) throw new HttpError(403, 'Only on this device.'); return json(res, 200, { ...profileStatus(), facts: listFacts().map((f) => ({ id: f.id, text: f.text, date: f.date })) }); }
  if (p === '/api/memory/profile' && m === 'POST') { if (!sync.isLoopback(req.socket.remoteAddress)) throw new HttpError(403, 'Only on this device.'); const b = await readBody(req, 5000); setProfile(b && b.text); return json(res, 200, profileStatus()); }
  if (p === '/api/memory/profile/refresh' && m === 'POST') { if (!sync.isLoopback(req.socket.remoteAddress)) throw new HttpError(403, 'Only on this device.'); return json(res, 200, await profileRun(true)); }
  if (p === '/api/memory/forget' && m === 'POST') { if (!sync.isLoopback(req.socket.remoteAddress)) throw new HttpError(403, 'Only on this device.'); const b = await readBody(req, 500); return json(res, 200, { ok: forgetFact(b && b.id) }); }
  if (p === '/api/brief' && m === 'GET') return json(res, 200, briefStatus());
  if (p === '/api/brief/seen' && m === 'POST') return json(res, 200, briefSeen());
  if (p === '/api/brief/run' && m === 'POST') { if (!sync.isLoopback(req.socket.remoteAddress)) throw new HttpError(403, 'Only on this device.'); return json(res, 200, await briefRun(q.get('force') === '1')); }
  if (p === '/api/autosync' && m === 'GET') return json(res, 200, autosyncStatus());
  if (p === '/api/autosync' && m === 'POST') { const b = await readBody(req, 2000); return json(res, 200, autosyncSet(!!(b && b.on))); }
  if (p === '/api/gymimport/status' && m === 'GET') return json(res, 200, gymImportStatus());
  if (p === '/api/gym/history' && m === 'GET') {
    // the phone reads the GymMane backup; a PC (no backup file) builds the same thing from the vault notes
    const lim = Number(q.get('limit')) || 400;
    return json(res, 200, mirrorStatus().sessions ? mirrorHistory(lim) : vaultHistory(lim));
  }
  if (p === '/api/train/summary' && m === 'GET') return json(res, 200, trainSummary(Number(q.get('weeks')) || 17));
  if (p === '/api/gymimport/run' && m === 'POST') return json(res, 200, gymImportRun({ repair: q.get('repair') }));
  if (p === '/api/gitsync/status' && m === 'GET') return json(res, 200, await gitStatus());
  if (p === '/api/gitsync/run' && m === 'POST') return json(res, 200, await gitSyncRun({ confirm: q.get('confirm') === '1' }));
  if (p === '/api/voice/native' && m === 'GET') { const st = nativeStatus(); if (st.ok) nativeWarm(); return json(res, 200, st); }
  if (p === '/api/voice/stt' && m === 'POST') return json(res, 200, await nativeStt(await readRaw(req, 4_000_000)));
  if (p === '/api/voice/tts' && m === 'POST') { const r = await nativeTts(await readBody(req, 20_000)); return send(res, 200, r.buf, { 'Content-Type': 'application/octet-stream', 'X-Sample-Rate': String(r.sampleRate) }); }
  if (p === '/api/voice/timing' && m === 'POST') { const b = (await readBody(req, 2000)) || {}; const c = (v) => String(v == null ? '' : v).replace(/[^\w .,:;()+\-]/g, '').slice(0, 260); console.log('[voice timing] ' + c(b.line) + ' | listening: ' + c(b.stt) + ', speaking: ' + c(b.tts) + ', waits ' + c(b.endMs) + ' ms of quiet to end your turn'); return json(res, 200, { ok: true }); }
  if (p === '/api/voice/warm' && m === 'POST') return json(res, 200, await voiceWarm());
  if (p === '/api/voice/reset' && m === 'POST') return json(res, 200, voiceReset());
  if (p === '/api/voice/ask' && m === 'POST') return voiceAsk(await readBody(req, 20_000), req, res);
  if (p === '/api/chat' && m === 'POST') return json(res, 200, await chatAsk(await readBody(req)));
  if (p === '/api/chat/warm' && m === 'POST') return json(res, 200, await chatWarm());
  if (p === '/api/chat/stream' && m === 'POST') return chatAskStream(await readBody(req), req, res);
  if (p === '/api/health') return json(res, 200, { ok: exists(path.join(VAULT, '1 Human')), vault: VAULT });
  if (p === '/api/habits' && m === 'GET') return json(res, 200, getHabits(q.get('from'), q.get('to')));
  if (p === '/api/habits' && m === 'POST') return json(res, 200, setHabit(await readBody(req)));
  if (p === '/api/reviews' && m === 'GET') return json(res, 200, listReviews());
  if (p === '/api/reviews' && m === 'POST') return json(res, 200, createReview(await readBody(req)));
  const del = p.match(/^\/api\/reviews\/([\w-]+)$/);
  if (del && m === 'DELETE') return json(res, 200, binReview(del[1]));
  // tasks
  if (p === '/api/tasks' && m === 'GET') return json(res, 200, listTasks());
  if (p === '/api/tasks' && m === 'POST') return json(res, 200, createTask(await readBody(req)));
  let r = p.match(/^\/api\/tasks\/([^/]+)$/);
  if (r && m === 'DELETE') return json(res, 200, deleteTask(decodeURIComponent(r[1])));
  if (r && m === 'PATCH') {
    const b = await readBody(req), tid = decodeURIComponent(r[1]);
    if (['title', 'dueKey', 'time', 'priority', 'project', 'repeat'].some((k) => k in b)) return json(res, 200, editTask(tid, b)); // edit the task
    return json(res, 200, setTaskDone(tid, !!b.done)); // tick or untick it
  }
  // daily text + appointments
  if (p === '/api/daily' && m === 'GET') return json(res, 200, getDaily(q.get('date')));
  if (p === '/api/daily' && m === 'POST') return json(res, 200, setDaily(await readBody(req)));
  if (p === '/api/events' && m === 'GET') return json(res, 200, listEvents(q.get('from'), q.get('to')));
  if (p === '/api/events' && m === 'POST') return json(res, 200, createEvent(await readBody(req)));
  r = p.match(/^\/api\/events\/([^/]+)$/);
  if (r && m === 'PATCH') return json(res, 200, editEvent(decodeURIComponent(r[1]), await readBody(req)));
  if (r && m === 'DELETE') return json(res, 200, deleteEvent(decodeURIComponent(r[1])));
  // projects
  if (p === '/api/projects' && m === 'GET') return json(res, 200, listProjects());
  if (p === '/api/projects' && m === 'POST') return json(res, 200, createProject(await readBody(req)));
  r = p.match(/^\/api\/projects\/([^/]+)$/);
  if (r && m === 'PATCH') return json(res, 200, patchProject(decodeURIComponent(r[1]), await readBody(req)));
  if (r && m === 'DELETE') return json(res, 200, binProject(decodeURIComponent(r[1])));
  // finances
  if (p === '/api/finance' && m === 'GET') return json(res, 200, listEntries());
  if (p === '/api/finance/clear' && m === 'POST') { if (!sync.isLoopback(req.socket.remoteAddress)) throw new HttpError(403, 'Only on this device.'); if (q.get('confirm') !== '1') throw new HttpError(400, 'Add ?confirm=1 to empty the Finances log.'); return json(res, 200, finClearAll()); }
  if (p === '/api/finance/unreadable/clear' && m === 'POST') return json(res, 200, finClear());
  if (p === '/api/finance' && m === 'POST') return json(res, 200, addEntry(await readBody(req)));
  r = p.match(/^\/api\/finance\/([^/]+)$/);
  if (r && m === 'DELETE') return json(res, 200, removeEntry(decodeURIComponent(r[1])));
  // health logs
  if (p === '/api/health/phone' && m === 'GET') return json(res, 200, phoneHealthList(q.get('days')));
  if (p === '/api/health/phone' && m === 'POST') return json(res, 200, phoneHealthSave(await readBody(req, 10_000)));
  if (p === '/api/healthlog' && m === 'GET') return json(res, 200, listHealth());
  r = p.match(/^\/api\/healthlog\/(lifts|runs|pt|rec)(?:\/([^/]+))?$/);
  if (r && m === 'POST' && !r[2]) return json(res, 200, addHealth(r[1], await readBody(req)));
  if (r && m === 'DELETE' && r[2]) return json(res, 200, removeHealth(r[1], decodeURIComponent(r[2])));
  // MMA training log
  if (p === '/api/mma' && m === 'GET') return json(res, 200, Object.assign(listMma(), mmaWeeks(Number(q.get('weeks')) || 12)));
  if (p === '/api/mma/unreadable/clear' && m === 'POST') return json(res, 200, mmaClear());
  if (p === '/api/mma' && m === 'POST') return json(res, 200, addMma(await readBody(req)));
  r = p.match(/^\/api\/mma\/([^/]+)$/);
  if (r && m === 'DELETE') return json(res, 200, removeMma(decodeURIComponent(r[1])));
  // Spiritual tracker (Prayer and Meditation come from the daily-note habits)
  if (p === '/api/spiritual' && m === 'GET') return json(res, 200, getSpiritual(Number(q.get('days')) || 28));
  if (p === '/api/spiritual/read' && m === 'POST') return json(res, 200, addChapter(await readBody(req)));
  if (p === '/api/spiritual/plan' && m === 'POST') return json(res, 200, setPlan(await readBody(req)));
  if (p === '/api/spiritual/memorize' && m === 'POST') return json(res, 200, addVerse(await readBody(req)));
  r = p.match(/^\/api\/spiritual\/read\/([^/]+)$/);
  if (r && m === 'DELETE') return json(res, 200, removeChapter(decodeURIComponent(r[1])));
  // library notes
  if (p === '/api/areas' && m === 'GET') return json(res, 200, listAreas());
  if (p === '/api/resolve' && m === 'GET') return json(res, 200, resolve(q.get('name')));
  if (p === '/api/search' && m === 'GET') return json(res, 200, search(q.get('q')));
  if (p === '/api/graph' && m === 'GET') return json(res, 200, buildGraph());
  if (p === '/api/lib' && m === 'GET') return json(res, 200, listLibrary(q.get('domain')));
  if (p === '/api/lib' && m === 'POST') return json(res, 200, createNote(await readBody(req)));
  r = p.match(/^\/api\/lib\/([^/]+)$/);
  if (r && m === 'PATCH') return json(res, 200, updateNote(decodeURIComponent(r[1]), await readBody(req)));
  if (r && m === 'DELETE') return json(res, 200, binNote(decodeURIComponent(r[1])));
  r = p.match(/^\/api\/lib\/([^/]+)\/move$/);
  if (r && m === 'POST') return json(res, 200, moveNote(decodeURIComponent(r[1]), await readBody(req)));
  r = p.match(/^\/api\/lib\/([^/]+)\/files$/);
  if (r && m === 'POST') return json(res, 200, attachFile(decodeURIComponent(r[1]), await readBody(req, 30_000_000)));
  if (r && m === 'DELETE') return json(res, 200, detachFile(decodeURIComponent(r[1]), q.get('name')));
  if (p === '/api/file' && m === 'GET') { const abs = readAttachment(q.get('p')); return send(res, 200, fs.readFileSync(abs), { 'Content-Type': TYPES[path.extname(abs).toLowerCase()] || (abs.toLowerCase().endsWith('.pdf') ? 'application/pdf' : /\.jpe?g$/i.test(abs) ? 'image/jpeg' : /\.gif$/i.test(abs) ? 'image/gif' : /\.webp$/i.test(abs) ? 'image/webp' : 'application/octet-stream') }); }
  throw new HttpError(404, 'No such endpoint.');
}

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const abs = path.join(PUBLIC, path.normalize(p));
  if (!abs.startsWith(PUBLIC + path.sep) || !exists(abs) || fs.statSync(abs).isDirectory()) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
  // no-cache = the app asks again every time (so a page that was updated is never shown from an old copy), but with an ETag the answer is a tiny 304
  // when nothing changed (no re-download, and the browser can keep its compiled copy of the scripts), and big text files are sent gzipped.
  const base = path.basename(abs);
  const themed = (base.endsWith('.html') || base === 'shell.css' || /^(support|vsync|noteed|agent|dock)\.js$/.test(base));
  const light = themed && themeOf(req) === 'light';
  const st = fs.statSync(abs);
  const tag = '"' + st.mtimeMs.toString(36) + '-' + st.size.toString(36) + (light ? '-L' + BOOT : '') + '"';
  const type = TYPES[path.extname(abs)] || 'application/octet-stream';
  const hdr = { 'Content-Type': type, 'Cache-Control': p.startsWith('/fonts/') ? 'public, max-age=31536000, immutable' : 'no-cache', ETag: tag, ...(themed ? { 'Vary': 'Cookie, Accept-Encoding' } : { 'Vary': 'Accept-Encoding' }) };
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, { ...ISO, ...hdr }); return res.end(); }
  let body = light ? themedFile(abs) : fs.readFileSync(abs);
  if (/gzip/.test(req.headers['accept-encoding'] || '') && /^(text|application\/(json|javascript|manifest))|svg/.test(type) && body.length > 1024) {
    let gz = GZ.get(tag); if (!gz) { gz = zlib.gzipSync(body); if (GZ.size > 200) GZ.clear(); GZ.set(tag, gz); }
    body = gz; hdr['Content-Encoding'] = 'gzip';
  }
  send(res, 200, body, hdr);
}
const BOOT = Date.now().toString(36); const GZ = new Map();

// Optional idle stop (phone): IDLE_EXIT_MIN in .env. The server exits after that many minutes with no request at all.
// The Android app sends /api/health every 30 s while it is open, so it counts as activity; 0 or unset = never stop.
const IDLE_MIN = Number(env.IDLE_EXIT_MIN || 0);
let lastHit = Date.now(), inFlight = 0;
if (IDLE_MIN > 0) setInterval(() => {
  if (inFlight === 0 && Date.now() - lastHit > IDLE_MIN * 60000) { console.log('Idle for ' + IDLE_MIN + ' min, stopping. Start it again any time.'); process.exit(0); }
}, 30000).unref();

const server = http.createServer(async (req, res) => {
  lastHit = Date.now(); inFlight++;
  res.on('close', () => { inFlight--; lastHit = Date.now(); });
  try {
    const url = new URL(req.url, 'http://x');
    // Other devices on the network may only talk to the sync. Everything else (the dashboard and its API) stays on this PC.
    if (!sync.isLoopback(req.socket.remoteAddress) && !url.pathname.startsWith('/api/sync/')) return json(res, 403, { error: 'Only the LifeOS sync can be reached from other devices.' });
    // a web page on the internet must not be able to talk to this PC through the browser (DNS rebinding)
    if (sync.isLoopback(req.socket.remoteAddress) && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || '')) return json(res, 403, { error: 'Open LifeOS at http://localhost:' + PORT });
    if (url.pathname.startsWith('/api/sync/')) return await syncApi(req, res, url);
    if (url.pathname.startsWith('/api/')) {
      const t0 = Date.now();
      res.on('finish', () => { const ms = Date.now() - t0; if (ms > 400) console.log('slow: ' + req.method + ' ' + url.pathname + ' ' + ms + ' ms'); });
      return await api(req, res, url);
    }
    if (url.pathname === '/rich.mjs') return send(res, 200, fs.readFileSync(path.join(ROOT, 'lib', 'rich.mjs')), { 'Content-Type': 'text/javascript; charset=utf-8' });
    return serveStatic(req, res, url);
  } catch (e) {
    if (e instanceof HttpError) return json(res, e.status, { error: e.message, ...(e.extra || {}) });
    console.error(e);
    return json(res, 500, { error: 'Something went wrong on the server.' });
  }
});
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? 'Port ' + PORT + ' is already in use. LifeOS is probably already running: close the other window, then start again.' : e); process.exit(1); });
// one stray error in a callback must not stop the whole server (on the phone nobody is watching it)
process.on('uncaughtException', (e) => console.error('[server] uncaught error:', e && e.stack || e));
process.on('unhandledRejection', (e) => console.error('[server] unhandled rejection:', e && e.stack || e));

server.listen(PORT, HOST, () => {
  console.log(`LifeOS is running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Vault: ${VAULT}`);
  if (HOST !== '127.0.0.1' && HOST !== 'localhost') console.log('Phone sync is on: other devices on this network can reach the sync only (not the dashboard). Pair a phone at http://localhost:' + PORT + '/sync.html');
  if (!exists(path.join(VAULT, '1 Human'))) console.log('WARNING: no "1 Human" folder found there. Check VAULT_PATH in .env.');
  startAutosync();
  startBrief();
  startProfile();
  startGymImport();
});
