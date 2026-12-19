// Confirm-before-write actions for R.E.N.E.E.
// Claude Code stays read-only. A reply may end with <actions>[{"type":"...","args":{...}}]</actions>. This module:
//   1. cuts that block out of the text (so it is never shown or spoken),
//   2. checks every action against a short whitelist and normalises every field (nothing else gets through),
//   3. hands the checked actions to the page as "proposed". NOTHING is written here.
// The page shows a card (or asks aloud); only if Jess says Yes does it call the existing routes. Nothing here deletes anything.
import { todayStr, isDate } from './vault.mjs';
import { listTasks } from './tasks.mjs';
import { listProjects } from './projects.mjs';
import { listEvents } from './daily.mjs';
import { DOMAINS, listLibrary } from './library.mjs';
import { logAction } from './agent.mjs';
import { ASSETS, CATEGORIES, listEntries } from './finance.mjs';
import { STYLES, listMma } from './mma.mjs';

export const HABITS = ['Meditation', 'Prayer', 'Training', 'Studying', 'Reading'];
const MAX_ACTIONS = 5, TTL = 30 * 60 * 1000;
const FORBIDDEN_PLACE = /(01 Inbox|05 Journal|2 Machine)/i;
const PATHISH_KEY = /^(path|file|filepath|filename|folder|dir|directory|target|note|url|uri)$/i;

// ---- 1. cut the block out ----
const BLOCK = /<actions>([\s\S]*?)<\/actions>/gi;
/** Returns { text: reply without any <actions> block, raw: parsed array (or [] when absent or broken) }. */
export function extractActions(reply) {
  const s = String(reply || '');
  let raw = [];
  const m = [...s.matchAll(BLOCK)];
  for (const x of m) {
    try { const j = JSON.parse(x[1].trim()); if (Array.isArray(j)) raw = raw.concat(j); } catch (_) { /* a broken block proposes nothing */ }
  }
  // also remove a block that was never closed (cut-off answer)
  const text = s.replace(BLOCK, '').replace(/<actions>[\s\S]*$/i, '').replace(/\n{3,}/g, '\n\n').trim();
  return { text, raw };
}
/** For streaming: how much of the text so far is safe to show or speak (stops before a possible "<actions>"). */
export function safePrefixLength(text) {
  const i = text.search(/<actions/i); if (i >= 0) return i;
  const tail = text.lastIndexOf('<');
  if (tail >= 0 && '<actions>'.startsWith(text.slice(tail).toLowerCase()) && text.length - tail < 9) return tail;
  return text.length;
}

