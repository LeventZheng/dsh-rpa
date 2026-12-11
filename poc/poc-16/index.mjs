// PROTOTYPE — POC-16 host entry: proves a plain bundle can be loaded by the real
// DSH Host (main process) and that a native N-API module can be required there.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

export const name = 'dsh-rpa-poc16';
export const inject = [];

export function apply(ctx, config = {}) {
  const require = createRequire(import.meta.url);
  const beatFile = config.heartbeatFile || path.join(os.tmpdir(), 'dsh-rpa-poc16-heartbeat.json');
  const beat = {
    at: new Date().toISOString(),
    pid: process.pid,
    execPath: process.execPath,
    versions: process.versions,
    config,
    native: {},
  };
  try {
    const t0 = Date.now();
    const mod = require('uiohook-napi');
    beat.native = {
      ok: typeof mod?.uIOhook?.start === 'function',
      requireMs: Date.now() - t0,
      exports: Object.keys(mod ?? {}),
    };
  } catch (err) {
    beat.native = { ok: false, error: `${err?.code ?? ''} ${err?.message ?? err}` };
  }
  try {
    fs.writeFileSync(beatFile, JSON.stringify(beat, null, 2));
  } catch (err) {
    console.error('[poc16] heartbeat write failed', err?.message);
  }
  try {
    ctx?.logger?.info?.('[poc16] host bundle loaded, heartbeat=' + beatFile);
  } catch { /* logger shape varies */ }
}
