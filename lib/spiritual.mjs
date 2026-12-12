// Spiritual tracker. Reading chapters, the reading plan and the verse are the app's own log (2 Machine/07 App Data/spiritual.<device>.jsonl); the old notes below are read once.
// Spiritual tracker (old note formats, imported once). Practices come from where they already live:
//   Prayer = the daily notes' ## Habits checkbox (the Home habit tracker writes it; nothing is copied).
//   Reflection = the day's ## Reflections text in the daily note (done when it has words; nothing is copied).
//   Scripture = one line per finished chapter in 1 Human/06 Spiritual/Tracker/Reading/Reading.md
//     ## Plan   - book: John, chapters: 21
//     ## Log    - 2026-11-22 -- chapter: John 7
//   To memorize = 1 Human/06 Spiritual/Tracker/Memorize/Memorize.md, ## Verses   - 2026-11-22 -- John 15:5 -- the verse text (the newest line is the current one)
import { h8, section, vp, exists, readNote, todayStr, isDate, HttpError } from './util.mjs';
import * as store from './store.mjs';
import { addDays } from './vault.mjs';
import { getHabits } from './habits.mjs';
import { getDaily } from './daily.mjs';

const readingNote = () => vp('1 Human', '06 Spiritual', 'Tracker', 'Reading', 'Reading.md');
const memoNote = () => vp('1 Human', '06 Spiritual', 'Tracker', 'Memorize', 'Memorize.md');
const CHAP = /^\s*-\s+(\d{4}-\d{2}-\d{2})\s+--\s+chapter:\s*(.+?)\s+(\d{1,3})\s*$/i;
const PLAN = /^\s*-\s+book:\s*(.+?)\s*,\s*chapters:\s*(\d{1,3})\s*$/i;
const VERSE = /^\s*-\s+(\d{4}-\d{2}-\d{2})\s+--\s+(.+?)\s+--\s+(.+?)\s*$/;
const one = (s) => String(s || '').replace(/[\r\n\[\]]+/g, ' ').replace(/\s+/g, ' ').trim();

