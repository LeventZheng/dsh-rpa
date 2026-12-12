// EXPERIMENT - POC-13 throwaway: long-press / auto-repeat vs unmatched captured from PHYSICAL input.
// Opens a dedicated Notepad test window, focuses it (PM-aware), records key events, analyzes runs.
// Serial-by-design: only this process runs a global hook during the run.
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = process.argv[2] ?? join(HERE, "evidence", "longpress.json");
const SECONDS = Number(process.argv[3] ?? 150);
const GEO = join(HERE, "..", "poc-14", "geo.exe");
if (!existsSync(dirname(OUT))) mkdirSync(dirname(OUT), { recursive: true });

const mod = await import("file:///D:/MyProjectAI/dsh-rpa/poc/poc-16/node_modules/uiohook-napi/dist/index.js");
const uiohook = mod.uIOhook ?? mod.uiohook;
const TYPE = { 4: "KEY_DOWN", 5: "KEY_UP" };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function run(cmd, args, timeoutMs = 30000) {
  return new Promise((resolve) => {
    const c = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    const t = setTimeout(() => c.kill(), timeoutMs);
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (err += d));
    c.on("exit", (s) => { clearTimeout(t); resolve({ status: s, out: out.trim(), err: err.trim() }); });
  });
}

// 1) dedicated test window (owned by this harness; never the user's apps)
const hwndFile = join(os.tmpdir(), `dsh-poc13-hwnd-${Date.now()}.txt`);
const win = spawn(join(HERE, "testwin.exe"), [hwndFile], { stdio: "ignore" });
win.unref();
let hwnd = null;
for (let i = 0; i < 30 && !hwnd; i++) {
  await sleep(300);
  if (existsSync(hwndFile)) {
    const v = safeRead(hwndFile).trim();
    if (/^\d+$/.test(v)) hwnd = Number(v);
  }
}
function safeRead(f) { try { return readFileSync(f, "utf8"); } catch { return ""; } }
let focus = { out: "null" };
if (hwnd) {
  for (let i = 0; i < 3; i++) {
    focus = await run(GEO, ["focus", String(hwnd)]);
    try {
      const f = JSON.parse(focus.out);
      if (f.ok === "true" || f.ok === true) break;
    } catch {}
    await sleep(400);
  }
}

const fgFile = join(os.tmpdir(), "dsh-poc13-fg-" + Date.now() + ".txt");
const fgWatch = spawn(GEO, ["watchfg", fgFile, "400", String((SECONDS + 15) * 1000)], { stdio: "ignore" });
fgWatch.unref();

// 2) capture
const events = [];
const t0 = process.hrtime.bigint();
const now = () => Number(process.hrtime.bigint() - t0) / 1e6;
uiohook.on("input", (e) => {
  if (e.type === 4 || e.type === 5) {
    events.push({ seq: events.length, type: TYPE[e.type], keycode: e.keycode, shift: !!e.shiftKey, ctrl: !!e.ctrlKey, alt: !!e.altKey, meta: !!e.metaKey, evTime: e.time ?? null, deliverMs: Math.round(now() * 1000) / 1000 });
  }
});
uiohook.start();
const startedAt = new Date().toISOString();
await sleep(SECONDS * 1000);
uiohook.stop();
await sleep(120);

const focusSamples = (() => {
  const txt = safeRead(fgFile);
  const rows = txt.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.trim().split(" "));
  const counts = new Map();
  for (const r of rows) counts.set(r[1], (counts.get(r[1]) ?? 0) + 1);
  const total = rows.length || 1;
  const same = hwnd ? (counts.get(String(hwnd)) ?? 0) : 0;
  return { samples: rows.length, distinct: [...counts.keys()], sameShare: Math.round((same / total) * 1000) / 1000, top: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4) };
})();

// 3) analysis
const runs = [];
let i = 0;
while (i < events.length) {
  const e = events[i];
  if (e.type !== "KEY_DOWN") { i++; continue; }
  let j = i;
  while (j + 1 < events.length && events[j + 1].type === "KEY_DOWN" && events[j + 1].keycode === e.keycode) j++;
  const up = events[j + 1] && events[j + 1].type === "KEY_UP" && events[j + 1].keycode === e.keycode ? events[j + 1] : null;
  runs.push({
    keycode: e.keycode,
    downCount: j - i + 1,
    durationMs: up ? Math.round(up.deliverMs - e.deliverMs) : null,
    evTimeSpanMs: up ? up.evTime - e.evTime : null,
    paired: !!up,
    shiftHeld: e.shift,
  });
  i = j + (up ? 2 : 1);
}
const unmatchedUp = (() => {
  let n = 0, down = 0;
  for (const e of events) { if (e.type === "KEY_DOWN") down++; else { if (down > 0) down--; else n++; } }
  return n;
})();
const finalUnreleased = (() => {
  let d = 0;
  for (const e of events) { if (e.type === "KEY_DOWN") d++; else d = Math.max(0, d - 1); }
  return d;
})();

const evidence = {
  runAt: startedAt,
  runtime: `node-${process.versions.node}`,
  uptimeAtStartMs: Math.round(os.uptime() * 1000),
  testWindow: { pid: win.pid, hwnd, focus: JSON.parse(focus.out.endsWith("null") ? "null" : focus.out) },
  seconds: SECONDS,
  focusSamples,
  events,
  runs,
  summary: {
    keyEvents: events.length,
    keyDown: events.filter((e) => e.type === "KEY_DOWN").length,
    keyUp: events.filter((e) => e.type === "KEY_UP").length,
    pressRuns: runs.length,
    autoRepeatRuns: runs.filter((r) => r.downCount > 1).length,
    autoRepeatExtraDowns: runs.reduce((s, r) => s + Math.max(0, r.downCount - 1), 0),
    longPressRuns: runs.filter((r) => (r.durationMs ?? 0) >= 800 || (r.evTimeSpanMs ?? 0) >= 800).length,
    unmatchedUp,
    finalUnreleased,
    unpairedRuns: runs.filter((r) => !r.paired).length,
  },
};
writeFileSync(OUT, JSON.stringify(evidence, null, 2));
console.log(JSON.stringify({ out: OUT, testWindow: evidence.testWindow, summary: evidence.summary, focusSamples, runs }, null, 1));
process.exit(0);
