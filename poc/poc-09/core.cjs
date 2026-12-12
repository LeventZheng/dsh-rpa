'use strict';
// POC-09 采集测量 harness（实验代码，非生产；PROTOTYPE：无抽象、无生产级错误处理）。
// 场景: type | keymix | click | wheel | drag | move:<Hz>:<sec> | long:<min> | startstop:<n> | clock | replay:<file>
// 用法: node run.mjs --scenario type --hwnd 12345 --uiohook <dir/to/uiohook-napi>
// 证据: poc/poc-09/evidence/<scenario>-<runtime>.json；原始事件流在 %TEMP%/dsh-rpa-poc09-*/

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { createRequire } = require('node:module');

const ROOT = __dirname;
const INJECTOR = path.join(ROOT, 'inject.exe');
const FGWATCH = path.join(ROOT, 'fgwatch.exe');
const RUN_ID = new Date().toISOString().replace(/[:.]/g, '-');
const TMP = path.join(os.tmpdir(), 'dsh-rpa-poc09-' + RUN_ID);
const EVID = path.join(ROOT, 'evidence');
const TYPE = { 4: 'KEY_DOWN', 5: 'KEY_UP', 6: 'MOUSE_CLICK', 7: 'MOUSE_DOWN', 8: 'MOUSE_UP', 9: 'MOUSE_MOVE', 11: 'MOUSE_WHEEL' };
const KEYS = {
  ' ': [0x20, 0x39], a: [0x41, 0x1e], b: [0x42, 0x30], c: [0x43, 0x2e], d: [0x44, 0x20], e: [0x45, 0x12],
  f: [0x46, 0x21], g: [0x47, 0x22], h: [0x48, 0x23], i: [0x49, 0x17], j: [0x4a, 0x24], k: [0x4b, 0x25],
  l: [0x4c, 0x26], m: [0x4d, 0x32], n: [0x4e, 0x31], o: [0x4f, 0x18], p: [0x50, 0x19], q: [0x51, 0x10],
  r: [0x52, 0x13], s: [0x53, 0x1f], t: [0x54, 0x14], u: [0x55, 0x16], v: [0x56, 0x2f], w: [0x57, 0x11],
  x: [0x58, 0x2d], y: [0x59, 0x15], z: [0x5a, 0x2c],
  '0': [0x30, 0x0b], '1': [0x31, 0x02], '2': [0x32, 0x03], '3': [0x33, 0x04], '4': [0x34, 0x05],
  '5': [0x35, 0x06], '6': [0x36, 0x07], '7': [0x37, 0x08], '8': [0x38, 0x09], '9': [0x39, 0x0a],
  '.': [0xbe, 0x34], ',': [0xbc, 0x33], '-': [0xbd, 0x0c], '\n': [0x0d, 0x1c],
};
const SHIFT_VK = 0x10, SHIFT_SCAN = 0x2a;

const hr = () => Number(process.hrtime.bigint()) / 1e6;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r2 = (n) => Math.round(n * 100) / 100;
function pct(arr, p) { if (!arr.length) return 0; const a = arr.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))]; }
function mean(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }
function maxOf(arr) { return arr.reduce((a, b) => (b > a ? b : a), -Infinity); }

