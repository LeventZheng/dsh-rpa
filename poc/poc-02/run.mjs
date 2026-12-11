#!/usr/bin/env node
// PROTOTYPE (POC-02) — throwaway experiment code, not production.
// Verifies: path resolution, read-only handling, atomic writes, schema compat,
// cross-process concurrency, illegal names.
// Zero dependencies; Node 24+; Windows-only assertions.
//
// Usage:  node run.mjs                 # orchestrator, writes evidence/
//         node run.mjs --worker ...    # internal: one concurrent writer process

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCHEMA_VERSION = 1;
const here = path.dirname(fileURLToPath(import.meta.url));
const evidenceDir = path.join(here, 'evidence');

// ---------------------------------------------------------------- storage lib

const RESERVED = new Set(
  ['CON', 'PRN', 'AUX', 'NUL',
    ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`),
    ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`)]
);

const defaultIO = {
  openSync: (p, f) => fs.openSync(p, f),
  writeAllSync: (fd, buf) => { fs.writeSync(fd, buf); },
  closeSync: (fd) => fs.closeSync(fd),
  renameSync: (a, b) => fs.renameSync(a, b),
  unlinkSync: (p) => fs.unlinkSync(p),
  appendFileSync: (p, data) => fs.appendFileSync(p, data),
  mkdirSync: (p, o) => fs.mkdirSync(p, o),
  existsSync: (p) => fs.existsSync(p),
};

function sanitizeStem(name) {
  let s = String(name ?? 'workflow').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
  s = s.replace(/[. ]+$/g, '').trim().slice(0, 80);
  if (!s) s = 'workflow';
  const base = s.split('.')[0].toUpperCase();
  if (RESERVED.has(base)) s = 'wf-' + s;
  return s;
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Claim a final name atomically with O_EXCL; collisions get -2, -3, ...
// Returns { file, attempt } (file = absolute path, attempt = 0 => base name).
function claimName(dir, stem, io) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const file = path.join(dir, attempt === 0 ? `${stem}.json` : `${stem}-${attempt + 1}.json`);
    try {
      const fd = io.openSync(file, 'wx');
      io.closeSync(fd);
      return { file, attempt };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      sleepSync(1 + Math.floor(Math.random() * 3));
    }
  }
  throw Object.assign(new Error('name conflict: exhausted 100 candidates'), { code: 'ENAME_CONFLICT' });
}

function makeRecord(wf) {
  const now = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    kind: 'workflow',
    id: wf.id ?? crypto.randomUUID(),
    name: wf.name,
    status: wf.status ?? 'draft',
    createdAt: wf.createdAt ?? now,
    updatedAt: now,
    events: wf.events ?? [],
    meta: wf.meta ?? {},
  };
}

// Atomic save: content -> unique temp in same dir -> claim final name -> rename.
function saveWorkflowSync(dir, wf, io = defaultIO) {
  io.mkdirSync(dir, { recursive: true });
  const record = makeRecord(wf);
  const json = JSON.stringify(record, null, 2);
  const tmp = path.join(dir, `.tmp-${process.pid}-${crypto.randomBytes(5).toString('hex')}`);
  let fd;
  try {
    fd = io.openSync(tmp, 'w');
    io.writeAllSync(fd, Buffer.from(json, 'utf8'));
    io.closeSync(fd);
    fd = undefined;
    const { file, attempt } = claimName(dir, sanitizeStem(wf.name), io);
    io.renameSync(tmp, file);
    return { ok: true, path: file, record, attempt };
  } catch (err) {
    try { if (fd !== undefined) io.closeSync(fd); } catch { /* ignore */ }
    try { io.unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
}

function loadWorkflowSync(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    return { ok: false, code: 'io-error', message: String(err?.message ?? err) };
  }
  if (raw.length === 0) return { ok: false, code: 'incomplete-empty' };
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    return { ok: false, code: 'corrupt' };
  }
  const v = obj?.schemaVersion;
  if (v === SCHEMA_VERSION) return { ok: true, data: obj };
  if (typeof v === 'number' && v > SCHEMA_VERSION) return { ok: false, code: 'schema-too-new', found: v };
  return { ok: false, code: 'schema-unsupported', found: v };
}

