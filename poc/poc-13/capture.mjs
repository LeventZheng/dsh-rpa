// EXPERIMENT - POC-13 throwaway harness. Not production.
// capture.mjs --hwnd <n> --tokens "..." --out <file> [--settle 900]
// Starts uiohook, injects a predefined sequence into the dedicated test window via kinject.exe,
// records every hook event verbatim (delivery time + libuiohook evTime), writes JSON + summary.
// Note: injection uses async spawn on purpose; spawnSync blocks the JS thread and makes every
// hook event arrive in one burst after the process exits (delivery time would lie).
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => {
  const i = process.argv.indexOf("--" + k);
  return i > 0 ? process.argv[i + 1] : d;
};
const HWND = arg("hwnd");
const TOKENS = arg("tokens");
const OUT = arg("out");
const SETTLE = Number(arg("settle", "900"));
if (!HWND || !TOKENS || !OUT) {
  console.error("usage: node capture.mjs --hwnd <n> --tokens \"...\" --out <file>");
  process.exit(2);
}
if (!existsSync(dirname(OUT))) mkdirSync(dirname(OUT), { recursive: true });

const mod = await import("file:///D:/MyProjectAI/dsh-rpa/poc/poc-16/node_modules/uiohook-napi/dist/index.js");
const uiohook = mod.uIOhook ?? mod.uiohook;
const TYPE = { 4: "KEY_DOWN", 5: "KEY_UP", 6: "MOUSE_CLICK", 7: "MOUSE_DOWN", 8: "MOUSE_UP", 9: "MOUSE_MOVE", 11: "MOUSE_WHEEL" };
const events = [];
const t0 = process.hrtime.bigint();
const now = () => Number(process.hrtime.bigint() - t0) / 1e6;

uiohook.on("input", (e) => {
  events.push({
    seq: events.length,
    deliverMs: Math.round(now() * 1000) / 1000,
    evTime: e.time ?? null,
    type: TYPE[e.type] ?? String(e.type),
    keycode: e.keycode ?? null,
    shiftKey: e.shiftKey ?? null,
    ctrlKey: e.ctrlKey ?? null,
    altKey: e.altKey ?? null,
    metaKey: e.metaKey ?? null,
    x: e.x ?? null,
    y: e.y ?? null,
    clicks: e.clicks ?? null,
    props: Object.keys(e),
  });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uptimeAtStart = Math.round(os.uptime() * 1000);

uiohook.start();
await sleep(500);
const inj = await new Promise((resolve) => {
  const c = spawn(join(HERE, "kinject.exe"), [TOKENS, String(HWND)], { stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  c.stdout.on("data", (d) => (stdout += d));
  c.stderr.on("data", (d) => (stderr += d));
  c.on("error", (err) => resolve({ status: -1, stdout, stderr: String(err) }));
  c.on("exit", (status) => resolve({ status, stdout: stdout.trim(), stderr: stderr.trim() }));
});
await sleep(SETTLE);
uiohook.stop();
await sleep(200);

const byType = {};
for (const e of events) byType[e.type] = (byType[e.type] ?? 0) + 1;
const keys = events.filter((e) => e.type === "KEY_DOWN" || e.type === "KEY_UP");
const open = new Map();
let pairs = 0;
const unmatchedDown = [];
const unmatchedUp = [];
for (const e of keys) {
  if (e.type === "KEY_DOWN") open.set(e.keycode, (open.get(e.keycode) ?? 0) + 1);
  else {
    const n = open.get(e.keycode) ?? 0;
    if (n > 0) { open.set(e.keycode, n - 1); pairs++; } else unmatchedUp.push(e.keycode);
  }
}
for (const [k, n] of open) for (let i = 0; i < n; i++) unmatchedDown.push(k);

const evTimes = events.map((e) => e.evTime).filter((v) => typeof v === "number");
const evSpanMs = evTimes.length > 1 ? Math.round(evTimes[evTimes.length - 1] - evTimes[0]) : 0;
const gaps = [];
for (let i = 1; i < keys.length; i++) if (keys[i].evTime != null && keys[i - 1].evTime != null) gaps.push(keys[i].evTime - keys[i - 1].evTime);

const out = {
  runAt: new Date().toISOString(),
  hwnd: Number(HWND),
  tokens: TOKENS,
  runtime: `node-${process.versions.node}`,
  uiohookVersion: "1.5.5",
  uptimeAtStartMs: uptimeAtStart,
  injection: inj,
  events,
  summary: {
    total: events.length,
    byType,
    keyDown: keys.filter((e) => e.type === "KEY_DOWN").length,
    keyUp: keys.filter((e) => e.type === "KEY_UP").length,
    pairs,
    unmatchedDown,
    unmatchedUp,
    eventProps: keys.length ? keys[0].props : [],
    deliveryOrderMonotonic: events.every((e, i) => i === 0 || e.deliverMs >= events[i - 1].deliverMs),
    evTimeOrderMonotonic: evTimes.every((v, i) => i === 0 || v >= evTimes[i - 1]),
    evTimeSpanMs: evSpanMs,
    deliverySpanMs: events.length ? Math.round((events[events.length - 1].deliverMs - events[0].deliverMs) * 1000) / 1000 : 0,
    maxDeliveryLagHint:
      events.length > 1 && evTimes.length > 1
        ? Math.round((events[events.length - 1].deliverMs - events[0].deliverMs) * 1000) / 1000 - evSpanMs
        : null,
    gapsMs: { min: Math.min(...gaps), max: Math.max(...gaps), gaps },
    distinctKeycodes: [...new Set(keys.map((e) => e.keycode))].sort((a, b) => a - b),
    distinctRawcodes: [...new Set(keys.map((e) => e.rawcode ?? null))],
    keySequence: keys.map((e) => ({ type: e.type, keycode: e.keycode, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, evTime: e.evTime, deliverMs: e.deliverMs })),
  },
};

writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log(
  JSON.stringify({
    out: OUT,
    injection: inj,
    summary: {
      total: out.summary.total,
      byType,
      pairs,
      unmatched: [unmatchedDown.length, unmatchedUp.length],
      distinctKeycodes: out.summary.distinctKeycodes,
      evTimeSpanMs: evSpanMs,
      deliverySpanMs: out.summary.deliverySpanMs,
      lagHintMs: out.summary.maxDeliveryLagHint,
      eventProps: out.summary.eventProps,
    },
  }),
);
process.exit(0);
