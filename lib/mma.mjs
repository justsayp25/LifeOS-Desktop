// MMA training log. The data is the app's own log (lib/store.mjs, 2 Machine/07 App Data/mma.<device>.jsonl). The old note
// 1 Human/12 MMA/Tracker/Training/Training.md is READ once, to bring its `## Log` lines into the log; after that nothing parses it or writes to it. Old line format:
//   - 2026-11-22 -- style: Boxing, minutes: 60, intensity: 7, notes: pads and bag
// (intensity 1 to 10 and notes are optional; notes come last and may hold commas)
import { h8, section, vp, exists, readNote, todayStr, isDate, HttpError } from './util.mjs';
import * as store from './store.mjs';
import { DOMAINS } from './library.mjs';

export const STYLES = [].concat(...Object.values(DOMAINS.mma.sections), ['Sparring', 'Conditioning', 'Other']);
const noteOf = () => vp('1 Human', '12 MMA', 'Tracker', 'Training', 'Training.md');
const ENTRY = /^\s*-\s+(\d{4}-\d{2}-\d{2})\s+--\s+style:\s*([^,]+?)\s*,\s*minutes:\s*(\d+(?:\.\d+)?)\s*(?:,\s*intensity:\s*(\d+)\s*)?(?:,\s*notes:\s*(.*?)\s*)?$/i;

const LOG = 'mma';
function legacyScan() {
  const entries = [], unreadable = [], abs = noteOf();
  if (!exists(abs)) return { entries, unreadable };
  const lines = readNote(abs).text.split('\n');
  const sec = section(lines, /^##\s+Log\b/i);
  const seen = {};
  if (sec) for (let i = sec[0] + 1; i < sec[1]; i++) {
    const m = lines[i].match(ENTRY);
    if (!m) { if (/^\s*-\s+\d{4}-\d{2}-\d{2}\b/.test(lines[i])) unreadable.push({ line: lines[i].trim() }); continue; }
    const key = h8(lines[i].trim()); seen[key] = (seen[key] || 0) + 1;
    entries.push({ id: 'old-' + key + '-' + seen[key], date: m[1], style: m[2], min: Number(m[3]), ...(m[4] ? { rpe: Number(m[4]) } : {}), ...(m[5] ? { notes: m[5] } : {}) });
  }
  return { entries, unreadable };
}
const ent = (e) => { const { _ts, ...r } = e; return r; };
function ensureImported() {
  if (store.live(LOG).imported) return;
  const { entries, unreadable } = legacyScan();
  for (const e of entries) store.append(LOG, { op: 'add', ...e });
  store.append(LOG, { op: 'import', count: entries.length, unreadable });
  ledger();
}
function ledger() {
  const all = store.live(LOG).entries.map(ent).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  store.writeLedger('MMA Training Ledger.md', 'MMA Training Ledger', all.length ? all.map((e) => `- ${e.date} -- style: ${e.style}, minutes: ${e.min}${e.rpe ? ', intensity: ' + e.rpe : ''}${e.notes ? ', notes: ' + e.notes : ''}`).join('\n') : '(no sessions yet)');
}
export function listMma() {
  ensureImported();
  const { entries, unreadable, bad } = store.live(LOG);
  const out = entries.map(ent).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { entries: out, unreadable, damaged: bad, styles: STYLES };
}
// minutes and sessions per week (Monday start), oldest first, ending with the current week
export function mmaWeeks(weeks = 12, today = todayStr()) {
  weeks = Math.max(2, Math.min(52, Math.floor(Number(weeks) || 12)));
  const mon = (ds) => { const d = new Date(ds + 'T00:00:00Z'); const k = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - k); return d.toISOString().slice(0, 10); };
  const cur = mon(today), list = [];
  for (let i = weeks - 1; i >= 0; i--) { const d = new Date(cur + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 7 * i); list.push({ start: d.toISOString().slice(0, 10), minutes: 0, sessions: 0 }); }
  const idx = new Map(list.map((w, i) => [w.start, i]));
  for (const e of listMma().entries) { const i = idx.get(mon(e.date)); if (i != null) { list[i].minutes += e.min; list[i].sessions++; } }
  return { weeks: list };
}
export function addMma(b) {
  const style = STYLES.find((s) => s.toLowerCase() === String(b.style || '').toLowerCase());
  if (!style) throw new HttpError(400, 'Pick a style.');
  const min = Math.round(parseFloat(String(b.min == null ? '' : b.min).replace(',', '.')) * 10) / 10;
  if (!(min > 0 && min <= 600)) throw new HttpError(400, 'Enter the minutes.');
  const date = isDate(b.date) ? b.date : todayStr();
  const rec = { id: store.newId(), date, style, min };
  if (b.rpe != null && b.rpe !== '') { const r = Math.round(Number(b.rpe)); if (!(r >= 1 && r <= 10)) throw new HttpError(400, 'Intensity is 1 to 10.'); rec.rpe = r; }
  const notes = String(b.notes || '').replace(/[\r\n\[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (notes) rec.notes = notes;
  ensureImported();
  store.append(LOG, { op: 'add', ...rec });
  ledger();
  return { ok: true, id: rec.id };
}
export function removeMma(id) {
  ensureImported();
  const e = store.live(LOG).entries.find((x) => x.id === String(id));
  if (!e) throw new HttpError(409, 'That session is already gone. Refreshing.');
  store.append(LOG, { op: 'del', id: e.id, was: ent(e) });
  ledger();
  return { ok: true };
}
export function clearUnreadable() { store.clearUnreadable(LOG); return { ok: true }; }
