// Finances. The data is the app's own log (lib/store.mjs, 2 Machine/07 App Data/finance.<device>.jsonl). The asset notes in 13 Finance/Assets are
// only READ once, to bring the old `## Log` lines into the log (the first time); after that nothing parses them and nothing writes to them.
import { env } from './vault.mjs';
import { h8, section, vp, exists, readNote, todayStr, isDate, HttpError } from './util.mjs';
import * as store from './store.mjs';

export const ASSETS = ['Cash', 'DragonFi', 'GCash', 'GoTYME', 'GoTrade', 'Maribank', 'Maya', 'Wise'];
export const CATEGORIES = ['Food', 'Transport', 'School', 'Bills', 'Health', 'Fun', 'Other'];
// `- 2026-11-22 -- withdraw, amount: 350` or, for spending, `..., amount: 350, category: Transport, note: Grab` (category and note are optional; older lines stay valid)
const ENTRY = /^\s*-\s+(\d{4}-\d{2}-\d{2})\s+--\s+(deposit|withdraw)\s*,\s*amount:\s*[₱$]?\s*([\d,]+(?:\.\d+)?)\s*(?:,\s*category:\s*([^,]+?)\s*)?(?:,\s*note:\s*(.*?)\s*)?$/i;
const noteOf = (asset) => { if (!ASSETS.includes(asset)) throw new HttpError(400, 'Unknown asset.'); return vp('1 Human', '13 Finance', 'Assets', asset + '.md'); };

const LOG = 'finance';
// One-time import of the old note lines. Ids come from the line itself, so two devices that both import get the same ids and nothing doubles.
function legacyScan() {
  const entries = [], unreadable = [];
  for (const asset of ASSETS) {
    const abs = noteOf(asset);
    if (!exists(abs)) continue;
    const lines = readNote(abs).text.split('\n');
    const sec = section(lines, /^##\s+Log\b/i);
    if (!sec) continue;
    const seen = {};
    for (let i = sec[0] + 1; i < sec[1]; i++) {
      const m = lines[i].match(ENTRY);
      if (!m) { if (/^\s*-\s+\d{4}-\d{2}-\d{2}\b/.test(lines[i])) unreadable.push({ asset, line: lines[i].trim() }); continue; }
      const key = h8(asset + '|' + lines[i].trim()); seen[key] = (seen[key] || 0) + 1;
      const cat = m[4] ? (CATEGORIES.find((c) => c.toLowerCase() === m[4].trim().toLowerCase()) || 'Other') : undefined;
      entries.push({ id: 'old-' + key + '-' + seen[key], asset, kind: m[2].toLowerCase(), amt: Number(m[3].replace(/,/g, '')), date: m[1], ...(cat ? { cat } : {}), ...(m[5] ? { note: m[5] } : {}) });
    }
  }
  return { entries, unreadable };
}
function ensureImported() {
  if (store.live(LOG).imported) return;
  const { entries, unreadable } = legacyScan();
  for (const e of entries) store.append(LOG, { op: 'add', ...e });
  store.append(LOG, { op: 'import', count: entries.length, unreadable });
  ledger();
}
const ent = (e) => { const { _ts, ...r } = e; return r; };
function ledger() {
  const all = store.live(LOG).entries.map(ent).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const body = ASSETS.map((a) => {
    const rows = all.filter((e) => e.asset === a);
    if (!rows.length) return '';
    const net = rows.reduce((n, e) => n + (e.kind === 'deposit' ? e.amt : -e.amt), 0);
    return `## ${a}\n\nBalance from entries: ${Math.round(net * 100) / 100}\n\n` + rows.map((e) => `- ${e.date} -- ${e.kind}, amount: ${e.amt}${e.cat ? ', category: ' + e.cat : ''}${e.note ? ', note: ' + e.note : ''}`).join('\n');
  }).filter(Boolean).join('\n\n');
  store.writeLedger('Finance Ledger.md', 'Finance Ledger', body || '(no entries yet)');
}

export function listEntries() {
  ensureImported();
  const { entries, unreadable, bad } = store.live(LOG);
  return { entries: entries.map(ent), unreadable, damaged: bad, budget: Number(env.FINANCE_BUDGET) > 0 ? Number(env.FINANCE_BUDGET) : 15000 };
}
export function addEntry(b) {
  if (!ASSETS.includes(b.asset)) throw new HttpError(400, 'Unknown asset.');
  const amt = Math.round(Number(b.amt) * 100) / 100;
  if (!(amt > 0)) throw new HttpError(400, 'Enter an amount.');
  if (!['deposit', 'withdraw'].includes(b.kind)) throw new HttpError(400, 'Deposit or withdraw.');
  if (!isDate(b.date)) throw new HttpError(400, 'Pick a date.');
  const rec = { id: store.newId(), asset: b.asset, kind: b.kind, amt, date: b.date };
  if (b.cat) {
    const cat = CATEGORIES.find((c) => c.toLowerCase() === String(b.cat).toLowerCase());
    if (!cat) throw new HttpError(400, 'Unknown category.');
    if (b.kind !== 'withdraw') throw new HttpError(400, 'Only a withdraw has a category.');
    rec.cat = cat;
    const note = String(b.note || '').replace(/[\r\n\[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (note) rec.note = note;
  }
  ensureImported();
  store.append(LOG, { op: 'add', ...rec });
  ledger();
  return { ok: true, id: rec.id };
}
export function removeEntry(id) {
  ensureImported();
  const e = store.live(LOG).entries.find((x) => x.id === String(id));
  if (!e) throw new HttpError(409, 'That entry is already gone. Refreshing.');
  store.append(LOG, { op: 'del', id: e.id, was: ent(e) });
  ledger();
  return { ok: true };
}
// Start from zero: every live entry gets its own `del` line holding a copy of it, so the log keeps everything and nothing is erased.
export function clearAll() {
  ensureImported();
  const live = store.live(LOG).entries;
  for (const e of live) store.append(LOG, { op: 'del', id: e.id, was: ent(e) });
  store.clearUnreadable(LOG);
  ledger();
  return { ok: true, cleared: live.length };
}
export function clearUnreadable() { store.clearUnreadable(LOG); return { ok: true }; }
