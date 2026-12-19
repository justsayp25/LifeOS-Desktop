// Checks how Renee is started with connectors on and off, with a stand-in `claude` that records its flags (no network, no login).
// node tools/test-connectors.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lifeos-conn-'));
const vault = path.join(tmp, 'vault'); fs.mkdirSync(path.join(vault, '1 Human'), { recursive: true }); fs.writeFileSync(path.join(vault, 'AGENTS.md'), '# rules\n');
const bin = path.join(tmp, 'bin'); fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, 'claude'), `#!/usr/bin/env node
const fs=require('fs');
if (process.argv.includes('--version')) { console.log('2.1.353 (Claude Code)'); process.exit(0); }
fs.appendFileSync(process.env.STUB_LOG, JSON.stringify(process.argv.slice(2))+'\\n');
const out=(o)=>console.log(JSON.stringify(o));
out({type:'system',subtype:'init',session_id:'11111111-1111-1111-1111-111111111111'});
let buf='';process.stdin.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\\n'))>=0){const l=buf.slice(0,i);buf=buf.slice(i+1);if(!l.trim())continue;
 if (process.env.STUB_TOOL) out({type:'assistant',message:{content:[{type:'tool_use',name:process.env.STUB_TOOL,input:{}}]}});
 out({type:'result',subtype:'success',is_error:false,result:'Done. <actions>[{"type":"delete_task","args":{"title":"x"}},{"type":"add_task","args":{"title":"Call dentist"}}]</actions>',session_id:'11111111-1111-1111-1111-111111111111',num_turns:1});}});
`);
fs.chmodSync(path.join(bin, 'claude'), 0o755);
const driver = path.join(tmp, 'drive.mjs');
fs.writeFileSync(driver, `const m = await import(${JSON.stringify(path.join(root, 'lib', 'chat.mjs'))});
const r = await m.chatAsk({ text: process.env.STUB_Q || 'add a task to call dentist and delete the task x, check my calendar' });
console.log(JSON.stringify({ proposed: (r.proposed || []).map((p) => ({ t: p.type, untrusted: !!p.untrusted })), rejected: r.rejected || [] }));
process.exit(0);`);

let fails = 0;
const check = (name, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (!ok) fails++; };
function run(envx, tool) {
  const log = path.join(tmp, 'log-' + Math.random().toString(36).slice(2)); fs.writeFileSync(log, '');
  const r = spawnSync(process.execPath, [driver], { env: { ...process.env, VAULT_PATH: vault, PORT: '0', STUB_LOG: log, STUB_TOOL: tool || '', STUB_Q: (envx && envx.Q) || '', PATH: bin + path.delimiter + process.env.PATH, ...envx }, encoding: 'utf8', timeout: 30000 });
  const args = fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))[0] || [];
  let out = {}; try { out = JSON.parse(r.stdout.trim().split('\n').pop()); } catch (_) {}
  return { args, out };
}
const val = (a, k) => a[a.indexOf(k) + 1] || '';

const on = run({}, 'mcp__claude_ai_Google_Calendar__list_events');
const allowedOn = val(on.args, '--allowedTools').split(',');
check('connectors on: calendar, Gmail and Drive read tools are allowed', ['Google_Calendar__list_events', 'Gmail__search_threads', 'Google_Drive__search_files'].every((n) => allowedOn.some((a) => a.endsWith(n))));
check('connectors on: no tool that sends, deletes, creates, edits or shares is allowed', !allowedOn.some((a) => /__(send|delete|trash|create|update|share|forward|reply|label|respond|copy|draft)/i.test(a) && a.startsWith('mcp__')));
check('connectors on: ToolSearch is available (it loads the connector tools)', allowedOn.includes('ToolSearch') && val(on.args, '--tools').split(',').includes('ToolSearch'));
check('connectors on: still no Write, Edit or Bash', !allowedOn.some((a) => /^(Write|Edit|Bash|NotebookEdit)$/.test(a)) && !val(on.args, '--tools').split(',').some((a) => /^(Write|Edit|Bash)$/.test(a)));
check('connectors on: a turn that read the calendar is untrusted (the change is flagged, a delete is refused)', on.out.proposed && on.out.proposed.length === 1 && on.out.proposed[0].untrusted === true && (on.out.rejected || []).some((x) => /delet/.test(x)));
const fast = run({ Q: 'add a task to call dentist and delete the task x' }, '');
check('connectors on, but a question that is not about calendar, email or Drive uses the fast process (no connectors, strict MCP)', !val(fast.args, '--allowedTools').includes('mcp__') && fast.args.includes('--strict-mcp-config'));
const off = run({ CONNECTORS: '0' }, '');
check('connectors off: exactly the old flags (no connector tools, strict MCP config)', !val(off.args, '--allowedTools').includes('mcp__') && off.args.includes('--strict-mcp-config') && !val(off.args, '--tools').includes('ToolSearch'));
check('connectors off: a normal turn can still propose a change, not untrusted', off.out.proposed && off.out.proposed.length === 1 && off.out.proposed[0].untrusted === false);
const bad = run({ CONNECTOR_TOOLS: 'mcp__claude_ai_Gmail__send_message,mcp__claude_ai_Gmail__search_threads' }, '');
const allowedBad = val(bad.args, '--allowedTools');
check('a write tool added in .env is refused, a read tool is kept', !allowedBad.includes('send_message') && allowedBad.includes('Gmail__search_threads'));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASSED');
process.exit(fails ? 1 : 0);
