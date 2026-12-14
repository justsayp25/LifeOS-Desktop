import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-')); const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@x', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@x' } });
const bare = path.join(root, 'o.git'); fs.mkdirSync(bare); g(bare, 'init', '-q', '--bare', '-b', 'master');
const seed = path.join(root, 's'); fs.mkdirSync(seed); g(seed, 'init', '-q', '-b', 'master'); fs.writeFileSync(path.join(seed, 'a.md'), 'a\n');
g(seed, 'add', '-A'); g(seed, 'commit', '-qm', 's'); g(seed, 'push', '-q', bare, 'master');
const vault = path.join(root, 'v'); g(root, 'clone', '-q', bare, vault); process.env.VAULT_PATH = vault; process.env.DEVICE_NAME = 'pc';
const { gitSyncRun } = await import(new URL('../lib/gitsync.mjs', import.meta.url).href);
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const lock = path.join(vault, '.git', 'index.lock');
// a fresh lock (could be a running git): left alone, sync says so
fs.writeFileSync(lock, ''); fs.writeFileSync(path.join(vault, 'b.md'), 'b\n');
let err = ''; try { await gitSyncRun(); } catch (e) { err = e.message; }
ok(fs.existsSync(lock) && /lock/i.test(err), 'fresh lock stays, plain message: ' + err.slice(0, 50));
// an old lock (10 min): removed, sync works, the note is saved
const old = new Date(Date.now() - 10 * 60 * 1000); fs.utimesSync(lock, old, old);
const r = await gitSyncRun();
ok(r.ok && !fs.existsSync(lock), 'old lock removed, sync ok');
ok(g(bare, 'ls-tree', '--name-only', 'master').includes('b.md'), 'the note was pushed');
fs.rmSync(root, { recursive: true, force: true }); console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
