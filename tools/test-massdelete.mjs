import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'md-')); const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@x', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@x' } });
const bare = path.join(root, 'o.git'); fs.mkdirSync(bare); g(bare, 'init', '-q', '--bare', '-b', 'master');
const seed = path.join(root, 's'); fs.mkdirSync(seed); g(seed, 'init', '-q', '-b', 'master');
fs.mkdirSync(path.join(seed, 'n'));
for (let i = 0; i < 30; i++) fs.writeFileSync(path.join(seed, 'n', `Note ${i}.md`), `text ${i}\n`);
g(seed, 'add', '-A'); g(seed, 'commit', '-qm', 's'); g(seed, 'push', '-q', bare, 'master');
const vault = path.join(root, 'v'); g(root, 'clone', '-q', bare, vault); process.env.VAULT_PATH = vault; process.env.DEVICE_NAME = 'pc';
const { gitSyncRun } = await import(new URL('../lib/gitsync.mjs', import.meta.url).href);
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const remoteCount = () => g(bare, 'ls-tree', '-r', '--name-only', 'master').split('\n').filter((f) => f.startsWith('n/')).length;
// a wiped folder: 30 notes missing
fs.rmSync(path.join(vault, 'n'), { recursive: true });
let err = ''; try { await gitSyncRun(); } catch (e) { err = e.message; }
ok(/stopped/i.test(err), 'wiped vault: sync stops with a message: ' + err.slice(0, 60));
ok(remoteCount() === 30 && g(vault, 'rev-list', '--count', 'HEAD').trim() === '1', 'nothing saved or pushed');
ok(!fs.existsSync(path.join(vault, '1 Human/99 Bin')), 'nothing copied to the Bin');
// restore the folder: sync works again
g(vault, 'checkout', '--', '.'); const r0 = await gitSyncRun(); ok(r0.ok, 'after restoring, sync works');
// a few deletes are fine
fs.rmSync(path.join(vault, 'n/Note 1.md')); fs.rmSync(path.join(vault, 'n/Note 2.md'));
const r1 = await gitSyncRun(); ok(r1.ok && remoteCount() === 28, 'two deletes sync normally');
// 25 deletes stop, confirm lets them through (and they go to the Bin)
for (let i = 3; i < 28; i++) fs.rmSync(path.join(vault, `n/Note ${i}.md`));
err = ''; try { await gitSyncRun(); } catch (e) { err = e.message; } ok(/stopped/i.test(err), '25 deletes stop');
const r2 = await gitSyncRun({ confirm: true }); ok(r2.ok && remoteCount() === 3 && fs.readdirSync(path.join(vault, '1 Human/99 Bin')).length === 27, 'with confirm they go through, 27 copies in the Bin');
fs.rmSync(root, { recursive: true, force: true }); console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
