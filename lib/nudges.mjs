// Nudges: short "this needs a look" lines worked out from live data (no AI call, so instant and free). Read only: they change nothing.
//   - a task that keeps slipping (postponed several times)
//   - overdue tasks
//   - an event starting within 45 minutes
//   - habits not ticked yet, from 19:00
// Each can be dismissed for the day (kept in .memory/nudges.json, outside the vault). .env: NUDGES=0 turns them off, NUDGE_HABIT_HOUR=19.
import fs from 'node:fs';
import path from 'node:path';
import { env, ROOT, todayStr } from './vault.mjs';
import { listTasks } from './tasks.mjs';
import { listEvents } from './daily.mjs';
import { getHabits } from './habits.mjs';

const FILE = path.join(ROOT, '.memory', 'nudges.json');
const HABIT_HOUR = Math.min(23, Math.max(12, Number(env.NUDGE_HABIT_HOUR || 19)));
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

function readDismissed() {
  try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); return j && j.date === todayStr() && Array.isArray(j.ids) ? j.ids : []; } catch { return []; }
}
export function nudgeDismiss(id) {
  const ids = readDismissed(); id = String(id || '').slice(0, 120);
  if (id && !ids.includes(id)) ids.push(id);
  try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify({ date: todayStr(), ids })); } catch { /* it just comes back */ }
  return { ok: true };
}

export function listNudges() {
  if (env.NUDGES === '0') return { ok: true, on: false, nudges: [] };
  const out = [], today = todayStr(), now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let tasks = [];
  try { tasks = (listTasks().tasks || []).filter((t) => !t.done); } catch { /* skip */ }
  for (const t of tasks.filter((t) => t.slipping).slice(0, 3)) out.push({ id: 'slip:' + t.id, kind: 'slipping', text: '"' + clip(t.title, 60) + '" keeps slipping (moved ' + (t.postponed || 0) + ' times). Do it, move it, or drop it?' });
  const over = tasks.filter((t) => t.dueKey && t.dueKey < today).sort((a, b) => a.dueKey.localeCompare(b.dueKey));
  if (over.length) out.push({ id: 'over:' + today + ':' + over.length, kind: 'overdue', text: over.length === 1 ? 'Overdue: "' + clip(over[0].title, 60) + '" (due ' + over[0].dueKey + ').' : over.length + ' tasks are overdue. The oldest is "' + clip(over[0].title, 50) + '" (due ' + over[0].dueKey + ').' });
  try {
    for (const e of (listEvents(today, today).events || [])) {
      if (e.allDay || !/^\d{1,2}:\d{2}$/.test(e.start || '')) continue;
      const [h, m] = e.start.split(':').map(Number), diff = h * 60 + m - nowMin;
      if (diff >= 0 && diff <= 45) out.push({ id: 'ev:' + e.id + ':' + e.start, kind: 'event', text: clip(e.title, 60) + ' at ' + e.start + (diff <= 1 ? ', starting now.' : ', in ' + diff + ' min.') });
    }
  } catch { /* skip */ }
  if (now.getHours() >= HABIT_HOUR) {
    try {
      const h = getHabits(today, today), d = h.days[today] || {};
      const left = (h.habits || []).filter((n) => !d[n]);
      if (left.length) out.push({ id: 'habits:' + today + ':' + left.length, kind: 'habits', text: 'Not ticked yet today: ' + left.join(', ') + '.' });
    } catch { /* skip */ }
  }
  const gone = readDismissed();
  return { ok: true, on: true, nudges: out.filter((n) => !gone.includes(n.id)).slice(0, 6) };
}