// ---------- 计划生成 ----------
function planType(text, gapMs) {
  const lines = [];
  for (const ch of text) { const k = KEYS[ch]; if (!k) continue; lines.push(`0 KEY ${k[0]} ${k[1]} 0`, `${gapMs} KEY ${k[0]} ${k[1]} 1`); }
  return lines;
}
function planMoves(hz, sec, cx, cy) {
  const lines = []; const total = Math.floor(hz * sec); const step = 1000 / hz;
  for (let i = 0; i < total; i++) {
    const x = cx + Math.round(120 * Math.sin(i / 25)); const y = cy + Math.round(60 * Math.cos(i / 17));
    lines.push(`${i === 0 ? 0 : step.toFixed(3)} MOVEPX ${x} ${y}`);
  }
  return lines;
}
function buildClick(n) { const l = []; for (let i = 0; i < n; i++) l.push(`${i ? 200 : 0} MOVEPX 700 400`, '20 CLICK 0', '60 CLICK 1'); return l; }
function buildWheel(n) { const l = []; for (let i = 0; i < n; i++) l.push(`${i ? 150 : 0} WHEEL ${i % 2 ? 120 : -120}`); return l; }
function buildDrag() {
  const l = ['0 MOVEPX 600 400', '100 CLICK 0'];
  for (let i = 1; i <= 30; i++) l.push('16 MOVEPX ' + (600 + i * 6) + ' ' + (400 + i * 3));
  l.push('50 CLICK 1'); return l;
}
function buildShiftPlan() {
  const l = []; const k = KEYS.a;
  l.push(`0 KEY ${SHIFT_VK} ${SHIFT_SCAN} 0`, `5 KEY ${k[0]} ${k[1]} 0`, `0 KEY ${k[0]} ${k[1]} 1`, `5 KEY ${SHIFT_VK} ${SHIFT_SCAN} 1`);
  l.push('20 KEY 13 28 0', '0 KEY 13 28 1');
  return l;
}
function buildLongPlan(min) {
  // 每轮约 21s：打字约 1s + 50Hz 移动 20s + 少量点击/滚轮
  const l = []; const rounds = Math.max(1, Math.ceil((min * 60000) / 21000));
  for (let r = 0; r < rounds; r++) {
    l.push(...planType('the quick brown fox 123', 40));
    l.push(...planMoves(50, 20, 700, 400));
    l.push(...buildClick(2)); l.push(...buildWheel(4));
    l.push('1000 MOVEPX 700 400');
  }
  return l;
}

function buildKbdRate(hz, n) {
  // n 次按键（每次 down+up），按键频率 hz → 相邻事件间隔 500/hz ms
  const chars = []; for (let i = 0; i < n; i++) chars.push(String.fromCharCode(97 + (i % 26)));
  return planType(chars.join(''), 500 / hz);
}

// ---------- 采集 ----------
class Capture {
  constructor(uiohookPath, opts = {}) {
    this.mod = require(require.resolve('uiohook-napi', { paths: [uiohookPath] }));
    this.uIOhook = this.mod.uIOhook;
    this.opts = opts; this.events = []; this.counts = {}; this.seq = 0;
    this.storePath = opts.storePath || null;
    this.stream = this.storePath ? fs.createWriteStream(this.storePath, { flags: 'w' }) : null;
    this.started = false; this.stopped = false; this.lateAfterStop = 0; this.handlerMs = [];
    this.t0 = hr(); this.perSec = {}; this.skew = [];
    this.onInput = (e) => {
      const t = hr();
      if (this.stopped) { this.lateAfterStop++; return; }
      const rel = t - this.t0; const name = TYPE[e.type] || ('T' + e.type);
      this.counts[name] = (this.counts[name] || 0) + 1;
      const ev = { seq: ++this.seq, rel: r2(rel), type: name, wall: Date.now(), et: e.time };
      if (e.type === 4 || e.type === 5) { ev.k = e.keycode; ev.shift = !!e.shiftKey; ev.ctrl = !!e.ctrlKey; ev.alt = !!e.altKey; ev.meta = !!e.metaKey; }
      else { ev.x = e.x; ev.y = e.y; ev.btn = e.button; ev.clicks = e.clicks; if (e.type === 11) { ev.amt = e.amount; ev.dir = e.direction; } }
      this.events.push(ev);
      if (typeof e.time === 'number' && e.time > 1e12) this.skew.push(Date.now() - e.time);
      const sec = Math.floor(rel / 1000); this.perSec[sec] = (this.perSec[sec] || 0) + 1;
      if (this.stream) this.stream.write(JSON.stringify(ev) + '\n');
    };
  }
  ready() { this.uIOhook.on('input', this.onInput); this.uIOhook.start(); this.started = true; return this; }
  stop() { if (!this.started || this.stopped) return; this.uIOhook.stop(); this.uIOhook.removeListener('input', this.onInput); this.stopped = true; }
  flush() { return new Promise((res) => { if (!this.stream) return res(); this.stream.end(() => res()); }); }
  bytes() { try { return this.storePath ? fs.statSync(this.storePath).size : 0; } catch { return 0; } }
}

