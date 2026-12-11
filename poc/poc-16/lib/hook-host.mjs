// PROTOTYPE — POC-16 #8: one hook host that can run as Worker Thread or forked Child Process.
import { createRequire } from 'node:module';
import { workerData, parentPort, threadId } from 'node:worker_threads';

const require = createRequire(import.meta.url);
const mode = workerData?.mode ?? 'child';
const port = mode === 'worker' ? parentPort : null;

const send = (msg) => {
  if (port) port.postMessage(msg);
  else if (process.send) process.send(msg);
};

const state = { native: null, hook: null, counts: { keydown: 0, keyup: 0, mousemove: 0, mousedown: 0, mouseup: 0, wheel: 0 }, startedAt: 0, stoppedAt: 0 };

function loadNative() {
  const t0 = Date.now();
  try {
    const m = require('uiohook-napi');
    state.native = {
      ok: typeof m?.uIOhook?.start === 'function',
      requireMs: Date.now() - t0,
      resolved: require.resolve('uiohook-napi'),
      napi: process.versions.napi,
      modules: process.versions.modules,
      node: process.versions.node,
    };
  } catch (err) {
    state.native = { ok: false, requireMs: Date.now() - t0, error: `${err?.code ?? ''} ${err?.message ?? err}` };
  }
}

function startHook() {
  if (!state.native?.ok) return send({ type: 'started', ok: false, error: 'native' });
  const { uIOhook, EventType } = require('uiohook-napi');
  state.hook = uIOhook;
  const map = {
    [EventType.EVENT_KEY_PRESSED]: 'keydown',
    [EventType.EVENT_KEY_RELEASED]: 'keyup',
    [EventType.EVENT_MOUSE_MOVED]: 'mousemove',
    [EventType.EVENT_MOUSE_PRESSED]: 'mousedown',
    [EventType.EVENT_MOUSE_RELEASED]: 'mouseup',
    [EventType.EVENT_MOUSE_WHEEL]: 'wheel',
  };
  for (const [type, key] of Object.entries(map)) {
    uIOhook.on(type, () => { state.counts[key] += 1; });
  }
  uIOhook.start();
  state.startedAt = Date.now();
  send({ type: 'started', ok: true, pid: process.pid, threadId });
}

function stopHook() {
  try { state.hook?.stop(); } catch {}
  state.stoppedAt = Date.now();
  send({ type: 'stopped', ok: true, counts: state.counts, ranMs: state.stoppedAt - state.startedAt });
}

loadNative();
send({ type: 'ready', mode, pid: process.pid, threadId, native: state.native });

const handle = (msg) => {
  switch (msg?.type) {
    case 'start': return startHook();
    case 'stop': return stopHook();
    case 'ping': return send({ type: 'pong', seq: msg.seq, t: Date.now(), counts: state.counts });
    case 'crash': setTimeout(() => { throw new Error('poc16 deliberate crash'); }, 10); return;
    case 'exit': return process.exit(0);
    default: return;
  }
};

if (port) port.on('message', handle);
else process.on('message', handle);
