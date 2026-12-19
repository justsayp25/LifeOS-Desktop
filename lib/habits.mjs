// Habits. The data is the app's own log (lib/store.mjs, 2 Machine/07 App Data/habits.<device>.jsonl): one event per tick,
//   {"op":"set","date":"2026-12-10","habit":"Prayer","done":true,"ts":"..."}   (the newest event for a day and habit wins)
// The `## Habits` checklists in the daily notes are READ once, the first time, to bring the old ticks in. Since v1.9.143 they are also read
// (never written) on every query, so a habit ticked by hand in Obsidian or by another agent (Claude Duet) counts; the app's own log wins for a day and habit it has an entry for.
// A day no longer needs a daily note to exist, and "today" is whatever date the phone sends (within a day of the server's clock).
import fs from 'node:fs';
import { vp, exists, readNote, todayStr, isDate, addDays, findSection, HttpError } from './vault.mjs';
import * as store from './store.mjs';

const HABITS = ['Meditation', 'Prayer', 'Training', 'Studying', 'Reading'];
const LOG = 'habits';
const LINE = /^\s*- \[( |x|X)\]\s+(.+?)\s*$/;

function parseHabits(text) {
  const lines = text.split('\n');
  const sec = findSection(lines, (l) => /^##\s+Habits\s*$/i.test(l));
  const out = {};
  if (!sec) return out;
  for (let i = sec[0] + 1; i < sec[1]; i++) { const m = lines[i].match(LINE); if (m) out[m[2]] = m[1] !== ' '; }
  return out;
}
// One-time import: every ticked habit in the old daily notes. The event time is that day's midnight, so any real tick made later wins over it.
function ensureImported() {
  if (store.live(LOG).imported) return;
  const root = vp('1 Human', '02 Daily');
  let count = 0;
  if (exists(root)) for (const m of fs.readdirSync(root)) {
    if (!/^\d{4}-\d{2}$/.test(m)) continue;
    for (const f of fs.readdirSync(vp('1 Human', '02 Daily', m))) {
      const d = f.replace(/\.md$/, '');
      if (!isDate(d) || !f.endsWith('.md')) continue;
      let h = {}; try { h = parseHabits(readNote(vp('1 Human', '02 Daily', m, f)).text); } catch (e) { continue; }
      for (const [habit, done] of Object.entries(h)) if (done && HABITS.includes(habit)) { store.append(LOG, { op: 'set', date: d, habit, done: true, ts: d + 'T00:00:00.000Z', old: true }); count++; }
    }
  }
  store.append(LOG, { op: 'import', count });
  ledger();
}
// date -> habit -> done, the newest event wins
function state() {
  const best = new Map();
  for (const e of store.readEvents(LOG).events) {
    if (e.op !== 'set' || !isDate(e.date) || !HABITS.includes(e.habit)) continue;
    const k = e.date + '|' + e.habit, b = best.get(k);
    if (!b || String(e.ts) >= String(b.ts)) best.set(k, e);
  }
  const days = {};
  for (const e of best.values()) (days[e.date] = days[e.date] || {})[e.habit] = !!e.done;
  return days;
}
function ledger() {
  const days = state();
  const lines = Object.keys(days).sort().reverse().map((d) => `- ${d} -- ${HABITS.filter((h) => days[d][h]).join(', ') || 'none'}`);
  store.writeLedger('Habits Ledger.md', 'Habits Ledger', lines.length ? lines.join('\n') : '(no ticks yet)');
}

// A habit ticked in that day's daily note (read only). Returns { habit: true } for ticked ones in the known list.
function noteTicks(d) {
  const f = vp('1 Human', '02 Daily', d.slice(0, 7), d + '.md');
  if (!exists(f)) return {};
  try { const h = parseHabits(readNote(f).text), out = {}; for (const [k, v] of Object.entries(h)) if (v && HABITS.includes(k)) out[k] = true; return out; } catch (e) { return {}; }
}

export function getHabits(from, to) {
  if (!isDate(from) || !isDate(to) || from > to) throw new HttpError(400, 'Use from and to as YYYY-MM-DD.');
  ensureImported();
  const all = state(), days = {}, withNote = [];
  const dates = new Set(Object.keys(all).filter((d) => d >= from && d <= to));
  for (let d = from, n = 0; d <= to && n < 1500; d = addDays(d, 1), n++) if (Object.keys(noteTicks(d)).length) dates.add(d);
  for (const d of [...dates].sort()) {
    const nt = noteTicks(d);
    withNote.push(d);
    days[d] = {}; for (const h of HABITS) days[d][h] = all[d] && h in all[d] ? !!all[d][h] : !!nt[h];
  }
  return { habits: HABITS, days, notes: withNote };
}

export function setHabit({ date, habit, done }) {
  if (!isDate(date)) throw new HttpError(400, 'Bad date.');
  if (date > addDays(todayStr(), 1)) throw new HttpError(400, 'Habits can only be ticked for today or earlier.');
  if (typeof habit !== 'string' || !HABITS.includes(habit)) throw new HttpError(400, 'Unknown habit.');
  ensureImported();
  store.append(LOG, { op: 'set', date, habit, done: !!done });
  ledger();
  return { ok: true, date, habit, done: !!done };
}