// ---------- 注入 ----------
function parseResult(out) {
  const m = /RESULT requested=(\d+) accepted=(\d+) per=([^ ]*) aborted=(\d+) reason=(\S*) elapsedMs=([\d.]+) hz=([\d.]+)(?: preheld=(\S*) postheld=(\S*))?/.exec(out || '');
  if (!m) return { requested: 0, accepted: 0, per: {}, aborted: -1, reason: 'no-result', elapsedMs: 0, hz: 0, raw: String(out || '').slice(0, 300) };
  const per = {};
  for (const kv of m[3].split(',').filter(Boolean)) { const [k, v] = kv.split(':'); per[k] = +v; }
  return { requested: +m[1], accepted: +m[2], per, aborted: +m[4], reason: m[5], elapsedMs: +m[6], hz: +m[7], preheld: m[8] || '', postheld: m[9] || '' };
}
function runInject(planLines, hwnd, timeoutMs) {
  fs.mkdirSync(TMP, { recursive: true });
  const planFile = path.join(TMP, 'plan-' + Math.random().toString(36).slice(2) + '.txt');
  fs.writeFileSync(planFile, planLines.join('\n'), 'utf8');
  return new Promise((resolve) => {
    const p = spawn(INJECTOR, [planFile, String(hwnd)], { windowsHide: true, env: { ...process.env, POC09_APIMS: '1' } });
    let out = ''; let err = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (d) => (out += d.toString()));
    p.stderr.on('data', (d) => (err += d.toString()));
    p.on('exit', (code) => {
      clearTimeout(timer);
      const r = parseResult(out || err);
      const api = [...err.matchAll(/^API (\d+) ([\d.]+)$/gm)].map((m) => +m[2]);
      r.api = api.length ? { n: api.length, meanUs: r2(mean(api) * 1000), p50Us: r2(pct(api, 50) * 1000), p95Us: r2(pct(api, 95) * 1000), maxUs: r2(Math.max(...api) * 1000) } : null;
      resolve({ ...r, exitCode: code, planFile, planLines: planLines.length });
    });
  });
}
function getWindowsIdleMs() {
  const ps = `Add-Type -TypeDefinition '[System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)] public struct LII { public uint cbSize; public uint dwTime; }' -Name X;`;
  const script = `
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class IdleMsC {
  [StructLayout(LayoutKind.Sequential)] public struct LII { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LII p);
  [DllImport("kernel32.dll")] public static extern uint GetTickCount();
  public static uint Get() { var l = new LII(); l.cbSize = 8; GetLastInputInfo(ref l); return GetTickCount() - l.dwTime; }
}
'@
[IdleMsC]::Get()`;
  return new Promise((res) => {
    const r = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true });
    let o = ''; r.stdout.on('data', (d) => (o += d)); r.on('exit', () => res(parseInt(o.trim(), 10) || 0));
  });
}
async function waitIdle(minIdleMs, maxWaitMs) {
  const t0 = hr();
  while (hr() - t0 < maxWaitMs) {
    const idle = await getWindowsIdleMs();
    if (idle >= minIdleMs) return { ok: true, idleMs: idle, waitedMs: r2(hr() - t0) };
    await sleep(1000);
  }
  return { ok: false, waitedMs: r2(hr() - t0) };
}
function focusTarget(hwnd) {
  return new Promise((res) => {
    const r = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'focus.ps1'), '-Hwnd', String(hwnd)], { windowsHide: true });
    let o = ''; r.stdout.on('data', (d) => (o += d)); r.on('exit', () => res(o.trim()));
  });
}
function checkForeground(hwnd) {
  const ps = `Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();'; [W.U]::GetForegroundWindow().ToInt64()`;
  return new Promise((res) => {
    const r = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });
    let o = ''; r.stdout.on('data', (d) => (o += d)); r.on('exit', () => res(parseInt(o.trim(), 10) === Number(hwnd)));
  });
}