// ---- 2. whitelist and validation ----
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\[\[|\]\]|[\[\]<>]|::/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const timeOk = (s) => typeof s === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(s.trim());
const t5 = (s) => s.trim().padStart(5, '0');
const dateOk = (s) => isDate(s) && s >= '2000-01-01' && s <= '2100-12-31';
const PRI = { low: 'Low', medium: 'Medium', med: 'Medium', high: 'High' };
const niceDate = (d) => (d === todayStr() ? 'today' : d);
// how it is read aloud: "November 20", "5 PM"
const sayDate = (d) => { if (d === todayStr()) return 'today'; try { return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric' }); } catch (_) { return d; } };
const sayTime = (t) => { const [h, m] = t.split(':').map(Number); return (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + ' ' + (h < 12 ? 'AM' : 'PM'); };

const VALIDATORS = {
  add_task(a) {
    const title = clean(a.title, 200); if (!title) return 'a task needs a title';
    const out = { title };
    if (a.due != null && a.due !== '') { if (!dateOk(a.due)) return 'the due date must be YYYY-MM-DD'; out.dueKey = a.due; }
    if (a.time != null && a.time !== '') { if (!timeOk(a.time)) return 'the time must be HH:MM'; if (!out.dueKey) return 'a time needs a due date'; out.time = t5(a.time); }
    if (a.priority != null && a.priority !== '') { const p = PRI[String(a.priority).toLowerCase()]; if (!p) return 'priority must be Low, Medium or High'; out.priority = p; }
    if (a.project != null && a.project !== '') {
      const want = clean(a.project, 100).toLowerCase();
      const hit = listProjects().projects.map((p) => p.name || p.title).filter(Boolean).find((n) => n.toLowerCase() === want);
      if (!hit) return 'there is no project called "' + clean(a.project, 60) + '"';
      out.project = hit;
    }
    const lead = 'Add task: ' + title; return { say: lead + (out.dueKey ? ', due ' + sayDate(out.dueKey) + (out.time ? ' at ' + sayTime(out.time) : '') : '') + (out.priority ? ', ' + out.priority + ' priority' : '') + (out.project ? ', in ' + out.project : ''), args: out, label: 'Add task: ' + title + (out.dueKey ? ', due ' + out.dueKey + (out.time ? ' at ' + out.time : '') : '') + (out.priority ? ', ' + out.priority + ' priority' : '') + (out.project ? ', in ' + out.project : '') };
  },
  complete_task(a) {
    const title = clean(a.title, 200).toLowerCase(); if (!title) return 'say which task';
    const open = listTasks().tasks.filter((t) => !t.done && String(t.title).trim().toLowerCase() === title);
    if (open.length === 0) return 'no open task is called exactly that';
    if (open.length > 1) return 'more than one open task has that name';
    return { say: 'Mark task done: ' + open[0].title, args: { id: open[0].id, done: true }, label: 'Mark task done: ' + open[0].title };
  },
  tick_habit(a) {
    const h = HABITS.find((x) => x.toLowerCase() === String(a.habit || '').trim().toLowerCase());
    if (!h) return 'the habit must be one of ' + HABITS.join(', ');
    const done = a.done === false ? false : true; // today only: the date is set here, not taken from the reply
    return { say: (done ? 'Tick ' : 'Untick ') + h + ' for today', args: { date: todayStr(), habit: h, done }, label: (done ? 'Tick habit: ' : 'Untick habit: ') + h + ' (today)' };
  },
  add_capture(a) {
    const text = clean(a.text, 500); if (!text) return 'a capture needs text';
    return { say: "Add to today's captures: " + text, args: { text }, label: "Add to today's Captures: " + text };
  },
  draft_email(a) {
    // Nothing is sent or saved anywhere: the card shows the text and a link that opens Gmail's compose window.
    const addr = (v) => { const t = String(v || '').trim(); return /^[^\s@<>",;]{1,64}@[^\s@<>",;]{1,200}\.[A-Za-z]{2,24}$/.test(t) ? t : ''; };
    const to = addr(a.to); if (!to) return 'a draft needs one valid email address in to';
    const cc = a.cc ? addr(a.cc) : ''; if (a.cc && !cc) return 'cc must be one valid email address';
    const subject = clean(a.subject, 200); const body = String(a.body || '').replace(/\r/g, '').trim().slice(0, 4000);
    if (!body) return 'a draft needs a body';
    return { say: 'Draft an email to ' + to + (subject ? ': ' + subject : ''), args: { to, cc, subject, body }, label: 'Email draft to ' + to + (subject ? ' - ' + subject : '') };
  },
  add_memory(a) {
    // a suggestion for the vault's Memory note (2 Machine/00 Core/Memory.md); only written when Jess says Yes
    const text = clean(a.text, 240); if (text.length < 6) return 'a memory line needs text';
    return { say: 'Add to your Memory note: ' + text, args: { text }, label: 'Add to your Memory note: ' + text };
  },
  add_event(a) {
    const title = clean(a.title, 120); if (!title) return 'an event needs a title';
    if (!dateOk(a.date)) return 'the event date must be YYYY-MM-DD';
    const out = { title, date: a.date };
    if (a.allDay === true || (!a.start && !a.end)) out.allDay = true;
    else {
      if (!timeOk(a.start)) return 'the start time must be HH:MM';
      out.start = t5(a.start);
      if (a.end != null && a.end !== '') { if (!timeOk(a.end)) return 'the end time must be HH:MM'; if (t5(a.end) <= out.start) return 'the end must be after the start'; out.end = t5(a.end); }
    }
    return { say: 'Add event: ' + title + ', ' + sayDate(out.date) + (out.allDay ? ', all day' : ' at ' + sayTime(out.start) + (out.end ? ' to ' + sayTime(out.end) : '')), args: out, label: 'Add event: ' + title + ', ' + niceDate(out.date) + (out.allDay ? ' (all day)' : ' at ' + out.start + (out.end ? '-' + out.end : '')) };
  },
};

const pick = (list, v) => list.find((x) => x.toLowerCase() === String(v == null ? '' : v).trim().toLowerCase());
const projectNamed = (v) => { const want = clean(v, 100).toLowerCase(); return listProjects().projects.map((p) => p.name || p.title).filter(Boolean).find((n) => n.toLowerCase() === want); };
const openTaskByTitle = (v) => { const t = clean(v, 200).toLowerCase(); const open = listTasks().tasks.filter((x) => !x.done && String(x.title).trim().toLowerCase() === t); return open.length === 1 ? open[0] : (open.length ? 'more than one open task has that name' : 'no open task is called exactly that'); };
const VALIDATORS2 = {
  edit_task(a) {
    const t = openTaskByTitle(a.title); if (typeof t === 'string') return t;
    const out = { id: t.id }, bits = [];
    if (a.newTitle != null && a.newTitle !== '') { const n = clean(a.newTitle, 200); if (!n) return 'the new title is empty'; out.title = n; bits.push('rename to ' + n); }
    if (a.due !== undefined) { if (a.due === '' || a.due === null) { out.dueKey = ''; out.time = ''; bits.push('clear the date'); } else { if (!dateOk(a.due)) return 'the due date must be YYYY-MM-DD'; out.dueKey = a.due; bits.push('due ' + sayDate(a.due)); } }
    if (a.time !== undefined && a.time !== '' && a.time !== null) { if (!timeOk(a.time)) return 'the time must be HH:MM'; out.time = t5(a.time); bits.push('at ' + sayTime(out.time)); }
    if (a.priority !== undefined && a.priority !== '') { const p = PRI[String(a.priority).toLowerCase()]; if (!p) return 'priority must be Low, Medium or High'; out.priority = p; bits.push(p + ' priority'); }
    if (a.repeat !== undefined && a.repeat !== '') { const r = pick(['daily', 'weekly', 'monthly'], a.repeat); if (!r) return 'repeat must be daily, weekly or monthly'; out.repeat = r; bits.push('repeat ' + r); }
    if (a.project !== undefined && a.project !== '') { const h = projectNamed(a.project); if (!h) return 'there is no project called "' + clean(a.project, 60) + '"'; out.project = h; bits.push('project ' + h); }
    if (!bits.length) return 'nothing to change';
    const say = 'Change task "' + t.title + '": ' + bits.join(', ');
    return { say, args: out, label: say };
  },
  add_project_log(a) {
    const proj = projectNamed(a.project); if (!proj) return 'there is no project called "' + clean(a.project, 60) + '"';
    const text = clean(a.text, 400); if (!text) return 'a log line needs text';
    return { say: 'Add to ' + proj + ' log: ' + text, args: { project: proj, text }, label: 'Add to ' + proj + ' log: ' + text };
  },
  add_project_task(a) {
    const proj = projectNamed(a.project); if (!proj) return 'there is no project called "' + clean(a.project, 60) + '"';
    const title = clean(a.title, 200); if (!title) return 'a task needs a title';
    return { say: 'Add task to ' + proj + ': ' + title, args: { project: proj, title }, label: 'Add task to ' + proj + ': ' + title };
  },
  set_project_status(a) {
    const proj = projectNamed(a.project); if (!proj) return 'there is no project called "' + clean(a.project, 60) + '"';
    const st = pick(['active', 'hold', 'done'], a.status); if (!st) return 'status must be active, hold or done';
    return { say: 'Set ' + proj + ' to ' + st, args: { project: proj, status: st }, label: 'Set project ' + proj + ' to ' + st };
  },
  add_reflection(a) {
    const text = clean(a.text, 800); if (!text) return 'a reflection needs text';
    return { say: "Add to today's reflection: " + text, args: { text }, label: "Add to today's Reflections: " + text };
  },
  add_finance(a) {
    const asset = pick(ASSETS, a.asset); if (!asset) return 'the asset must be one of ' + ASSETS.join(', ');
    const kind = pick(['deposit', 'withdraw'], a.kind); if (!kind) return 'kind must be deposit or withdraw';
    const amt = Math.round(Number(a.amount) * 100) / 100; if (!(amt > 0 && amt < 100000000)) return 'the amount must be a positive number';
    const date = a.date ? a.date : todayStr(); if (!dateOk(date)) return 'the date must be YYYY-MM-DD';
    const out = { asset, kind, amt, date };
    if (a.category) { if (kind !== 'withdraw') return 'only a withdraw has a category'; const c = pick(CATEGORIES, a.category); if (!c) return 'category must be one of ' + CATEGORIES.join(', '); out.cat = c; const n = clean(a.memo, 60); if (n) out.note = n; }
    const say = (kind === 'withdraw' ? 'Spend ' : 'Deposit ') + amt + ' ' + (kind === 'withdraw' ? 'from ' : 'into ') + asset + (out.cat ? ' (' + out.cat + (out.note ? ', ' + out.note : '') + ')' : '') + ', ' + niceDate(date);
    return { say, args: out, label: say };
  },
  add_mma(a) {
    const style = pick(STYLES, a.style); if (!style) return 'the style must be one of ' + STYLES.join(', ');
    const min = Number(a.minutes); if (!(min > 0 && min <= 600)) return 'minutes must be 1 to 600';
    const out = { style, min, date: a.date ? a.date : todayStr() }; if (!dateOk(out.date)) return 'the date must be YYYY-MM-DD';
    if (a.intensity != null && a.intensity !== '') { const r = Math.round(Number(a.intensity)); if (!(r >= 1 && r <= 10)) return 'intensity is 1 to 10'; out.rpe = r; }
    const n = clean(a.notes, 120); if (n) out.notes = n;
    const say = 'Log ' + style + ', ' + min + ' min, ' + niceDate(out.date);
    return { say, args: out, label: say };
  },
  add_chapter(a) {
    const out = {}; if (a.date) { if (!dateOk(a.date)) return 'the date must be YYYY-MM-DD'; out.date = a.date; }
    if (a.chapter != null && a.chapter !== '') { const n = Number(a.chapter); if (!Number.isInteger(n) || n < 1 || n > 200) return 'the chapter must be a whole number'; out.chapter = n; }
    const say = out.chapter ? 'Log chapter ' + out.chapter + ' as read' : 'Log the next chapter of the reading plan as read';
    return { say, args: out, label: say };
  },
  add_rough_note(a) {
    const title = clean(a.title, 80); if (!title) return 'a note needs a title';
    const text = clean(a.text, 4000);
    return { say: 'Save a rough note: ' + title, args: { title, text }, label: 'Save a rough note: ' + title };
  },
};
Object.assign(VALIDATORS, VALIDATORS2);

const cleanText = (v, max) => String(v == null ? '' : v).replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').replace(/\[\[|\]\]|[<>]|::/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const eventOn = (date, title) => {
  if (!dateOk(date)) return 'the event date must be YYYY-MM-DD';
  const t = clean(title, 120).toLowerCase(); if (!t) return 'say which event';
  const hit = listEvents(date, date).events.filter((e) => String(e.title).trim().toLowerCase() === t);
  return hit.length === 1 ? hit[0] : (hit.length ? 'more than one event has that name that day' : 'no event is called exactly that on ' + date);
};
const findNote = (title) => {
  const t = clean(title, 200).toLowerCase(); if (!t) return 'say which note';
  const hit = [];
  for (const dk of Object.keys(DOMAINS)) {
    let lib; try { lib = listLibrary(dk).notes; } catch (e) { continue; }
    for (const n of lib) if (n.section !== 'Journal' && n.section !== 'Rough' && String(n.title).trim().toLowerCase() === t) hit.push(n);
  }
  return hit.length === 1 ? hit[0] : (hit.length ? 'more than one note has that title' : 'no filed note is called exactly that');
};
const VALIDATORS3 = {
  edit_event(a) {
    const e = eventOn(a.date, a.title); if (typeof e === 'string') return e;
    const out = { id: e.id }, bits = [];
    if (a.newTitle != null && a.newTitle !== '') { const n = clean(a.newTitle, 120); if (!n) return 'the new title is empty'; out.title = n; bits.push('rename to ' + n); }
    if (a.newDate != null && a.newDate !== '') { if (!dateOk(a.newDate)) return 'the new date must be YYYY-MM-DD'; out.date = a.newDate; bits.push('move to ' + sayDate(a.newDate)); }
    if (a.allDay === true) { out.allDay = true; bits.push('all day'); }
    else {
      if (a.start != null && a.start !== '') { if (!timeOk(a.start)) return 'the start time must be HH:MM'; out.start = t5(a.start); bits.push('start ' + sayTime(out.start)); }
      if (a.end != null && a.end !== '') { if (!timeOk(a.end)) return 'the end time must be HH:MM'; out.end = t5(a.end); bits.push('end ' + sayTime(out.end)); }
      if (out.start && out.end && out.end <= out.start) return 'the end must be after the start';
    }
    if (!bits.length) return 'nothing to change';
    const say = 'Change event "' + e.title + '" (' + niceDate(e.date) + '): ' + bits.join(', ') + '. The old version is kept in the Bin.';
    return { say, args: out, label: say };
  },
  delete_event(a) {
    const e = eventOn(a.date, a.title); if (typeof e === 'string') return e;
    const say = 'Move event "' + e.title + '" (' + niceDate(e.date) + ') to the Bin';
    return { say, args: { id: e.id }, label: say };
  },
  delete_task(a) {
    const title = clean(a.title, 200).toLowerCase(); if (!title) return 'say which task';
    const hit = listTasks().tasks.filter((t) => String(t.title).trim().toLowerCase() === title);
    if (!hit.length) return 'no task is called exactly that';
    if (hit.length > 1) return 'more than one task has that name';
    const say = 'Move task "' + hit[0].title + '" to the Bin';
    return { say, args: { id: hit[0].id }, label: say };
  },
  delete_finance(a) {
    if (!dateOk(a.date)) return 'the date must be YYYY-MM-DD';
    const amt = Math.round(Number(a.amount) * 100) / 100; if (!(amt > 0)) return 'say the amount';
    const asset = a.asset ? ASSETS.find((x) => x.toLowerCase() === String(a.asset).trim().toLowerCase()) : '';
    if (a.asset && !asset) return 'the asset must be one of ' + ASSETS.join(', ');
    const hit = listEntries().entries.filter((e) => e.date === a.date && e.amt === amt && (!asset || e.asset === asset) && (!a.kind || e.kind === a.kind));
    if (!hit.length) return 'no finance entry matches that date and amount';
    if (hit.length > 1) return 'more than one finance entry matches, say the asset or kind';
    const e = hit[0], say = 'Delete finance entry: ' + (e.kind === 'deposit' ? 'deposit ' : 'spend ') + e.amt + ' ' + e.asset + (e.cat ? ' (' + e.cat + ')' : '') + ' on ' + niceDate(e.date) + '. A copy stays in the log.';
    return { say, args: { id: e.id }, label: say };
  },
  delete_mma(a) {
    if (!dateOk(a.date)) return 'the date must be YYYY-MM-DD';
    const style = a.style ? STYLES.find((x) => x.toLowerCase() === String(a.style).trim().toLowerCase()) : '';
    if (a.style && !style) return 'the style must be one of ' + STYLES.join(', ');
    const mins = a.minutes != null && a.minutes !== '' ? Math.round(Number(a.minutes)) : 0;
    const hit = listMma().entries.filter((e) => e.date === a.date && (!style || e.style === style) && (!mins || e.min === mins));
    if (!hit.length) return 'no training session matches that';
    if (hit.length > 1) return 'more than one session matches, say the style and minutes';
    const e = hit[0], say = 'Delete training session: ' + e.style + ', ' + e.min + ' min on ' + niceDate(e.date) + '. A copy stays in the log.';
    return { say, args: { id: e.id }, label: say };
  },
  delete_note(a) {
    const n = findNote(a.title); if (typeof n === 'string') return n;
    const say = 'Move note "' + n.title + '" to the Bin';
    return { say, args: { id: n.id }, label: say };
  },
  delete_project(a) {
    const proj = projectNamed(a.project); if (!proj) return 'there is no project called "' + clean(a.project, 60) + '"';
    const say = 'Move project "' + proj + '" to the Bin';
    return { say, args: { project: proj }, label: say };
  },
  synthesize_note(a) {
    const secs = DOMAINS.knowledge.sections;
    const section = Object.keys(secs).find((k) => k.toLowerCase() === String(a.section || '').trim().toLowerCase());
    if (!section || section === 'Journal' || section === 'Rough') return 'pick a filed section (not Journal or Rough)';
    const topic = secs[section].find((k) => k.toLowerCase() === String(a.topic || '').trim().toLowerCase());
    if (!topic) return 'the topic must be one of ' + secs[section].join(', ');
    const title = clean(a.title, 80); if (!title) return 'a note needs a title';
    const text = cleanText(a.text, 6000); if (!text) return 'a note needs text';
    const from = (Array.isArray(a.from) ? a.from : []).slice(0, 8).map((x) => clean(x, 80)).filter(Boolean);
    const say = 'Create a new note "' + title + '" in ' + section + ' / ' + topic + (from.length ? ', made from ' + from.join(', ') : '') + '. The originals stay as they are.';
    return { say, args: { title, text, section, topic, from }, label: say };
  },
};
Object.assign(VALIDATORS, VALIDATORS3);

// Words that show Jess really asked for a change. Without one, any action is dropped: a web page or a file cannot start an action by itself.
const CHANGE_WORDS = /\b(add|create|remind|reminder|schedule|book|put|tick|untick|mark|complete|completed|finish|finished|log|capture|jot|task|todo|to-do|event|appointment|meeting|habit|change|edit|update|move|reschedule|postpone|rename|set|spent|spend|paid|deposit|received|trained|training|session|read|note|reflect|reflection|journal|project|save|record|write|note down|remember|delete|remove|bin|trash|erase|cancel|synthesize|synthesise|summarize|summarise|rewrite|combine|merge|condense|rework|draft|email|e-mail|mail|reply|respond|compose|send)\b/i;
export const askedForChange = (userText) => CHANGE_WORDS.test(String(userText || ''));

const store = new Map(); // id -> { type, args, label, session, created, state }
let seq = 0;
const sweep = () => { const now = Date.now(); for (const [k, v] of store) if (now - v.created > TTL) store.delete(k); };

/**
 * raw: the parsed <actions> list. ctx: { userText, session, untrusted } (untrusted = web or attached content was read this turn).
 * Returns { proposed: [{ id, type, label, args }], rejected: [reasons] }.
 */
export function validateActions(raw, ctx = {}) {
  const proposed = [], rejected = [];
  if (!Array.isArray(raw) || !raw.length) return { proposed, rejected };
  const memOnly = !ctx.untrusted && raw.every((x) => x && x.type === 'add_memory'); // a durable fact he just told her may be offered for the Memory note
  if (!memOnly && !askedForChange(ctx.userText)) return { proposed, rejected: ['the request did not ask for a change'] };
  sweep();
  for (const item of raw.slice(0, MAX_ACTIONS)) {
    try {
      if (!item || typeof item !== 'object' || Array.isArray(item)) { rejected.push('not an action'); continue; }
      const type = String(item.type || '');
      const fn = Object.prototype.hasOwnProperty.call(VALIDATORS, type) ? VALIDATORS[type] : null;
      if (!fn) { rejected.push('"' + clean(type, 40) + '" is not an allowed action'); continue; }
      const a = item.args && typeof item.args === 'object' && !Array.isArray(item.args) ? item.args : {};
      if (Object.keys(a).some((k) => PATHISH_KEY.test(k))) { rejected.push(type + ': file paths are not allowed'); continue; }
      if (Object.values(a).some((v) => typeof v === 'string' && FORBIDDEN_PLACE.test(v))) { rejected.push(type + ': that part of the vault is off limits'); continue; }
      if (ctx.untrusted && /^delete_/.test(type)) { rejected.push(type + ': deleting is never proposed after web or file content'); continue; }
      const r = fn(a);
      if (typeof r === 'string') { rejected.push(type + ': ' + r); continue; }
      const id = 'act_' + Date.now().toString(36) + '_' + (++seq);
      store.set(id, { type, args: r.args, label: r.label, say: r.say, session: ctx.session || '', created: Date.now(), state: 'proposed' });
      proposed.push({ id, type, label: r.label, say: r.say || r.label, args: r.args, untrusted: !!ctx.untrusted });
    } catch (e) { rejected.push('could not check an action'); }
  }
  if (raw.length > MAX_ACTIONS) rejected.push('only the first ' + MAX_ACTIONS + ' actions are considered');
  return { proposed, rejected };
}

// ---- 3. after Jess confirmed and the page did it: record it ----
export function actionDone(b) {
  const id = String((b && b.id) || '');
  const p = store.get(id);
  if (!p) return { ok: false, error: 'That proposal has expired.' };
  if (p.state !== 'proposed') return { ok: true, already: true };
  p.state = b.ok ? 'done' : 'failed';
  logAction(p.session, (b.ok ? 'Confirmed by Jess and done: ' : 'Confirmed by Jess but it failed: ') + p.label + (b.ok ? '' : ' (' + clean(b.error, 160) + ')'));
  return { ok: true };
}
/** The page tells us Jess said No (only counted so the same proposal cannot be confirmed later). */
export function actionDeclined(b) {
  const p = store.get(String((b && b.id) || '')); if (p && p.state === 'proposed') p.state = 'declined';
  return { ok: true };
}
/** Did this proposal come from us and is it still waiting? (used by the confirm step) */
export function isPending(id) { const p = store.get(id); return !!p && p.state === 'proposed' && Date.now() - p.created < TTL; }
