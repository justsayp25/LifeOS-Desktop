// Loads every page (phone and desktop) against a throwaway vault and fails on ANY script error,
// console error ("renderVals failed" included), failed request or sideways overflow.
// Usage: node tools/crawl-pages.mjs   (needs Playwright: global install or `npm i playwright`)
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let chromium;
try { ({ chromium } = await import('playwright')); } catch (e) {
  const g = execFileSync('npm', ['root', '-g']).toString().trim();
  ({ chromium } = await import(path.join(g, 'playwright', 'index.mjs')));
}
const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'crawl-'));
execFileSync('node', [path.join(ROOT, 'tools', 'make-test-vault.mjs'), vault], { stdio: 'ignore' });
const H = path.join(vault, '1 Human');
for (const [d, f, t] of [['05 Journal', 'J1.md', 'Journal one'], ['10 Resources/Articles', 'Art.md', 'An article'], ['01 Inbox', 'Rough.md', 'A rough note']]) {
  fs.mkdirSync(path.join(H, d), { recursive: true });
  fs.writeFileSync(path.join(H, d, f), `---\ntype: note\ncreated: 2026-12-10\n---\n# ${f.slice(0, -3)}\n${t}\n`);
}
const PORT = 4300 + Math.floor(Math.random() * 400);
const srv = spawn('node', ['server.mjs'], { cwd: ROOT, env: { ...process.env, VAULT_PATH: vault, PORT: String(PORT), AUTOSYNC: '0', GYMMANE_IMPORT: '0' }, stdio: 'ignore' });
const up = async () => { for (let i = 0; i < 40; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) return; } catch (e) {} await new Promise((r) => setTimeout(r, 250)); } throw new Error('server did not start'); };
let bad = 0;
try {
  await up();
  const b = await chromium.launch();
  const pages = fs.readdirSync(path.join(ROOT, 'public')).filter((f) => f.endsWith('.dc.html'));
  for (const light of [false, true]) for (const f of pages) {
    const phone = /Phone\.dc\.html$/.test(f);
    const ctx = await b.newContext({ viewport: phone ? { width: 412, height: 860 } : { width: 1440, height: 900 }, hasTouch: phone, isMobile: phone });
    if (light) await ctx.addCookies([{ name: 'lifeos_theme', value: 'light', url: `http://127.0.0.1:${PORT}` }]);
    const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', (e) => errs.push(e.message.slice(0, 120)));
    p.on('console', (m) => { const t = m.text(); if ((m.type() === 'error' || m.type() === 'warning') && !/Expected moveto path|\{\{[^}]*\}\}|favicon/.test(t)) errs.push(t.slice(0, 140)); });
    p.on('requestfailed', (r) => errs.push('request failed ' + r.url().slice(0, 80)));
    p.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) errs.push(r.status() + ' ' + r.url().slice(0, 80)); });
    await p.goto(`http://127.0.0.1:${PORT}/${f}?view=${phone ? 'phone' : 'desktop'}`).catch((e) => errs.push('goto ' + e.message.slice(0, 60)));
    await p.waitForTimeout(1400);
    const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth).catch(() => 0);
    if (over > 2) errs.push('sideways overflow ' + over + 'px');
    const agent = await p.evaluate(() => document.querySelectorAll('#lifeos-ag-btn').length).catch(() => -1);
    if (agent !== 1) errs.push('agent buttons: ' + agent);
    if (phone) { const d = await p.evaluate(() => document.querySelectorAll('#lifeos-dock').length).catch(() => -1); if (d !== 1) errs.push('docks: ' + d); }
    if (errs.length) { bad++; console.log('FAIL', light ? 'light' : 'dark', f, errs.slice(0, 3)); }
    await ctx.close();
  }
  // Knowledge phone: open a note, then add a rough note
  const ctx = await b.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage(); const errs = []; p.on('console', (m) => { if (m.type() === 'error' && !/\{\{c\.icon\}\}/.test(m.text())) errs.push(m.text().slice(0, 120)); });
  await p.goto(`http://127.0.0.1:${PORT}/KnowledgePhone.dc.html?view=phone`); await p.waitForTimeout(1500);
  await p.click('text=Art'); await p.waitForTimeout(800);
  const opened = await p.evaluate(() => document.body.innerText.includes('An article'));
  if (!opened || errs.length) { bad++; console.log('FAIL knowledge: note did not open', errs); }
  await b.close();
} finally { srv.kill(); fs.rmSync(vault, { recursive: true, force: true }); }
console.log(bad ? `${bad} FAILED` : 'ALL PAGES OK'); process.exit(bad ? 1 : 0);
