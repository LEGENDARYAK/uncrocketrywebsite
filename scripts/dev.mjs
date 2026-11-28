import { watch } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { PROJECT_ROOT } from './validation.mjs';
import { startServer } from './serve.mjs';

let child = null;
let rebuilding = false;
let queued = false;
let timer = null;
let closing = false;

/** A fresh Node process reloads templates and SVG caches after every source edit. */
async function rebuild() {
  if (rebuilding) { queued = true; return true; }
  rebuilding = true;
  const success = await new Promise(resolve => {
    child = spawn(process.execPath, [path.join(PROJECT_ROOT, 'scripts/build.mjs')], { cwd: PROJECT_ROOT, stdio: 'inherit', env: process.env });
    child.once('error', error => { console.error(error.message); resolve(false); });
    child.once('exit', code => resolve(code === 0));
  });
  child = null;
  rebuilding = false;
  if (!success) console.error('Build failed. The last successful version is still served; fix the content and save again.');
  if (queued && !closing) { queued = false; return rebuild(); }
  return success;
}

if (!(await rebuild())) process.exit(1);
const server = await startServer();
const watchers = ['src', 'content', 'public'].map(folder => watch(path.join(PROJECT_ROOT, folder), { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(() => { void rebuild(); }, 120);
}));
console.log('Watching src/, content/, and public/. Refresh the browser after a successful rebuild.');

/** Stop the server, watchers, and a possible in-flight build on normal shutdown. */
function close() {
  if (closing) return;
  closing = true;
  clearTimeout(timer);
  for (const watcher of watchers) watcher.close();
  child?.kill('SIGTERM');
  server.close();
}
process.once('SIGINT', close);
process.once('SIGTERM', close);