// ---------- 统计 ----------
function memSample() { const m = process.memoryUsage(); const c = process.cpuUsage(); return { t: hr(), rss: m.rss, heap: m.heapUsed, ext: m.external, cpuUser: c.user, cpuSys: c.system }; }
function cpuPercents(samples) {
  const out = [];
  for (let i = 1; i < samples.length; i++) {
    const dt = samples[i].t - samples[i - 1].t;
    const du = (samples[i].cpuUser - samples[i - 1].cpuUser) + (samples[i].cpuSys - samples[i - 1].cpuSys);
    if (dt > 0) out.push(r2((du / 1000) / dt * 100));
  }
  return out;
}
function orderReport(events) {
  let nonMonotonic = 0;
  for (let i = 1; i < events.length; i++) if (events[i].rel < events[i - 1].rel) nonMonotonic++;
  const sorted = events.slice().sort((a, b) => (a.rel - b.rel) || (a.seq - b.seq));
  let orderChanged = 0; for (let i = 0; i < events.length; i++) if (sorted[i].seq !== events[i].seq) orderChanged++;
  const seen = new Set(); let dups = 0, dupStable = 0, last = null;
  for (const e of events) { if (seen.has(e.rel)) { dups++; if (last !== null && e.seq > last) dupStable++; } else seen.add(e.rel); last = e.seq; }
  return { nonMonotonic, orderChanged, duplicateTimestamps: dups, duplicateSeqStable: dupStable };
}
function pairReport(events) {
  const open = new Map(); const p = { keyPairs: 0, keyUnmatchedDown: 0, keyUnmatchedUp: 0, mousePairs: 0, mouseUnmatchedDown: 0, mouseUnmatchedUp: 0 };
  for (const e of events) {
    // 配对键必须只用 k：DOWN 与 UP 之间修饰键状态可能已变化（如 Shift+A 先松 Shift），
    // 用 shift 参与配对键会把同一物理按键算成两个未配对（POC-09 Phase B 首版即因此报 8/8）。
    if (e.type === 'KEY_DOWN') open.set('k' + e.k, (open.get('k' + e.k) || 0) + 1);
    else if (e.type === 'KEY_UP') { const key = 'k' + e.k; if (open.get(key) > 0) { open.set(key, open.get(key) - 1); p.keyPairs++; } else p.keyUnmatchedUp++; }
    else if (e.type === 'MOUSE_DOWN') open.set('m', (open.get('m') || 0) + 1);
    else if (e.type === 'MOUSE_UP') { if (open.get('m') > 0) { open.set('m', open.get('m') - 1); p.mousePairs++; } else p.mouseUnmatchedUp++; }
  }
  for (const [k, v] of open) { if (k === 'm') p.mouseUnmatchedDown += v; else p.keyUnmatchedDown += v; }
  return p;
}
function integrityTable(injPer, counts) {
  const mapInj = { KEY_DOWN: 'KEYDOWN', KEY_UP: 'KEYUP', MOUSE_DOWN: 'MOUSEDOWN', MOUSE_UP: 'MOUSEUP', MOUSE_MOVE: 'MOVE', MOUSE_WHEEL: 'WHEEL', MOUSE_CLICK: 'CLICK' };
  const rows = [];
  for (const [captName, injName] of Object.entries(mapInj)) {
    const requested = injPer[injName] || 0; const captured = counts[captName] || 0;
    if (requested === 0 && captured === 0) continue;
    const diff = requested - captured;
    rows.push({ type: captName, requested, captured, diff, category: diff === 0 ? 'ok' : diff > 0 ? (captName === 'MOUSE_MOVE' ? 'possible-os-merge-or-loss' : 'unknown-diff') : 'extra-captured' });
  }
  return rows;
}
function finalize(cap, inj, mem, extra = {}) {
  const events = cap.events;
  const cpu = cpuPercents(mem);
  const perSec = Object.values(cap.perSec);
  const rss = mem.map((m) => m.rss); const heap = mem.map((m) => m.heap); const ext = mem.map((m) => m.ext);
  const evStore = {
    captured: events.length, stored: cap.storePath ? events.length : 0, bytes: cap.bytes(),
    perType: cap.counts, perSecondMean: r2(mean(perSec)), perSecondPeak: perSec.length ? maxOf(perSec) : 0,
    integrity: integrityTable(inj.per || {}, cap.counts),
    pairing: pairReport(events), order: orderReport(events),
    skewMs: cap.skew.length ? { p50: r2(pct(cap.skew, 50)), p95: r2(pct(cap.skew, 95)), max: r2(maxOf(cap.skew)) } : null,
    bytesPerEvent: events.length ? r2(cap.bytes() / events.length) : 0,
  };
  const memReport = mem.length ? {
    samples: mem.length,
    cpuPercent: { mean: r2(mean(cpu)), p95: r2(pct(cpu, 95)), peak: cpu.length ? maxOf(cpu) : 0 },
    rss: { start: rss[0], end: rss[rss.length - 1], peak: maxOf(rss), delta: rss[rss.length - 1] - rss[0] },
    heap: { start: heap[0], end: heap[heap.length - 1], peak: maxOf(heap) },
    ext: { start: ext[0], end: ext[ext.length - 1], peak: maxOf(ext), delta: ext[ext.length - 1] - ext[0] },
    postStop: mem[mem.length - 1] ? { rss: mem[mem.length - 1].rss } : null,
  } : null;
  return { ...extra, inj, events: evStore, mem: memReport, lateAfterStop: cap.lateAfterStop, captureSeconds: r2((hr() - cap.t0) / 1000) };
}

