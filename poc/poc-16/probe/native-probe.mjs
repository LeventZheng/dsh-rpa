// PROTOTYPE — POC-16 P0-b: load uiohook-napi inside the Electron Node runtime
// (ELECTRON_RUN_AS_NODE=1) and count real/injected OS input events.
// Usage: node probe/native-probe.mjs [durationMs]
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const durationMs = Number(process.argv[2] ?? 6000);

const out = { node: process.version, electron: process.versions.electron, modules: process.versions.modules, napi: process.versions.napi };
try {
  const t0 = Date.now();
  const { uIOhook } = require('uiohook-napi');
  out.requireMs = Date.now() - t0;
  const counts = { keydown: 0, keyup: 0, mousedown: 0, mouseup: 0, mousemove: 0, wheel: 0 };
  const samples = [];
  for (const evt of Object.keys(counts)) {
    uIOhook.on(evt, (e) => {
      counts[evt] += 1;
      if (samples.length < 8) samples.push({ evt, keycode: e?.keycode, button: e?.button, x: e?.x, y: e?.y });
    });
  }
  uIOhook.start();
  out.started = true;
  await new Promise((r) => setTimeout(r, durationMs));
  uIOhook.stop();
  out.stopped = true;
  out.durationMs = durationMs;
  out.counts = counts;
  out.samples = samples;
  out.ok = counts.keydown > 0;
} catch (err) {
  out.ok = false;
  out.error = `${err?.code ?? ''} ${err?.message ?? err}`;
  out.stack = String(err?.stack ?? '').split('\n').slice(0, 6);
}
process.stdout.write('PROBE_RESULT ' + JSON.stringify(out) + '\n');
process.exit(out.ok ? 0 : 4);
