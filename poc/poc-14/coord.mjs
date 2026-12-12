// EXPERIMENT - POC-14 throwaway harness. Not production.
// coord.mjs: compares uiohook mouse coordinates against injected physical targets and Win32 readings.
// Serial-by-design: only this process runs a global hook during the run.
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = process.argv[2] ?? join(HERE, "evidence", "coord.json");
if (!existsSync(dirname(OUT))) mkdirSync(dirname(OUT), { recursive: true });
const GEO = join(HERE, "geo.exe");

const mod = await import("file:///D:/MyProjectAI/dsh-rpa/poc/poc-16/node_modules/uiohook-napi/dist/index.js");
const uiohook = mod.uIOhook ?? mod.uiohook;
const TYPE = { 4: "KEY_DOWN", 5: "KEY_UP", 6: "MOUSE_CLICK", 7: "MOUSE_DOWN", 8: "MOUSE_UP", 9: "MOUSE_MOVE", 11: "MOUSE_WHEEL" };
const moves = [];
const t0 = process.hrtime.bigint();
const now = () => Number(process.hrtime.bigint() - t0) / 1e6;
uiohook.on("input", (e) => {
  if (e.type === 9 || e.type === 6 || e.type === 7 || e.type === 8) {
    moves.push({ seq: moves.length, deliverMs: Math.round(now() * 1000) / 1000, evTime: e.time ?? null, type: TYPE[e.type], x: e.x ?? null, y: e.y ?? null });
  }
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function runGeo(args, timeoutMs = 30000) {
  return new Promise((resolve) => {
    const c = spawn(GEO, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => c.kill(), timeoutMs);
    c.stdout.on("data", (d) => (stdout += d));
    c.stderr.on("data", (d) => (stderr += d));
    c.on("exit", (status) => {
      clearTimeout(timer);
      resolve({ status, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

uiohook.start();
await sleep(500);
const info = JSON.parse((await runGeo(["info"])).stdout);
const gapBefore = 900;

const targets = [
  [0, 0], [1919, 0], [0, 1079], [1919, 1079],
  [1920, 0], [3839, 0], [1920, 1079], [3839, 1079],
  [960, 540], [2880, 540], [2600, 300], [1000, 800],
];

const rows = [];
for (const [x, y] of targets) {
  await sleep(gapBefore);
  const mark = now();
  const res = await runGeo(["move", String(x), String(y)]);
  await sleep(350);
  const mv = moves.filter((m) => m.type === "MOUSE_MOVE" && m.deliverMs >= mark - 5);
  const last = mv.length ? mv[mv.length - 1] : null;
  let logical = null;
  try { logical = JSON.parse((await runGeo(["logical"])).stdout); } catch {}
  let parsed = null;
  try {
    parsed = JSON.parse(res.stdout);
  } catch {}
  rows.push({ target: [x, y], geo: parsed, logical, hook: last, hookSamples: mv.length });
}

// roundtrip via geo (random points inside virtual screen)
const rt = await runGeo(["roundtrip", "60"]);
const roundtrip = (() => {
  try {
    return JSON.parse(rt.stdout);
  } catch {
    return { error: rt.stdout, status: rt.status };
  }
})();

// extreme / negative targets
const extremes = [];
for (const [x, y] of [[-50, -50], [-2000, 0], [3900, 1200], [5000, 5000]]) {
  await sleep(700);
  const res = await runGeo(["move", String(x), String(y)]);
  await sleep(150);
  let parsed = null;
  try {
    parsed = JSON.parse(res.stdout);
  } catch {}
  extremes.push({ target: [x, y], geo: parsed });
}

uiohook.stop();
await sleep(150);

// uiohook-only samples with no injection: are coordinates updated by usercode? (baseline idle)
const evidence = {
  runAt: new Date().toISOString(),
  runtime: `node-${process.versions.node}`,
  uptimeAtStartMs: Math.round(os.uptime() * 1000),
  geoInfo: info,
  targets: rows,
  roundtrip,
  extremes,
  hookMoveCount: moves.length,
};
writeFileSync(OUT, JSON.stringify(evidence, null, 2));
const summary = rows.map((r) => ({
  target: r.target,
  hook: r.hook ? [r.hook.x, r.hook.y] : null,
  physical: r.geo ? [r.geo.physical[0], r.geo.physical[1]] : null,
  hookDelta: r.hook && r.geo ? [r.hook.x - r.target[0], r.hook.y - r.target[1]] : null,
  physDelta: r.geo ? [r.geo.dx, r.geo.dy] : null,
  logical: r.logical ? r.logical.logical : null,
  space: (() => {
    if (!r.hook || !r.geo || !r.logical) return "unmeasured";
    const [hx, hy] = [r.hook.x, r.hook.y];
    const [px, py] = r.geo.physical;
    const [lx, ly] = r.logical.logical;
    const isPhys = hx === px && hy === py;
    const isLog = hx === lx && hy === ly;
    if (isPhys && isLog) return "indistinguishable";
    if (isPhys) return "PHYSICAL";
    if (isLog) return "LOGICAL";
    return "other";
  })(),
}));
console.log(JSON.stringify({ out: OUT, monitors: info.monitors, virtualScreen: info.virtualScreen, cursor: info.cursor, summary, roundtrip: { n: roundtrip.n, meanErr: roundtrip.meanErr, maxErr: roundtrip.maxErr }, extremes }, null, 1));
process.exit(0);