// ---------- 场景 ----------
async function scenMeasure(ctx, plan, opts = {}) {
  const idle = await waitIdle(5000, opts.idleMaxWaitMs || 180000);
  if (!idle.ok) return { abortedBeforeStart: true, reason: 'user-active-idle-gate', waitedMs: idle.waitedMs };
  const focusOut = await focusTarget(ctx.hwnd);
  const fgOk = await checkForeground(ctx.hwnd); // 预检仅为记录；最终由 injector 的 FocusEnsure 把关（失败则不发送任何事件）
  if (!fgOk) return { abortedBeforeStart: true, reason: 'foreground-mismatch', focusOut: focusOut };
  // 采集在目标窗口就绪之后才启动：缩小桌面串扰窗口
  const cap = new Capture(ctx.uiohook, { storePath: opts.store === false ? null : path.join(TMP, `events-${ctx.name}.jsonl`) }).ready();
  await sleep(300);
  const mem = [memSample()];
  const timer = setInterval(() => mem.push(memSample()), 1000);
  const t0 = hr();
  const inj = await runInject(plan, ctx.hwnd, opts.timeoutMs || 120000);
  const injectMs = hr() - t0;
  await sleep(opts.tailMs || 500);
  cap.stop(); clearInterval(timer); mem.push(memSample());
  if (global.gc) { global.gc(); await sleep(200); mem.push(memSample()); }
  await cap.flush();
  return finalize(cap, inj, mem, { injectMs: r2(injectMs), foregroundOkBeforeStart: fgOk, focusOut: focusOut, idleMs: idle.idleMs, storeBytes: cap.bytes() });
}

async function scenStartStop(ctx, n) {
  const plan = planType('ab', 5);
  const rounds = []; const lat = []; let lateTotal = 0; let memBefore = process.memoryUsage().rss;
  for (let i = 0; i < n; i++) {
    const cap = new Capture(ctx.uiohook, {}).ready();
    const s0 = hr(); await sleep(150);
    const inj = await runInject(plan, ctx.hwnd, 8000);
    await sleep(150);
    const s1 = hr(); cap.stop(); lat.push(r2(s1 - s0));
    await sleep(250);
    lateTotal += cap.lateAfterStop;
    rounds.push({ i, requested: inj.requested, accepted: inj.accepted, captured: cap.events.length, counts: cap.counts, exitCode: inj.exitCode, abortedReason: inj.reason, lateAfterStop: cap.lateAfterStop });
  }
  if (global.gc) global.gc();
  const memAfter = process.memoryUsage().rss;
  return { rounds, lateTotal, roundsOk: rounds.filter((r) => r.captured > 0 && r.lateAfterStop === 0).length, restartMs: { p50: pct(lat, 50), p95: pct(lat, 95), max: Math.max(...lat) }, rssDelta: memAfter - memBefore };
}

async function scenClock(ctx) {
  const cap = new Capture(ctx.uiohook, { storePath: path.join(TMP, 'events-clock.jsonl') }).ready();
  await sleep(300);
  const realNow = Date.now;
  const plan = planType('abc', 20);
  Date.now = () => realNow() + 120000;
  const fwd = await runInject(plan, ctx.hwnd, 15000);
  Date.now = () => realNow() - 180000;
  const bwd = await runInject(plan, ctx.hwnd, 15000);
  Date.now = realNow;
  await sleep(300); cap.stop(); await cap.flush();
  return finalize(cap, fwd, [], { simWallClock: [{ dir: 'forward', ms: 120000 }, { dir: 'backward', ms: -180000 }], injForward: { requested: fwd.requested, accepted: fwd.accepted }, injBackward: { requested: bwd.requested, accepted: bwd.accepted }, relativeTsUsesMonotonic: true });
}

