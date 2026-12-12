// Negative-coordinate probe: inject absolute positions inside the negative region and compare
// uiohook x/y, GetPhysicalCursorPos and the geo read-back. Run: node negtest.mjs <out.json>
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { uIOhook } = require("../poc-16/node_modules/uiohook-napi");
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const dir = dirname(fileURLToPath(import.meta.url));
const geo = (args) => JSON.parse(execFileSync(join(dir, "geo.exe"), args, { encoding: "utf8" }));
const out = process.argv[2] || "evidence/neg.json";

const info = geo(["info"]);
const vd = info.virtualScreen;
let last = null;
uIOhook.on("input", (e) => { if (e.type === 9) last = { t: e.time, x: e.x, y: e.y }; });
uIOhook.start();

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

const targets = [];
// monitor corners (physical) from geo info
for (const m of info.monitors) {
  const [x1, y1, x2, y2] = m.monitor;
  targets.push([x1 + 2, y1 + 2], [x2 - 3, y1 + 2], [x1 + 2, y2 - 3], [x2 - 3, y2 - 3], [Math.round((x1 + x2) / 2), Math.round((y1 + y2) / 2)]);
}
// virtual desktop extremes
targets.push([vd.x + 1, vd.y + 1], [vd.x + vd.w - 2, vd.y + vd.h - 2], [vd.x + 1, vd.y + vd.h - 2], [vd.x + vd.w - 2, vd.y + 1]);

const rows = [];
for (const [tx, ty] of targets) {
  const moved = geo(["move", String(tx), String(ty)]);
  last = null;
  await sleep(250);
  const phys = geo(["logical"]);
  const hook = last;
  const physPt = phys.physical;
  rows.push({
    target: [tx, ty],
    injectedCursor: moved.cursor,
    hookXy: hook ? [hook.x, hook.y] : null,
    physical: physPt,
    hookEqualsPhysical: hook ? hook.x === physPt[0] && hook.y === physPt[1] : false,
    deltaFromTarget: [physPt[0] - tx, physPt[1] - ty],
  });
}

const result = {
  virtualScreen: vd,
  monitors: info.monitors.map((m) => ({ device: m.device, monitor: m.monitor, scale: m.scale })),
  rows,
  summary: {
    points: rows.length,
    hookMatchesPhysical: rows.filter((r) => r.hookEqualsPhysical).length,
    exactTarget: rows.filter((r) => r.deltaFromTarget[0] === 0 && r.deltaFromTarget[1] === 0).length,
    negativeTargets: rows.filter((r) => r.target[0] < 0 || r.target[1] < 0).length,
    negativeCaptured: rows.filter((r) => r.hookXy && (r.hookXy[0] < 0 || r.hookXy[1] < 0)).length,
    maxAbsDelta: Math.max(...rows.map((r) => Math.max(Math.abs(r.deltaFromTarget[0]), Math.abs(r.deltaFromTarget[1])))),
  },
};
writeFileSync(out, JSON.stringify(result, null, 1));
console.log(JSON.stringify(result.summary));
setTimeout(() => { try { uIOhook.stop(); } catch {} process.exit(0); }, 200);