function appendJsonlSync(file, events, io = defaultIO) {
  for (const ev of events) io.appendFileSync(file, JSON.stringify(ev) + '\n');
}

function resolveWorkflowsDir(config = {}) {
  // Config wins; otherwise Documents/dsh-rpa/workflows via KnownFolder API.
  if (typeof config.workflowsDir === 'string' && config.workflowsDir.trim()) {
    return { dir: path.resolve(config.workflowsDir.trim()), source: 'config' };
  }
  return { dir: path.join(knownDocumentsDir(), 'dsh-rpa', 'workflows'), source: 'default' };
}

function knownDocumentsDir() {
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
    "[Environment]::GetFolderPath('MyDocuments')"], { encoding: 'utf8' });
  const out = (r.stdout ?? '').trim().split(/\r?\n/).filter(Boolean).pop();
  if (r.status !== 0 || !out) throw new Error('KnownFolder lookup failed: ' + String(r.stderr || r.status));
  return out;
}

// ------------------------------------------------------------------ worker mode

if (process.argv.includes('--worker')) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };
  const dir = arg('--dir');
  const name = arg('--name');
  const payload = arg('--payload') ?? 'x';
  try {
    const res = saveWorkflowSync(dir, {
      name, events: [{ type: 'key', payload }], meta: { payload },
    });
    process.stdout.write(JSON.stringify({ ok: true, path: res.path, id: res.record.id, name: res.record.name, payload }) + '\n');
  } catch (err) {
    process.stdout.write(JSON.stringify({ ok: false, code: err?.code, message: String(err?.message ?? err) }) + '\n');
    process.exitCode = 3;
  }
  process.exit();
}

// ----------------------------------------------------------------- orchestrator

const results = [];
function record(id, title, status, detail, extra = {}) {
  results.push({ id, title, status, detail, ...extra });
  console.log(`[${status}] ${id} ${title} — ${detail}`);
}

function runNode(script, args, opts = {}) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', ...opts });
}