const LOG = 'spiritual';
function lines(abs) { return exists(abs) ? readNote(abs).text.split('\n') : []; }
// The old notes are read ONCE, to bring their lines into the app's log (lib/store.mjs); after that nothing reads or writes them.
function legacyScan() {
  const out = { chapters: [], verses: [], plan: null };
  const l = lines(readingNote()); const seen = {};
  const ps = section(l, /^##\s+Plan\b/i);
  if (ps) for (let i = ps[0] + 1; i < ps[1]; i++) { const m = l[i].match(PLAN); if (m) { out.plan = { book: m[1], chapters: Number(m[2]) }; break; } }
  const cs = section(l, /^##\s+Log\b/i);
  if (cs) for (let i = cs[0] + 1; i < cs[1]; i++) { const m = l[i].match(CHAP); if (m) { const k = h8(l[i].trim()); seen[k] = (seen[k] || 0) + 1; out.chapters.push({ id: 'old-' + k + '-' + seen[k], date: m[1], book: m[2], chapter: Number(m[3]) }); } }
  const v = lines(memoNote()); const vs = section(v, /^##\s+Verses\b/i); const sv = {};
  if (vs) for (let i = vs[0] + 1; i < vs[1]; i++) { const m = v[i].match(VERSE); if (m) { const k = h8(v[i].trim()); sv[k] = (sv[k] || 0) + 1; out.verses.push({ id: 'old-v-' + k + '-' + sv[k], date: m[1], ref: m[2], text: m[3] }); } }
  return out;
}
function ensureImported() {
  if (store.live(LOG).imported) return;
  const o = legacyScan();
  for (const c of o.chapters) store.append(LOG, { op: 'add', kind: 'chapter', ...c });
  for (const v of o.verses) store.append(LOG, { op: 'add', kind: 'verse', ...v });
  if (o.plan) store.append(LOG, { op: 'plan', ...o.plan, ts: '1970-01-01T00:00:00.000Z' });
  store.append(LOG, { op: 'import', count: o.chapters.length + o.verses.length, unreadable: [] });
  ledger();
}
function readPlan() {
  ensureImported();
  let best = null;
  for (const e of store.readEvents(LOG).events) if (e.op === 'plan' && e.book && (!best || String(e.ts) >= String(best.ts))) best = e;
  return best ? { book: best.book, chapters: Number(best.chapters) } : null;
}
function readChapters() {
  ensureImported();
  return store.live(LOG).entries.filter((e) => e.kind === 'chapter').map(({ id, date, book, chapter }) => ({ id, date, book, chapter }));
}
function readVerse() {
  ensureImported();
  let best = null;
  for (const e of store.live(LOG).entries) if (e.kind === 'verse' && (!best || e.date > best.date || (e.date === best.date && String(e._ts) >= String(best._ts)))) best = e;
  return best ? { date: best.date, ref: best.ref, text: best.text } : null;
}
function ledger() {
  const { entries } = store.live(LOG); const p = (() => { let b = null; for (const e of store.readEvents(LOG).events) if (e.op === 'plan' && (!b || String(e.ts) >= String(b.ts))) b = e; return b; })();
  const ch = entries.filter((e) => e.kind === 'chapter').sort((a, b) => (a.date < b.date ? 1 : -1)).map((e) => `- ${e.date} -- chapter: ${e.book} ${e.chapter}`);
  const vs = entries.filter((e) => e.kind === 'verse').sort((a, b) => (a.date < b.date ? 1 : -1)).map((e) => `- ${e.date} -- ${e.ref} -- ${e.text}`);
  store.writeLedger('Spiritual Ledger.md', 'Spiritual Ledger', `## Plan\n${p ? `- book: ${p.book}, chapters: ${p.chapters}` : '(none)'}\n\n## Reading\n${ch.join('\n') || '(none)'}\n\n## Verses\n${vs.join('\n') || '(none)'}`);
}
export function getSpiritual(days = 28, today = todayStr()) {
  days = Math.max(7, Math.min(120, Math.floor(Number(days) || 28)));
  const from = addDays(today, -(days - 1));
  const hab = getHabits(from, today).days;
  const ch = readChapters();
  const plan = readPlan();
  const scr = new Set(ch.map((c) => c.date));
  const list = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i), h = hab[date] || {};
    let reflection = false; try { reflection = String(getDaily(date).reflections || '').trim().length > 0; } catch (e) {}
    const prayer = !!h.Prayer, scripture = scr.has(date);
    list.push({ date, prayer, reflection, scripture, on: prayer || reflection || scripture });
  }
  let streak = 0; for (let i = list.length - 1; i >= 0; i--) { if (list[i].on) streak++; else if (i === list.length - 1) continue; else break; }
  let best = 0, run = 0; for (const d of list) { run = d.on ? run + 1 : 0; if (run > best) best = run; }
  const done = plan ? new Set(ch.filter((c) => c.book.toLowerCase() === plan.book.toLowerCase()).map((c) => c.chapter)) : new Set();
  const last = done.size ? Math.max(...done) : 0;
  return { days: list, streak, best, month: list.filter((d) => d.on).length, week: list.slice(-7).filter((d) => d.on).length,
    todayIds: ch.filter((c) => c.date === today).map((c) => c.id),
    reading: plan ? { book: plan.book, chapters: plan.chapters, done: done.size, last, next: Math.min(plan.chapters, last + 1) } : null,
    memorize: readVerse() };
}
export function addChapter(b = {}) {
  const plan = readPlan(); if (!plan) throw new HttpError(400, 'Set a reading plan first.');
  const date = isDate(b.date) ? b.date : todayStr();
  const sp = getSpiritual(28).reading;
  const n = Number.isInteger(b.chapter) ? b.chapter : sp.next;
  if (!(n >= 1 && n <= plan.chapters)) throw new HttpError(400, 'That chapter is outside the plan.');
  const id = store.newId();
  store.append(LOG, { op: 'add', kind: 'chapter', id, date, book: plan.book, chapter: n });
  ledger(); return { ok: true, id };
}
export function removeChapter(id) {
  id = String(id || '');
  const e = store.live(LOG).entries.find((x) => x.id === id && x.kind === 'chapter');
  if (!e) throw new HttpError(409, 'That entry is already gone. Refreshing.');
  const { _ts, ...was } = e;
  store.append(LOG, { op: 'del', id, was }); ledger(); return { ok: true };
}
export function setPlan(b = {}) {
  const book = one(b.book).slice(0, 40), n = Math.round(Number(b.chapters));
  if (!book) throw new HttpError(400, 'Enter a book.'); if (!(n >= 1 && n <= 150)) throw new HttpError(400, 'Chapters is 1 to 150.');
  ensureImported(); store.append(LOG, { op: 'plan', book, chapters: n }); ledger(); return { ok: true };
}
export function addVerse(b = {}) {
  const ref = one(b.ref).slice(0, 40), txt = one(b.text).slice(0, 600);
  if (!ref || !txt) throw new HttpError(400, 'Enter the reference and the verse.');
  ensureImported();
  const id = store.newId();
  store.append(LOG, { op: 'add', kind: 'verse', id, date: isDate(b.date) ? b.date : todayStr(), ref, text: txt });
  ledger(); return { ok: true, id };
}