async function scenReplay(ctx, file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(0, 400);
  const ev = lines.map((l) => JSON.parse(l)).filter((e) => e.type === 'KEY_DOWN' || e.type === 'KEY_UP' || e.type === 'MOUSE_MOVE');
  let prev = 0;
  const plan = ev.map((e) => {
    const d = Math.max(0, e.rel - prev); prev = e.rel;
    if (e.type === 'KEY_DOWN') return `${d.toFixed(2)} KEY ${e.k} 0 0`;
    if (e.type === 'KEY_UP') return `${d.toFixed(2)} KEY ${e.k} 0 1`;
    return `${d.toFixed(2)} MOVEPX ${e.x} ${e.y}`;
  });
  const cap = new Capture(ctx.uiohook, { storePath: path.join(TMP, 'events-replay.jsonl') }).ready();
  await sleep(300);
  const mem = [memSample()];
  const inj = await runInject(plan, ctx.hwnd, 90000);
  await sleep(400); cap.stop(); await cap.flush();
  return finalize(cap, inj, mem, { sourceEvents: ev.length, replayedPlanned: plan.length, replayedSeconds: prev / 1000 });
}

async function scenSynthetic(ctx, hz, sec) {
  // 合成事件直接调用采集处理器：不经过 OS Hook，结果单独标记 synthetic，不代表真实采集性能
  const need = Math.round(hz * sec);
  const cap = new Capture(ctx.uiohook, { storePath: path.join(TMP, `events-${ctx.name}.jsonl`) });
  const mem = [memSample()]; const timer = setInterval(() => mem.push(memSample()), 500);
  const callUs = []; let fed = 0; let backlogPeak = 0; const startRel = hr(); const startT = startRel;
  const perTick = Math.max(1, Math.min(1000, Math.round(hz / 250)));
  const tickMs = (perTick / hz) * 1000;
  let next = hr();
  await new Promise((resolve) => {
    const step = () => {
      const now = hr();
      if (now < next) return setImmediate(step);
      for (let i = 0; i < perTick && fed < need; i++) {
        const t0 = hr();
        cap.onInput({ type: 9, x: 700 + (fed % 40), y: 400 + (fed % 20), time: Date.now() });
        callUs.push((hr() - t0) * 1000);
        fed++;
      }
      if (cap.stream) backlogPeak = Math.max(backlogPeak, cap.stream.writableLength || 0);
      if (fed >= need) { next = Infinity; return resolve(); }
      next = hr() + tickMs;
      setImmediate(step);
    };
    step();
  });
  clearInterval(timer);
  const elapsedMs = hr() - startT;
  cap.stopped = true; mem.push(memSample());
  if (global.gc) { global.gc(); await sleep(150); mem.push(memSample()); }
  await cap.flush();
  const bytes = cap.bytes();
  const storedLines = cap.storePath && fs.existsSync(cap.storePath) ? fs.readFileSync(cap.storePath, 'utf8').split('\n').filter(Boolean).length : 0;
  const injFake = { requested: need, accepted: need, per: { MOVE: need }, aborted: 0, reason: 'none', elapsedMs: r2(elapsedMs), hz: r2(fed / (elapsedMs / 1000)) };
  return finalize(cap, injFake, mem, {
    synthetic: true, syntheticNote: '合成事件直接调用采集处理器，不经过 OS Hook；不得与真实 Hook 采集性能等同',
    feedHz: hz, feedSeconds: sec, fed, requestedFeed: need,
    achievedHz: r2(fed / (elapsedMs / 1000)), elapsedMs: r2(elapsedMs),
    storedLines, bytes, bytesPerFedEvent: r2(bytes / Math.max(1, fed)),
    handlerUs: { n: callUs.length, mean: r2(mean(callUs)), p50: r2(pct(callUs, 50)), p95: r2(pct(callUs, 95)), p99: r2(pct(callUs, 99)), max: r2(maxOf(callUs)) },
    writeBacklogPeakBytes: backlogPeak, hookStarted: false,
  });
}