function dupStdout(script, args) {
  return spawn(process.execPath, [script, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const fileHash = (p) => sha256(fs.readFileSync(p));

function t0Env(baseDir) {
  const info = {
    platform: process.platform, release: os.release(), arch: process.arch,
    node: process.version, execPath: process.execPath,
    longPaths: spawnSync('powershell', ['-NoProfile', '-Command',
      "(Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem').LongPathsEnabled"], { encoding: 'utf8' }).stdout.trim(),
    documents: knownDocumentsDir(),
    userProfileName: process.env.USERNAME,
    temp: os.tmpdir(),
    baseDir,
  };
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.writeFileSync(path.join(evidenceDir, 'env.json'), JSON.stringify(info, null, 2));
  record('T0', 'environment evidence', 'INFO', `node ${info.node}, win ${info.release}, longPaths=${info.longPaths}`);
  return info;
}

// T1 — path resolution (Documents via KnownFolder, unicode/space dir, config override)
function t1Paths(baseDir, docs) {
  const ok = [];
  const unicodeDir = path.join(baseDir, '录制 测试-中文');
  try {
    // no hard-coded "Documents" literal: docs came from KnownFolder; verify shape
    ok.push(['knownFolder shape', /^[A-Za-z]:\\/.test(docs)]);
    const res = saveWorkflowSync(unicodeDir, { name: '中文路径测试', events: [{ type: 'key', payload: 'a' }] });
    const loaded = loadWorkflowSync(res.path);
    ok.push(['unicode+space roundtrip', loaded.ok === true && loaded.data.name === '中文路径测试']);
    ok.push(['file inside requested dir', path.dirname(res.path) === path.resolve(unicodeDir)]);
    // config override wins over default
    const custom = path.join(baseDir, '自定义 工作流目录');
    const r1 = resolveWorkflowsDir({ workflowsDir: custom });
    ok.push(['workflowsDir override honored', r1.dir === path.resolve(custom) && r1.source === 'config']);
    fs.mkdirSync(custom, { recursive: true });
    const r2 = saveWorkflowSync(r1.dir, { name: '覆盖目录', events: [] });
    ok.push(['write into override dir', fs.existsSync(r2.path) && loadWorkflowSync(r2.path).ok === true]);
    // default resolution shape (not written here to keep %TEMP% isolated)
    const rd = resolveWorkflowsDir({});
    ok.push(['default dir derives from Documents', rd.source === 'default' && rd.dir.startsWith(docs)]);
  } catch (err) {
    ok.push(['exception', false]);
    record('T1', 'path resolution', 'FAIL', `exception: ${err?.message}`);
    return;
  }
  const failed = ok.filter(([, v]) => !v);
  record('T1', 'path resolution', failed.length ? 'FAIL' : 'PASS',
    failed.length ? `failed: ${failed.map(([k]) => k).join(', ')}` : `${ok.length} checks; unicode dir ${unicodeDir}`,
    { checks: ok });
  record('T1b', 'Chinese Windows username', 'NOT TESTED',
    `本机 USERNAME=${process.env.USERNAME} 为 ASCII，无法在本机验证中文用户名；已用非 ASCII 目录名（T1）作为替代证据，不能视为中文用户名场景通过。`);
}

// T2 — read-only dir: explicit error, no silent fallback, no partial files
function t2Readonly(baseDir) {
  const dir = path.join(baseDir, 'readonly-dir');
  fs.mkdirSync(dir, { recursive: true });
  // Deny add-file/add-subdir (WD,AD) to Everyone on this isolated dir only.
  // Full (W) also blocks directory enumeration on this host (observed), which
  // would remove the listable-but-unwritable case we need to model.
  const deny = spawnSync('icacls', [dir, '/deny', '*S-1-1-0:(OI)(CI)(WD,AD)'], { encoding: 'utf8' });
  if (deny.status !== 0) {
    record('T2', 'read-only handling', 'BLOCKED', `icacls deny failed: ${(deny.stdout || deny.stderr).trim()}`);
    return;
  }
  try {
    let code;
    try {
      saveWorkflowSync(dir, { name: '只读测试', events: [] });
      code = 'NO-ERROR';
    } catch (err) {
      code = err?.code;
    }
    const entries = fs.readdirSync(dir);
    const leftOver = entries.filter((n) => n.startsWith('.tmp-') || n.endsWith('.json'));
    // design: caller must surface error with the actual attempted dir; no fallback dir created
    const resolved = resolveWorkflowsDir({ workflowsDir: dir });
    record('T2', 'read-only handling',
      code === 'EACCES' || code === 'EPERM' ? 'PASS' : 'FAIL',
      `write error code=${code}; residue=[${leftOver.join(',')}]; resolved stays at configured dir (source=${resolved.source}, same=${resolved.dir === path.resolve(dir)})`,
      { errorCode: code, residue: leftOver, noSilentSwitch: resolved.dir === path.resolve(dir) });
  } finally {
    spawnSync('icacls', [dir, '/remove:d', '*S-1-1-0'], { encoding: 'utf8' });
    // verify restored
    let restored = false;
    try { saveWorkflowSync(dir, { name: '恢复验证', events: [] }); restored = true; } catch { /* ignore */ }
    record('T2b', 'read-only restore', restored ? 'PASS' : 'FAIL', `write works again=${restored}`);
    record('T2c', 'degrade-to-other-dir display', 'PARTIAL',
      '解析器返回 {dir, source} 且写入失败时原样抛出错误（含尝试目录），未静默切换；「显示实际目录/用户选择降级目录」属 Dashboard UI 层，本纯 Node POC 不覆盖。');
  }
}

// T3 — ENOSPC injection (injected vs real disk-full recorded separately)
function t3Enospc(baseDir) {
  const dir = path.join(baseDir, 'enospc');
  fs.mkdirSync(dir, { recursive: true });
  const jsonl = path.join(dir, 'draft-abc.jsonl');
  let written = 0;
  const limit = 100;
  const io = {
    ...defaultIO,
    appendFileSync: (p, data) => {
      const buf = Buffer.from(data);
      if (written + buf.length > limit) throw Object.assign(new Error('ENOSPC: no space left on device (injected)'), { code: 'ENOSPC' });
      fs.appendFileSync(p, buf); written += buf.length;
    },
    writeAllSync: (fd, buf) => {
      if (written + buf.length > limit) throw Object.assign(new Error('ENOSPC: no space left on device (injected)'), { code: 'ENOSPC' });
      fs.writeSync(fd, buf); written += buf.length;
    },
  };
  const events = Array.from({ length: 10 }, (_, i) => ({ type: 'key', t: i, k: 'a'.repeat(20) }));
  let errCode;
  try {
    appendJsonlSync(jsonl, events, io);
  } catch (err) {
    errCode = err.code;
  }
  const lines = fs.readFileSync(jsonl, 'utf8').split('\n').filter(Boolean);
  const allParse = lines.every((l) => { try { JSON.parse(l); return true; } catch { return false; } });
  fs.writeFileSync(jsonl, lines.join('\n') + '\n');
  let saveCode;
  try {
    saveWorkflowSync(dir, { name: '磁盘满后保存', events: [], status: 'interrupted', meta: { errorCode: errCode } }, io);
  } catch (err) {
    saveCode = err.code;
  }
  const temps = fs.readdirSync(dir).filter((n) => n.startsWith('.tmp-'));
  const passthrough = errCode === 'ENOSPC' && lines.length > 0 && lines.length < events.length && allParse && temps.length === 0;
  record('T3', 'ENOSPC injection', passthrough ? 'PASS' : 'FAIL',
    `error=${errCode}; kept ${lines.length}/${events.length} JSONL lines, allParse=${allParse}, tempLeftOver=${temps.length}, postSaveCode=${saveCode}`,
    { injected: true, keptLines: lines.length, total: events.length });
  record('T3b', 'real disk full', 'BLOCKED',
    '真实 ENOSPC 未制造：需独立卷/VHD 或管理员创建小卷（本轮授权禁止改真实环境），按验收要求单独记录，模拟通过不等同真实通过。');
  // Recovery: once space is available again, the interrupted draft must be
  // persisted with an explicit status instead of a half-written workflow.
  const rec = saveWorkflowSync(dir, {
    name: '磁盘满恢复草稿', status: 'interrupted', events: [],
    meta: { errorCode: errCode, interruptedAt: new Date().toISOString() },
  });
  const recLoaded = loadWorkflowSync(rec.path);
  record('T3c', 'interrupted draft recovery',
    recLoaded.ok && recLoaded.data.status === 'interrupted' && recLoaded.data.meta.errorCode === 'ENOSPC' ? 'PASS' : 'FAIL',
    `recovered=${recLoaded.ok}, status=${recLoaded.data?.status}, errorCode=${recLoaded.data?.meta?.errorCode}`);
}

// T4 — schema compatibility, no silent overwrite
function t4Schema(baseDir) {
  const dir = path.join(baseDir, 'schema');
  fs.mkdirSync(dir, { recursive: true });
  const mk = (name, obj) => { const p = path.join(dir, name); fs.writeFileSync(p, typeof obj === 'string' ? obj : JSON.stringify(obj)); return p; };
  const pNew = mk('v999.json', { schemaVersion: 999, name: 'future' });
  const pOld = mk('v0.json', { schemaVersion: 0, name: 'ancient' });
  const pCur = mk('v1.json', { schemaVersion: 1, name: 'current', events: [] });
  const pBad = mk('corrupt.json', '{ this is not json');
  const before = { n: fileHash(pNew), o: fileHash(pOld) };
  const rNew = loadWorkflowSync(pNew);
  const rOld = loadWorkflowSync(pOld);
  const rCur = loadWorkflowSync(pCur);
  const rBad = loadWorkflowSync(pBad);
  const after = { n: fileHash(pNew), o: fileHash(pOld) };
  const assumptions = {
    'newer rejected with code': rNew.code === 'schema-too-new',
    'older reported unsupported': rOld.code === 'schema-unsupported',
    'current loads': rCur.ok === true,
    'corrupt detected': rBad.code === 'corrupt',
    'high-version file untouched': before.n === after.n,
    'low-version file untouched': before.o === after.o,
  };
  const failed = Object.entries(assumptions).filter(([, v]) => !v).map(([k]) => k);
  record('T4', 'schema compatibility', failed.length ? 'FAIL' : 'PASS',
    failed.length ? `failed: ${failed.join(', ')}` : `codes: new=${rNew.code}, old=${rOld.code}, cur=ok, corrupt=${rBad.code}`,
    { assumptions });
}

// T6 — illegal / reserved names
function t6Names(baseDir) {
  const dir = path.join(baseDir, 'names');
  fs.mkdirSync(dir, { recursive: true });
  const names = ['CON', 'PRN', 'aux', 'NUL', 'COM1', 'LPT1',
    'a<b>c:d"e/f\\g|h?i*j', 'trailing space ', 'trailing dot.', 'x'.repeat(300)];
  const checks = [];
  const files = [];
  for (const name of names) {
    try {
      const res = saveWorkflowSync(dir, { name, events: [] });
      const base = path.basename(res.path);
      const bad = /[<>:"/\\|?*\u0000-\u001f]/.test(base) || /[. ]$/.test(base) || base.length > 120;
      const loaded = loadWorkflowSync(res.path);
      checks.push([name.slice(0, 20), !bad && loaded.ok && loaded.data.name === name]);
      files.push({ name: name.slice(0, 40), file: base, pathLength: res.path.length });
    } catch (err) {
      checks.push([name.slice(0, 20), false]);
      files.push({ name: name.slice(0, 40), error: String(err?.message) });
    }
  }
  const failed = checks.filter(([, v]) => !v).map(([k]) => k);
  const maxPath = Math.max(...files.map((f) => f.pathLength ?? 0));
  record('T6', 'illegal & reserved names', failed.length ? 'FAIL' : 'PASS',
    failed.length ? `failed: ${failed.join(' | ')}` : `${checks.length} names, display names preserved, maxPath=${maxPath}`,
    { files });
}

// T5 — cross-process concurrency (20 rounds x (4 distinct + 2 same-name))
async function t5Concurrency(baseDir, rounds = 20) {
  const allFailures = [];
  let uniqueIds = new Set();
  for (let round = 1; round <= rounds; round++) {
    const dir = path.join(baseDir, 'concurrency', `round-${round}`);
    fs.mkdirSync(dir, { recursive: true });
    const jobs = [];
    for (let i = 0; i < 4; i++) {
      jobs.push({ name: `并行-${i}`, payload: `p${i}`, proc: dupStdout(here + '/run.mjs', ['--worker', '--dir', dir, '--name', `并行-${i}`, '--payload', `p${i}`]) });
    }
    for (const p of ['same-A', 'same-B']) {
      jobs.push({ name: '同名冲突', payload: p, proc: dupStdout(here + '/run.mjs', ['--worker', '--dir', dir, '--name', '同名冲突', '--payload', p, '--same']) });
    }
    const outs = await Promise.all(jobs.map((j) => new Promise((resolve) => {
      let out = '';
      j.proc.stdout.on('data', (d) => { out += d; });
      j.proc.on('close', (code) => resolve({ code, out, job: j }));
    })));
    const files = fs.readdirSync(dir).filter((n) => n.endsWith('.json'));
    const parsed = files.map((n) => ({ n, r: loadWorkflowSync(path.join(dir, n)) }));
    const badParse = parsed.filter((p) => !p.r.ok).map((p) => p.n);
    const payloads = parsed.map((p) => p.r.data?.meta?.payload).sort();
    const ids = parsed.map((p) => p.r.data?.id);
    ids.forEach((id) => uniqueIds.add(id));
    const temps = fs.readdirSync(dir).filter((n) => n.startsWith('.tmp-'));
    const fail = [];
    if (files.length !== 6) fail.push(`fileCount=${files.length}`);
    if (badParse.length) fail.push(`unparseable=${badParse.join(',')}`);
    if (new Set(ids).size !== 6) fail.push('duplicateIds');
    if (JSON.stringify(payloads) !== JSON.stringify(['p0', 'p1', 'p2', 'p3', 'same-A', 'same-B'])) fail.push(`payloads=${JSON.stringify(payloads)}`);
    if (temps.length) fail.push(`tempx=${temps.length}`);
    if (outs.some((o) => o.code !== 0)) fail.push(`childExit=${outs.map((o) => o.code).join(',')}`);
    // no silent overwrite: base "同名冲突.json" must hold exactly one of the two payloads
    const base = path.join(dir, '同名冲突.json');
    if (fs.existsSync(base)) {
      const b = loadWorkflowSync(base);
      if (!b.ok) fail.push('base unparseable');
    } else fail.push('base file missing');
    if (fail.length) allFailures.push({ round, fail });
  }
  record('T5', 'cross-process concurrency', allFailures.length ? 'FAIL' : 'PASS',
    allFailures.length
      ? `failed rounds=${allFailures.length}/20: ${JSON.stringify(allFailures.slice(0, 3))}`
      : `${rounds} rounds x 6 processes: counts/parse/unique ids/payloads/no-overwrite/temp-clean all OK; distinct ids=${uniqueIds.size}`,
    { rounds, failures: allFailures.slice(0, 5) });
}

// ---------------------------------------------------------------------- main

async function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), `dsh-rpa-poc02-${stamp}-`));
  console.log(`isolation root: ${baseDir}`);
  const info = t0Env(baseDir);
  t1Paths(baseDir, info.documents);
  t2Readonly(baseDir);
  t3Enospc(baseDir);
  t4Schema(baseDir);
  t6Names(baseDir);
  await t5Concurrency(baseDir);

  const fail = results.filter((r) => r.status === 'FAIL');
  const summary = {
    poc: 'POC-02', ranAt: new Date().toISOString(), baseDir,
    env: info, results,
    counts: {
      PASS: results.filter((r) => r.status === 'PASS').length,
      FAIL: fail.length,
      BLOCKED: results.filter((r) => r.status === 'BLOCKED').length,
      INFO: results.filter((r) => r.status === 'INFO').length,
    },
  };
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.writeFileSync(path.join(evidenceDir, 'summary.json'), JSON.stringify(summary, null, 2));
  const md = [
    '# POC-02 执行证据（自动生成）', '',
    `- run at: ${summary.ranAt}`,
    `- isolation root: \`${baseDir}\``,
    `- node ${info.node}; ${info.platform} ${info.release}; LongPaths=${info.longPaths}`, '',
    '| ID | 项 | 状态 | 说明 |', '|---|---|---|---|',
    ...results.map((r) => `| ${r.id} | ${r.title} | ${r.status} | ${String(r.detail).replace(/\|/g, '\\|')} |`),
    '', `PASS=${summary.counts.PASS} FAIL=${summary.counts.FAIL} BLOCKED=${summary.counts.BLOCKED}`,
  ].join('\n');
  fs.writeFileSync(path.join(evidenceDir, 'report.md'), md);
  console.log(md);
  process.exitCode = fail.length ? 1 : 0;
}

main().catch((err) => { console.error(err); process.exitCode = 2; });
