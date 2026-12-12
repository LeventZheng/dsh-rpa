// PROTOTYPE — POC-16 #9: 1000 round-trip IPC latency with hrtime (microseconds, no ms rounding).
import path from 'node:path';
import fs from 'node:fs';
import { fork } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const HOST = path.join(here, 'lib', 'hook-host.mjs');
const N = 1000;

const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; };
const us = (ns) => Number(ns) / 1000;
const wait = (em, type) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('timeout ' + type)), 20000);
  const on = (m) => { if (m?.type === type) { clearTimeout(t); em.off('message', on); res(m); } };
  em.on('message', on);
});

async function measure(kind) {
  const host = kind === 'worker'
    ? new Worker(HOST, { workerData: { mode: 'worker' } })
    : fork(HOST, [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  const ready = await wait(host, 'ready');
  const send = (msg) => (kind === 'worker' ? host.postMessage(msg) : host.send(msg));
  send({ type: 'start' });
  await wait(host, 'started');
  const samples = [];
  for (let i = 0; i < N; i += 1) {
    const t0 = process.hrtime.bigint();
    const pong = new Promise((res) => { const on = (m) => { if (m?.type === 'pong' && m.seq === i) { host.off('message', on); res(m); } }; host.on('message', on); });
    send({ type: 'ping', seq: i });
    await pong;
    samples.push(us(process.hrtime.bigint() - t0));
  }
  send({ type: 'stop' });
  await wait(host, 'stopped');
  if (kind === 'worker') await host.terminate(); else host.kill('SIGKILL');
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  return { kind, n: samples.length, meanUs: Number(mean.toFixed(1)), p50Us: Number(pct(samples, 0.5).toFixed(1)), p95Us: Number(pct(samples, 0.95).toFixed(1)), p99Us: Number(pct(samples, 0.99).toFixed(1)), maxUs: Number(Math.max(...samples).toFixed(1)), over20ms: samples.filter((s) => s > 20000).length, versions: process.versions };
}

const out = { at: new Date().toISOString(), node: process.version, execPath: process.execPath, worker: null, child: null };
out.worker = await measure('worker');
out.child = await measure('child');
fs.mkdirSync(path.join(here, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(here, 'evidence', 'ipc-1000.json'), JSON.stringify(out, null, 2));
console.log('IPC_RESULT ' + JSON.stringify(out));
process.exit(0);
