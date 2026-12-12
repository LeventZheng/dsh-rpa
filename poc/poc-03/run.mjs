// POC-03 A 阶段实验编排（Windows，零依赖）
// 仅自动化实验：UIA 能力矩阵、密码检测、越界读取哨兵、剪贴板守卫、纯逻辑语义、敏感数据审计。
// 不注入键鼠、不读取真实剪贴板文本、不改系统设置。
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runSelfTests } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const UIA = path.join(HERE, 'uia.exe');
const CLIP = path.join(HERE, 'clip.exe');
const TESTWIN2 = path.join(HERE, 'testwin2.exe');
const TESTWIN3 = path.join(HERE, 'testwin3.exe');
const GEO = path.join(HERE, '..', 'poc-14', 'geo.exe');
const RUN_ID = ts() + '-' + crypto.randomBytes(2).toString('hex');
const TMP = path.join(os.tmpdir(), 'dsh-rpa-poc03-' + RUN_ID);
const EVID = path.join(HERE, 'evidence', RUN_ID);
const PW = 'POC3-PW-' + RUN_ID;
const PAUSE_TXT = 'POC3-PAUSE-' + RUN_ID;
const SENTINEL = 'POC03-SENTINEL-' + RUN_ID;

function ts() { return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, ''); }

function sh(cmd, args, opts) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 30000, ...(opts || {}) });
  return { code: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
function ps(cmd) { return sh('powershell', ['-NoProfile', '-Command', cmd]); }
function json(s) { try { return JSON.parse(s); } catch { return null; } }
function uia(cmd, hwnd, extra) {
  const r = sh(UIA, [cmd, String(hwnd)].concat(extra || []));
  return json(r.out) || { error: 'parse', raw: r.out, code: r.code };
}
function clip(cmd, extra) {
  const r = sh(CLIP, [cmd].concat(extra || []));
  return json(r.out) || { error: 'parse', raw: r.out, code: r.code };
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function listWindows() {
  const j = json(sh(GEO, ['windows']).out);
  if (j && Array.isArray(j.windows)) return j.windows;
  return [];
}
async function waitWindow(titlePart, ms) {
  const end = Date.now() + (ms || 15000);
  while (Date.now() < end) {
    const w = listWindows().find((w) => (w.title || '').includes(titlePart) && w.hwnd && w.hwnd !== 0);
    if (w) return w;
    await sleep(400);
  }
  return null;
}

const started = [];
function track(name, pid, hwnd) { started.push({ name, pid, hwnd }); return { name, pid, hwnd }; }

// Chromium 的 web 内容不在顶层窗口的 UIA 子树里：需要找 Chrome_RenderWidgetHostHWND 子窗口再探测
function rendererOf(hwnd) {
  const r = uia('children', hwnd);
  const kids = r.windows || [];
  const pick = kids.find((k) => /RenderWidgetHost/i.test(k.cls || ''));
  return pick ? pick.hwnd : null;
}

function launchNotepad(file) { ps(`Start-Process notepad.exe -ArgumentList '"${file}"'`); }
function launchChrome(url, profile, app) {
  const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const args = [`--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-sync'];
  if (app) args.push('--app=' + url); else args.push('--new-window', url);
  const p = spawn(chrome, args, { detached: true, stdio: 'ignore' });
  p.unref();
  return { pid: p.pid };
}

async function main() {
  fs.mkdirSync(EVID, { recursive: true });
  fs.mkdirSync(TMP, { recursive: true });
  const out = {
    runId: RUN_ID, startedAt: new Date().toISOString(), env: {
      cwd: HERE, tmp: TMP, node: process.version, os: os.version(),
    },
    logic: null, sentinel: null, apps: [], passwords: [], clipboard: null, audit: null, cleanup: null,
  };

  // ---------- E5/E7 纯逻辑 ----------
  out.logic = runSelfTests();

  // ---------- 哨兵窗口 ----------
  const sentinelFile = path.join(TMP, 'sentinel.txt');
  fs.writeFileSync(sentinelFile, SENTINEL + '\r\nsecond-line\r\n', 'utf8');
  launchNotepad(sentinelFile);
  const sw = await waitWindow('sentinel.txt', 12000);
  out.sentinel = { hwnd: sw ? sw.hwnd : null, textHash: crypto.createHash('sha256').update(SENTINEL).digest('hex').slice(0, 8) };

  // ---------- 应用矩阵 ----------
  const normalFile = path.join(TMP, 'normal-target.txt');
  fs.writeFileSync(normalFile, 'uia-seed-line-1\r\nuia-seed-line-2\r\n', 'utf8');
  const vsFile = path.join(TMP, 'poc03-blank.txt');
  fs.writeFileSync(vsFile, 'vscode-seed-line\r\n', 'utf8');

  launchNotepad(normalFile);
  const nw = await waitWindow('normal-target.txt', 15000);
  if (nw) track('notepad', nw.pid, nw.hwnd);

  const chromeProfile = path.join(TMP, 'chrome-profile');
  launchChrome('file:///' + path.join(HERE, 'testpage.html').replace(/\\/g, '/'), chromeProfile, true);
  const cw = await waitWindow('POC-03 UIA Test Page', 25000);
  if (cw) track('chrome', cw.pid, cw.hwnd);

  ps(`Start-Process 'C:\\Users\\leo\\AppData\\Local\\Programs\\Microsoft VS Code\\bin\\code.cmd' -ArgumentList '-n','--disable-extensions','"${vsFile}"'`);
  const vw = await waitWindow('poc03-blank.txt', 45000);
  if (vw) track('vscode', vw.pid, vw.hwnd);

  const hw2 = path.join(TMP, 'hwnd2.txt');
  const p2 = spawn(TESTWIN2, [hw2], { detached: true, stdio: 'ignore' }); p2.unref();
  const hw3 = path.join(TMP, 'hwnd3.txt');
  const p3 = spawn(TESTWIN3, [hw3], { detached: true, stdio: 'ignore' }); p3.unref();
  await sleep(1800);
  const h2 = fs.existsSync(hw2) ? Number(fs.readFileSync(hw2, 'utf8').trim()) : 0;
  const h3 = fs.existsSync(hw3) ? Number(fs.readFileSync(hw3, 'utf8').trim()) : 0;
  if (h2) track('testwin2', p2.pid, h2);
  if (h3) track('testwin3', p3.pid, h3);

  ps(`Start-Process cmd.exe -ArgumentList '/k','title POC03-TERM && echo POC03 terminal sentinel line'`);
  const tw = await waitWindow('POC03-TERM', 15000);
  if (tw) track('terminal', tw.pid, tw.hwnd);

  const targets = [
    { name: 'notepad', hwnd: nw && nw.hwnd, real: true, note: 'Win32 Notepad with seeded text' },
    { name: 'chrome-app', hwnd: cw && cw.hwnd, real: true, note: 'Chrome app window on local test page (input/textarea/contenteditable)' },
    { name: 'vscode', hwnd: vw && vw.hwnd, real: true, note: 'VS Code with a blank test file' },
    { name: 'testwin2-selfdrawn', hwnd: h2, real: false, note: 'Self-drawn editor without standard Edit control' },
    { name: 'testwin3-winforms', hwnd: h3, real: false, note: 'WinForms TextBox incl. UseSystemPasswordChar' },
    { name: 'terminal-cmd', hwnd: tw && tw.hwnd, real: true, note: 'cmd/conhost terminal text' },
  ];

  for (const t of targets) {
    if (!t.hwnd) { out.apps.push({ name: t.name, status: 'NOT-STARTED', note: t.note }); continue; }
    const probe = uia('probe', t.hwnd);
    let items = probe.items || [];
    let renderer = null;
    if (t.name.indexOf('chrome') === 0) {
      renderer = rendererOf(t.hwnd);
      if (renderer) {
        const rp = uia('probe', renderer);
        items = items.concat((rp.items || []).map((i) => ({ ...i, renderer: true })));
      }
    }
    const text = uia('text', renderer || t.hwnd);
    const value = uia('value', renderer || t.hwnd);
    const textEl = items.filter((i) => i.textLen >= 0);
    const valEl = items.filter((i) => i.valMode > 0);
    const pwEl = items.filter((i) => i.pw);
    const sentinelHit = items.some((i) => i.textHash === out.sentinel.textHash || i.valHash === out.sentinel.textHash);
    out.apps.push({
      name: t.name, hwnd: t.hwnd, note: t.note, real: t.real,
      elements: items.length,
      rendererHwnd: renderer,
      truncated: probe.truncated === true,
      textPattern: textEl.length, valuePattern: valEl.length, passwordElements: pwEl.length,
      readableText: text.textAvailable === true,
      readableValue: value.valueAvailable === true,
      textLen: text.textAvailable ? text.el.textLen : -1,
      valLen: value.valueAvailable ? value.el.valLen : -1,
      sentinelLeak: sentinelHit,
      sample: items.slice(0, 4),
    });
  }
  out.sentinel.leak = out.apps.some((a) => a.sentinelLeak);

  // ---------- E6 密码检测 ----------
  if (h3) {
    const pr = uia('probe', h3);
    const pwItems = (pr.items || []).filter((i) => i.pw);
    out.passwords.push({
      app: 'winforms-usepschar', expected: true, detected: pwItems.length > 0,
      detail: pwItems.map((i) => ({ cls: i.cls, pw: i.pw, valMode: i.valMode })),
      note: 'TextBox with UseSystemPasswordChar=true',
    });
  }
  const pwProfile = path.join(TMP, 'chrome-pw-profile');
  launchChrome('file:///' + path.join(HERE, 'testpage-pw.html').replace(/\\/g, '/'), pwProfile, true);
  const pww = await waitWindow('POC-03 Password Page', 30000);
  if (pww) {
    track('chrome-pw', pww.pid, pww.hwnd);
    const pr = uia('probe', pww.hwnd);
    let pwItems = (pr.items || []).filter((i) => i.pw);
    const pwRenderer = rendererOf(pww.hwnd);
    if (pwRenderer) {
      const rp = uia('probe', pwRenderer);
      pwItems = pwItems.concat((rp.items || []).filter((i) => i.pw));
    }
    const pwCmd = pwItems.length ? null : uia('password', pww.hwnd);
    const detected = pwItems.length > 0 || (pwCmd && pwCmd.password === true);
    out.passwords.push({
      app: 'chrome-html-password', expected: true, detected,
      elements: (pr.items || []).length, truncated: pr.truncated === true,
      detail: pwItems.map((i) => ({ cls: i.cls, pw: i.pw, valMode: i.valMode, textLen: i.textLen })),
      fallback: pwCmd,
      note: 'autofocus type=password; no keys injected',
    });
  }
  if (h2) {
    const pr = uia('probe', h2);
    const items = pr.items || [];
    out.passwords.push({
      app: 'selfdrawn-masked', expected: false, detected: items.some((i) => i.pw),
      detail: items.map((i) => ({ ct: i.ct, cls: i.cls, pw: i.pw, textLen: i.textLen, valMode: i.valMode })),
      note: 'self-drawn masked field: IsPassword=false and no text capability',
    });
  }

  // ---------- E9 剪贴板守卫 ----------
  const snap0 = clip('snapshot');
  out.clipboard = { before: snap0, mode: null, steps: [] };
  if (snap0.hasText) {
    out.clipboard.mode = 'readonly-user-content-present';
    out.clipboard.steps.push({ step: 'policy-skip-destructive', reason: 'user clipboard has text; not reading or overwriting it' });
    out.clipboard.steps.push({ step: 'seq-stable-300ms', result: clip('poll', [String(snap0.seq), '300']) });
  } else {
    out.clipboard.mode = 'full-cycle-empty-clipboard';
    const backupFile = path.join(TMP, 'clip-backup.txt');
    fs.writeFileSync(backupFile, '', 'utf8');
    out.clipboard.steps.push({ step: 'write-empty-backup', result: clip('write', [backupFile]) });
    fs.writeFileSync(backupFile, 'POC03-CLIP-A-' + RUN_ID, 'utf8');
    out.clipboard.steps.push({ step: 'write-test-a', result: clip('write', [backupFile]) });
    const seqA = clip('seq');
    out.clipboard.steps.push({ step: 'seq-after-write', result: clip('poll', [String(seqA.seq), '400']) });
    out.clipboard.steps.push({ step: 'nontext-guard', result: clip('nontext') });
    const bFile = path.join(TMP, 'clip-b.txt');
    fs.writeFileSync(bFile, 'POC03-CLIP-EXTERNAL-B-' + RUN_ID, 'utf8');
    out.clipboard.steps.push({ step: 'external-write-b', result: clip('write', [bFile]) });
    const seqB = clip('seq');
    const stale = clip('restore', [backupFile, String(seqA.seq)]);
    const after = clip('snapshot');
    out.clipboard.steps.push({
      step: 'stale-restore-check',
      expected: 'external change detected, must not silently overwrite',
      seqAtB: seqB.seq, seqAfterStale: after.seq, result: stale,
    });
    ps('Set-Clipboard -Value $null');
    out.clipboard.steps.push({ step: 'cleanup-clear', result: clip('snapshot') });
  }

  // ---------- E10 审计 ----------
  out.audit = auditSecrets([EVID, TMP]);

  // ---------- 写证据 ----------
  fs.writeFileSync(path.join(EVID, 'results.json'), JSON.stringify(out, null, 2), 'utf8');
  fs.writeFileSync(path.join(EVID, 'summary.md'), summaryMd(out), 'utf8');

  // ---------- 清理 ----------
  const killed = [];
  for (const s of started) {
    if (s.pid) { ps(`taskkill /PID ${s.pid} /T /F`); killed.push(s.name); }
  }
  ps('taskkill /IM testwin2.exe /F; taskkill /IM testwin3.exe /F');
  out.cleanup = { killed, tmp: TMP };
  fs.writeFileSync(path.join(EVID, 'results.json'), JSON.stringify(out, null, 2), 'utf8');
  fs.writeFileSync(path.join(EVID, 'summary.md'), summaryMd(out), 'utf8');

  console.log(JSON.stringify({
    runId: RUN_ID, evidence: EVID,
    logic: out.logic.passed + '/' + out.logic.total,
    apps: out.apps.map((a) => a.name + ':' + (a.readableText ? 'T' : '-') + (a.readableValue ? 'V' : '-') + (a.sentinelLeak ? '!LEAK' : '')),
    passwords: out.passwords.map((p) => p.app + ':' + p.detected),
    clipboard: out.clipboard.mode,
    auditHits: out.audit.hits.length,
  }, null, 2));
}

/** 审计：只在证据与临时目录搜索完整密码/暂停串及其前缀；命中原文即 FAIL */
function auditSecrets(dirs) {
  const needles = [PW, PAUSE_TXT, 'POC3-PW-', 'POC3-PAUSE-', PW.slice(0, 12)];
  const hits = [];
  const scanned = [];
  const exts = new Set(['.txt', '.json', '.jsonl', '.md', '.log', '.mjs', '.cs', '.html', '.ps1']);
  const walk = (d, depth) => {
    if (depth > 5) return;
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (exts.has(path.extname(e.name).toLowerCase())) {
        let s = '';
        try { s = fs.readFileSync(p, 'utf8'); } catch { continue; }
        scanned.push(p);
        for (const n of needles) {
          if (s.includes(n)) hits.push({ file: p, needle: n.slice(0, 10) + (n.length > 10 ? '…' : '') });
        }
      }
    }
  };
  for (const d of dirs) walk(d, 0);
  return { scanned: scanned.length, needles: needles.length, hits };
}

function summaryMd(o) {
  const L = [];
  L.push('# POC-03 A-phase summary (' + o.runId + ')');
  L.push('');
  L.push('- at: ' + o.startedAt);
  L.push('- env: ' + o.env.os + ', Node ' + o.env.node);
  L.push('');
  L.push('## Logic (E5/E7)');
  L.push('passed ' + o.logic.passed + '/' + o.logic.total);
  for (const r of o.logic.results) L.push('- ' + (r.ok ? 'PASS' : 'FAIL') + ' ' + r.name + (r.detail ? ' — ' + r.detail : ''));
  L.push('');
  L.push('## App matrix (E2/E3)');
  L.push('| app | elements | TextPattern | ValuePattern | password | readableText | readableValue | sentinelLeak |');
  L.push('|---|---|---|---|---|---|---|---|');
  for (const a of o.apps) {
    L.push('| ' + a.name + ' | ' + (a.elements || 0) + ' | ' + (a.textPattern === undefined ? '-' : a.textPattern) + ' | ' + (a.valuePattern === undefined ? '-' : a.valuePattern) + ' | ' + (a.passwordElements === undefined ? '-' : a.passwordElements) + ' | ' + (a.readableText ? 'Y' : 'n') + ' | ' + (a.readableValue ? 'Y' : 'n') + ' | ' + (a.sentinelLeak ? 'LEAK' : 'no') + ' |');
  }
  L.push('');
  L.push('## Password detection (E6)');
  for (const p of o.passwords) L.push('- ' + p.app + ': detected=' + p.detected + ' (expected=' + p.expected + ') — ' + p.note);
  L.push('');
  L.push('## Clipboard (E9)');
  L.push('- mode: ' + o.clipboard.mode);
  for (const s of o.clipboard.steps) L.push('- ' + s.step + ': ' + JSON.stringify(s.result || s).slice(0, 200));
  L.push('');
  L.push('## Audit (E10)');
  L.push('- scanned ' + o.audit.scanned + ' files, hits ' + o.audit.hits.length);
  for (const h of o.audit.hits) L.push('- HIT ' + h.file + ' (' + h.needle + ')');
  return L.join('\n');
}

main().catch((e) => { console.error('FATAL', (e && e.stack) || e); process.exit(1); });