async function scenNoop(ctx, sec) {
  // 零注入对照：量化实验窗口内混入的外部真实输入
  const idle = await waitIdle(5000, 60000);
  const cap = new Capture(ctx.uiohook, { storePath: path.join(TMP, `events-${ctx.name}.jsonl`) }).ready();
  await sleep(300);
  const mem = [memSample()]; const timer = setInterval(() => mem.push(memSample()), 1000);
  await sleep(sec * 1000);
  cap.stop(); clearInterval(timer); mem.push(memSample());
  if (global.gc) { global.gc(); await sleep(150); mem.push(memSample()); }
  await cap.flush();
  return finalize(cap, { requested: 0, accepted: 0, per: {}, aborted: 0, reason: 'no-inject', elapsedMs: sec * 1000, hz: 0 }, mem, { noop: true, seconds: sec, idleMsBeforeStart: idle.idleMs, externalEvents: cap.events.length });
}

async function scenPhaseB(ctx, sec) {
  // Phase B：纯采集、零注入；硬超时自停 + 前台窗口监视早停，不依赖 Ctrl+C/Esc
  // ctx.allow: 允许的前台 hwnd 列表（逗号分隔）；ctx.allow === '*' 表示宽容模式：
  //   只把窗口切换记进 fgLog，不中止采集。原因：操作者读实验指令必须切到 DSH 窗口，
  //   严格模式会在读指令瞬间停采，导致物理输入实验无法完成（POC-09 三次早停均因此）。
  const lenient = ctx.allow === '*';
  const started = new Date().toISOString();
  const fgFile = path.join(TMP, 'fgwatch-' + RUN_ID + '.txt');
  const cap = new Capture(ctx.uiohook, { storePath: path.join(TMP, `events-${ctx.name}.jsonl`) }).ready();
  await sleep(300);
  const watch = spawn(FGWATCH, [String(ctx.hwnd), fgFile, stringToAllow(ctx.allow)], { windowsHide: true });
  const mem = [memSample()]; const timer = setInterval(() => mem.push(memSample()), 1000);
  let stoppedBy = 'hard-timeout';
  for (let i = 0; i < sec; i++) {
    await sleep(1000);
    if (!lenient && fs.existsSync(fgFile) && fs.readFileSync(fgFile, 'utf8').trim()) { stoppedBy = 'foreground-changed'; break; }
  }
  try { watch.kill(); } catch { }
  clearInterval(timer); cap.stop(); mem.push(memSample());
  if (global.gc) { global.gc(); await sleep(200); mem.push(memSample()); }
  await cap.flush();
  const fgText = fs.existsSync(fgFile) ? fs.readFileSync(fgFile, 'utf8').trim() : '';
  return finalize(cap, { requested: 0, accepted: 0, per: {}, aborted: 0, reason: 'phase-b-capture-only', elapsedMs: sec * 1000, hz: 0 }, mem, {
    phaseB: true, injection: 'none', fgMode: lenient ? 'lenient' : 'strict', startedAtIso: started, plannedSeconds: sec, hardStopSeconds: sec, stoppedBy, fgWatchFile: fgFile, fgChange: stoppedBy === 'foreground-changed' ? fgText : null, fgLog: fgText || null, elapsedSeconds: r2((hr() - cap.t0) / 1000),
  });
}

async function scenPaircheck(ctx, hz, n) {
  return scenMeasure(ctx, buildKbdRate(hz, n), { timeoutMs: 120000, tailMs: 1200 });
}

// ---------- 入口 ----------
function stringToAllow(v) {
  if (String(v || '').trim() === '*') return '*';
  return String(v || '').split(',').map((s) => s.trim()).filter(Boolean).join(',');
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : '1'; out[k] = v; }
    else out._.push(a);
  }
  return out;
}

