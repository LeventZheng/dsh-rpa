// PROTOTYPE — POC-16 #8 evidence: a bounded 6s global hook window, then a hard stop.
// Run: node run-hook-window.mjs   (records counts + stop timing; no input is generated here)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'evidence', 'hook-window.json');
const { uIOhook, EventType } = require('uiohook-napi');

const counts = { keydown: 0, keyup: 0, mousemove: 0, mousedown: 0, mouseup: 0, wheel: 0 };
const map = {
  [EventType.EVENT_KEY_PRESSED]: 'keydown',
  [EventType.EVENT_KEY_RELEASED]: 'keyup',
  [EventType.EVENT_MOUSE_MOVED]: 'mousemove',
  [EventType.EVENT_MOUSE_PRESSED]: 'mousedown',
  [EventType.EVENT_MOUSE_RELEASED]: 'mouseup',
  [EventType.EVENT_MOUSE_WHEEL]: 'wheel',
};
for (const [type, key] of Object.entries(map)) uIOhook.on(type, () => { counts[key] += 1; });

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ phase: 'booted', pid: process.pid, versions: process.versions }));
await sleep(1000);
const t0 = Date.now();
uIOhook.start();
fs.writeFileSync(out, JSON.stringify({ phase: 'live', since: Date.now(), pid: process.pid }));
await sleep(6000);
const stopAt = Date.now();
uIOhook.stop();
const stoppedMs = Date.now() - stopAt;
await sleep(1000);
fs.writeFileSync(out, JSON.stringify({ phase: 'done', pid: process.pid, liveMs: stopAt - t0, stoppedMs, counts, versions: process.versions }));
console.log('HOOK_RESULT ' + JSON.stringify({ liveMs: stopAt - t0, stoppedMs, counts }));
process.exit(0);
