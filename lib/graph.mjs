// Live note graph: every note in the vault and the [[links]] between them (read only).
import { walkMd, readNote, fs, path, VAULT } from './util.mjs';

const ROOTS = ['00 Core', '01 Inbox', '02 Daily', '03 Tasks', '04 Projects', '05 Journal', '06 Spiritual', '07 People', '08 Places', '09 Knowledge', '10 Resources', '11 Health', '12 MMA', '13 Finance', '14 Work', '15 Indexes', '16 Performance Review', '2 Machine', '99 Bin', 'Root'];

export function buildGraph() {
  const groups = [...ROOTS];
  const files = walkMd(VAULT).filter((abs) => !abs.split(path.sep).includes('.obsidian'));
  const nodes = [];
  const byName = new Map();
  for (const abs of files) {
    const r = path.relative(VAULT, abs).split(path.sep);
    const top = r[0] === '1 Human' ? r[1] : r[0];
    let g = groups.indexOf(r.length === 1 ? 'Root' : String(top));
    if (g < 0) g = groups.indexOf('Root');
    const name = path.basename(abs, '.md');
    const i = nodes.length;
    nodes.push([name, g, abs]);
    const k = name.toLowerCase();
    if (!byName.has(k)) byName.set(k, i);
  }
  const seen = new Set(), edges = [];
  nodes.forEach((n, i) => {
    let text = '';
    try { text = readNote(n[2]).text; } catch { return; }
    for (const m of text.matchAll(/\[\[([^\]|#\n]+)(?:[#|][^\]]*)?\]\]/g)) {
      const j = byName.get(m[1].trim().toLowerCase().split('/').pop());
      if (j === undefined || j === i) continue;
      const key = i < j ? i + ':' + j : j + ':' + i;
      if (!seen.has(key)) { seen.add(key); edges.push([Math.min(i, j), Math.max(i, j)]); }
    }
  });
  return { g: groups, n: nodes.map(([name, g]) => [name, g]), e: edges };
}