async function main(rawArgv) {
  const args = parseArgs(rawArgv);
  const scenario = args._[0] || args.scenario || 'type';
  const runtime = process.versions.electron ? 'electron-' + process.versions.electron : 'node-' + process.versions.node;
  fs.mkdirSync(EVID, { recursive: true }); fs.mkdirSync(TMP, { recursive: true });
  const ctx = { name: scenario.replace(/[:\\/]/g, '-'), uiohook: args.uiohook || path.join(ROOT, '..', 'poc-16', 'node_modules', 'uiohook-napi'), hwnd: Number(args.hwnd || 0), allow: stringToAllow(args.allow), text: args.text || 'the quick brown fox 123' };
  const base = { scenario, runtime, nodeModulesAbi: process.versions.modules, runId: RUN_ID, tmp: TMP, uiohookPath: ctx.uiohook, hwnd: ctx.hwnd, allowHwnds: ctx.allow || null };
  let result = base;
  try {
    if (!ctx.hwnd && !scenario.startsWith('synthetic:') && !scenario.startsWith('noop:') && !scenario.startsWith('phaseb:')) throw new Error('missing --hwnd');
    if (scenario === 'type') result = { ...base, ...(await scenMeasure(ctx, planType(ctx.text, 30))) };
    else if (scenario === 'keymix') result = { ...base, ...(await scenMeasure(ctx, [...planType('abcdefghij', 25), ...buildShiftPlan()])) };
    else if (scenario === 'click') result = { ...base, ...(await scenMeasure(ctx, buildClick(5))) };
    else if (scenario === 'wheel') result = { ...base, ...(await scenMeasure(ctx, buildWheel(10))) };
    else if (scenario === 'drag') result = { ...base, ...(await scenMeasure(ctx, buildDrag())) };
    else if (scenario.startsWith('move:')) {
      const [, hz, sec] = scenario.split(':'); const plan = planMoves(+hz, +sec, 700, 400);
      result = { ...base, hz: +hz, sec: +sec, ...(await scenMeasure(ctx, plan, { timeoutMs: +sec * 1000 + 30000, tailMs: 1000 })) };
    } else if (scenario.startsWith('long:')) {
      const min = +scenario.split(':')[1];
      result = { ...base, minutes: min, ...(await scenMeasure(ctx, buildLongPlan(min), { timeoutMs: min * 60000 + 60000, tailMs: 1500 })) };
    } else if (scenario.startsWith('startstop:')) result = { ...base, n: +scenario.split(':')[1], ...(await scenStartStop(ctx, +scenario.split(':')[1])) };
else if (scenario === 'burst') {
      const n = Number(args.n || 500); const plan = [];
      for (let i = 0; i < n; i++) plan.push('0 MOVEPX ' + (700 + (i % 50)) + ' 400');
      result = { ...base, n, ...(await scenMeasure(ctx, plan, { timeoutMs: 60000, tailMs: 800 })) };
    } else if (scenario.startsWith('phaseb:')) {
      result = { ...base, ...(await scenPhaseB(ctx, +scenario.split(':')[1])) };
    } else if (scenario.startsWith('noop:')) {
      result = { ...base, ...(await scenNoop(ctx, +scenario.split(':')[1])) };
    } else if (scenario.startsWith('kbdrate:')) {
      const [, hz, n] = scenario.split(':');
      result = { ...base, hz: +hz, n: +n, ...(await scenPaircheck(ctx, +hz, +n)) };
    } else if (scenario.startsWith('synthetic:')) {
      const [, hz, sec] = scenario.split(':');
      result = { ...base, ...(await scenSynthetic(ctx, +hz, +sec)) };
    } else if (scenario === 'clock') result = { ...base, ...(await scenClock(ctx)) };
    else if (scenario.startsWith('replay:')) result = { ...base, ...(await scenReplay(ctx, scenario.slice(7))) };
    else throw new Error('unknown scenario ' + scenario);
  } catch (err) { result.error = String((err && err.stack) || err); }
  result.finishedAt = new Date().toISOString();
  const stamp = RUN_ID.slice(11, 19);
  const file = path.join(EVID, `${ctx.name}-${runtime}-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ scenario, runtime, file, ok: !result.error, captured: result.events && result.events.captured, requested: result.inj && result.inj.requested, accepted: result.inj && result.inj.accepted }));
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { main, waitIdle, getWindowsIdleMs, Capture, planType, planMoves, buildClick, buildWheel, buildDrag, buildLongPlan, buildShiftPlan, hr, pct, r2, orderReport, pairReport, integrityTable, cpuPercents, memSample, checkForeground, sleep, TMP, EVID, TYPE };





