// PROTOTYPE — POC-16 unit/execution-unit probe (#3 partial, #4, #5, #8, #9, #10, #11, #12).
// Zero production code. Run: node run-units.mjs   (from poc/poc-16)
import fs from 'node:fs';
import path from 'node:path';
import { fork, spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { validateWorkflowName, workflowFilePath, resolveWorkflowsDir, windowTitleMatches, validateWorkflowDoc, nextStatus } from './lib/core.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const results = [];
const check = (id, name, pass, detail) => results.push({ id, name, pass: !!pass, detail });

const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitMsg = (emitter, type, timeoutMs = 15000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timeout waiting ${type}`)), timeoutMs);
  const on = (msg) => { if (msg?.type === type) { clearTimeout(t); emitter.off('message', on); resolve(msg); } };
  emitter.on('message', on);
});

async function pingStats(emitter, target, samples = 200) {
  const lat = [];
  for (let i = 0; i < samples; i += 1) {
    const t0 = Date.now();
    target.postMessage ? target.postMessage({ type: 'ping', seq: i }) : target.send({ type: 'ping', seq: i });
    await new Promise((resolve) => {
      const on = (msg) => { if (msg?.type === 'pong' && msg.seq === i) { lat.push(Date.now() - t0); emitter.off('message', on); resolve(); } };
      emitter.on('message', on);
    });
  }
  return { n: lat.length, p50: pct(lat, 0.5), p95: pct(lat, 0.95), max: Math.max(...lat) };
}

/* ---------------- #4 pure core ---------------- */
{
  const good = validateWorkflowName('  下订单  ');
  const reserved = validateWorkflowName('CON');
  const bads = ['', '..', 'a/b', 'a\\b', 'name. ', 'x'.repeat(101)];
  const verdicts = bads.map((n) => validateWorkflowName(n).ok);
  check('4', 'validateWorkflowName trims, allows reserved (uuid identity), rejects empty/illegal/trailing/long',
    good.ok && good.name === '下订单' && reserved.ok === true && verdicts.every((v) => v === false), { good, reserved, verdicts });

  let uuidRejected = false;
  try { workflowFilePath('C:\\x', 'not-a-uuid'); } catch { uuidRejected = true; }
  check('4', 'workflowFilePath refuses non-uuid identity', uuidRejected, {});

  const r1 = resolveWorkflowsDir({ documents: 'C:\\Users\\leo\\Documents' });
  const r2 = resolveWorkflowsDir({ documents: 'C:\\Users\\leo\\Documents', workflowsDir: 'D:\\wf 中文' });
  check('4', 'resolveWorkflowsDir default + override precedence', r1.endsWith(path.join('Documents', 'DSH RPA Workflows')) && r2 === path.resolve('D:\\wf 中文'), { r1, r2 });

  const tm = [windowTitleMatches('微信 - 登录', '微信').ok, windowTitleMatches('记事本', '微信').ok, windowTitleMatches('x', '').ok];
  check('4', 'windowTitleMatches exact-substring, empty target fails', tm[0] === true && tm[1] === false && tm[2] === false, { tm });

  const base = { schemaVersion: 1, id: 'x', title: 't', recordedAt: '2026-12-12T00:00:00Z', events: [], actions: [], owner: { user: 'leo' }, source: { recordingEngine: 'uiohook' }, durationMs: 10, target: { confidence: 80, require: true, strictWithoutMatch: false } };
  const v1 = validateWorkflowDoc(base).ok;
  const tooNew = validateWorkflowDoc({ ...base, schemaVersion: 2 });
  const malformed = validateWorkflowDoc({ ...base, events: 'nope' });
  const conflict = validateWorkflowDoc({ ...base, target: { confidence: 80, require: true, strictWithoutMatch: true } });
  check('4', 'schema v1 ok / v2 too-new / events type / target conflict', v1 && tooNew.code === 'schema-too-new' && malformed.code === 'schema-invalid' && conflict.problems?.includes('target.conflict'), { tooNew, malformed, conflict });

  const edges = [nextStatus('draft', 'preparing').ok, nextStatus('draft', 'playing').ok, nextStatus('interrupted', 'review').ok, nextStatus('playing', 'review').ok, nextStatus('deleted', 'draft').ok];
  check('4', 'status machine allows only declared edges', edges[0] === true && edges[1] === false && edges[2] === true && edges[3] === true && edges[4] === false, { edges });
}

/* ---------------- #5 dependency lint ---------------- */
{
  const ALLOWED = new Set(['node:fs', 'node:path', 'node:crypto', 'node:module', 'node:worker_threads', 'node:child_process', 'node:os', 'electron', 'uiohook-napi']);
  const lint = (dir) => {
    const bad = [];
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (!fs.statSync(p).isFile() || !/\.(mjs|cjs|js|ts)$/.test(name)) continue;
      const src = fs.readFileSync(p, 'utf8');
      for (const m of src.matchAll(/(?:from\s+|require\(\s*|import\(\s*)['"]([^'"]+)['"]/g)) {
        const spec = m[1];
        if (spec.startsWith('.') || spec.startsWith('node:')) continue;
        if (!ALLOWED.has(spec)) bad.push({ file: name, spec });
      }
    }
    return bad;
  };
  const clean = lint(path.join(here, 'lib'));
  const tmpDir = path.join(here, 'evidence', 'lint-probe');
  fs.mkdirSync(tmpDir, { recursive: true });
  fs.writeFileSync(path.join(tmpDir, 'violation.mjs'), "import express from 'express';\n");
  const caught = lint(tmpDir);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  check('5', 'dependency lint: zero violations in lib + positive control caught', clean.filter((b) => !b.spec.startsWith('electron')).length === 0 && caught.some((b) => b.spec === 'express'), { clean, caught });
}

/* ---------------- #8 worker thread ---------------- */
{
  const mkWorker = () => new Worker(path.join(here, 'lib', 'hook-host.mjs'), { workerData: { mode: 'worker' } });
  const w = mkWorker();
  const ready = await waitMsg(w, 'ready');
  w.postMessage({ type: 'start' });
  const started = await waitMsg(w, 'started');
  const stats = await pingStats(w, w);
  const t0 = Date.now();
  await w.terminate();
  const termMs = Date.now() - t0;
  const w2 = mkWorker();
  const ready2 = await waitMsg(w2, 'ready');
  w2.postMessage({ type: 'start' });
  const started2 = await waitMsg(w2, 'started');
  w2.postMessage({ type: 'stop' });
  const stopped2 = await waitMsg(w2, 'stopped');
  await w2.terminate();
  check('8', 'worker: native loads, hook starts/stops, restart after terminate', ready.native?.ok && started.ok && started2.ok && stopped2.ok && ready2.native?.ok, { native: ready.native, termMs, counts: stopped2.counts });
  check('9', 'worker IPC round-trip p95 (<20ms)', stats.p95 < 20, stats);
}

/* ---------------- #8 child process ---------------- */
{
  const mkChild = () => fork(path.join(here, 'lib', 'hook-host.mjs'), [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  const c = mkChild();
  const ready = await waitMsg(c, 'ready');
  c.send({ type: 'start' });
  const started = await waitMsg(c, 'started');
  const stats = await pingStats(c, c);
  const t0 = Date.now();
  const exit = new Promise((resolve) => c.once('exit', (code, signal) => resolve({ code, signal, ms: Date.now() - t0 })));
  c.kill('SIGKILL');
  const ex = await exit;
  const c2 = mkChild();
  const ready2 = await waitMsg(c2, 'ready');
  c2.send({ type: 'start' });
  const started2 = await waitMsg(c2, 'started');
  c2.send({ type: 'stop' });
  const stopped2 = await waitMsg(c2, 'stopped');
  c2.kill('SIGKILL');
  check('8', 'child: native loads, hook starts/stops, restart after kill', ready.native?.ok && started.ok && started2.ok && stopped2.ok, { native: ready.native, ex, counts: stopped2.counts });
  check('9', 'child IPC round-trip p95 (<20ms)', stats.p95 < 20, stats);
  check('11', 'forced kill of own experiment child returns promptly', ex.ms < 2000 && (ex.signal === 'SIGKILL' || ex.code === 1 || ex.code === 0), ex);
}

/* ---------------- #8 crash isolation ---------------- */
{
  const c = fork(path.join(here, 'lib', 'hook-host.mjs'), [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  await waitMsg(c, 'ready');
  const crashed = new Promise((resolve) => c.once('exit', (code, signal) => resolve({ code, signal })));
  c.send({ type: 'crash' });
  const ex = await crashed;
  const parentAlive = process.pid > 0;
  check('8', 'child crash is isolated (parent alive, non-zero exit)', parentAlive && ex.code !== 0, ex);
}

/* ---------------- #10 stop latency while spinning ---------------- */
{
  const sab = new SharedArrayBuffer(4);
  const arr = new Int32Array(sab);
  const w = new Worker(path.join(here, 'lib', 'spin-host.mjs'), { workerData: { sab } });
  await waitMsg(w, 'armed');
  const done = waitMsg(w, 'spun-exit', 5000);
  w.postMessage({ type: 'go' });
  await sleep(120);
  const t0 = Date.now();
  Atomics.store(arr, 0, 1);
  const res = await done;
  const observedMs = res.observedAt - t0;
  await w.terminate();
  check('10', 'stop flag observed by spinning loop <=100ms', observedMs <= 100, { observedMs, spinMs: res.spinMs });
}

/* ---------------- #11 heartbeat child kill ---------------- */
{
  const beat = path.join(here, 'evidence', 'kill-heartbeat.json');
  fs.rmSync(beat, { force: true });
  const c = fork(path.join(here, 'lib', 'kill-target.mjs'), [beat], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  const ready = await waitMsg(c, 'ready');
  await sleep(400);
  const before = JSON.parse(fs.readFileSync(beat, 'utf8'));
  const t0 = Date.now();
  const ex = new Promise((resolve) => c.once('exit', (code, signal) => resolve({ code, signal, ms: Date.now() - t0 })));
  c.kill('SIGKILL');
  const killed = await ex;
  await sleep(400);
  const after = JSON.parse(fs.readFileSync(beat, 'utf8'));
  check('11', 'killed child stops heartbeating and is gone', killed.ms < 2000 && after.n === before.n, { pid: ready.pid, before: before.n, after: after.n, killed });
}

/* ---------------- #12 temp cleanup ---------------- */
{
  const dir = path.join(here, 'evidence', 'cleanup-probe');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.tmp-abc.json'), '{}');
  fs.writeFileSync(path.join(dir, '.tmp-def.json'), '{}');
  fs.writeFileSync(path.join(dir, 'stale-empty.json'), '');
  fs.writeFileSync(path.join(dir, 'valid.json'), '{"schemaVersion":1}');
  const cleanup = (d) => {
    let removed = 0;
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      const isTmp = name.startsWith('.tmp-');
      const isEmpty = fs.statSync(p).size === 0;
      if (isTmp || isEmpty) { fs.rmSync(p, { force: true }); removed += 1; }
    }
    return removed;
  };
  const removed = cleanup(dir);
  const left = fs.readdirSync(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  check('12', 'cleanup removes own tmp + empty orphans, keeps valid files', removed === 3 && left.length === 1 && left[0] === 'valid.json', { removed, left });
}

/* ---------------- #3 partial: package resolution in installed layout ---------------- */
{
  const pkgRoot = path.join(here, 'node_modules', 'dsh-rpa-poc16');
  const installed = fs.existsSync(path.join(pkgRoot, 'index.mjs')) && fs.existsSync(path.join(pkgRoot, 'cordis.patch.yml'));
  let nativeFromPkg = null;
  if (installed) {
    const reqFromPkg = createRequire(path.join(pkgRoot, 'index.mjs'));
    try { nativeFromPkg = reqFromPkg.resolve('uiohook-napi'); } catch (err) { nativeFromPkg = `ERR ${err.code}`; }
  }
  const tgz = path.join(here, 'dsh-rpa-poc16-0.0.0.tgz');
  check('3', 'installed package resolves its native dep and ep files (PARTIAL: no asar)', installed && String(nativeFromPkg).includes('uiohook-napi'), { installed, nativeFromPkg, tgz: fs.existsSync(tgz) ? fs.statSync(tgz).size : 0 });
}

fs.mkdirSync(path.join(here, 'evidence'), { recursive: true });
const summary = {
  at: new Date().toISOString(),
  node: process.version,
  execPath: process.execPath,
  versions: process.versions,
  pass: results.filter((r) => r.pass).length,
  fail: results.filter((r) => !r.pass).length,
  results,
};
fs.writeFileSync(path.join(here, 'evidence', 'units.json'), JSON.stringify(summary, null, 2));
console.log('UNITS_RESULT ' + JSON.stringify({ pass: summary.pass, fail: summary.fail, failed: results.filter((r) => !r.pass).map((r) => r.id + ' ' + r.name) }));
process.exit(summary.fail === 0 ? 0 : 1);
