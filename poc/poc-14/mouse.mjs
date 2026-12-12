// Mouse-high-rate probe: capture MOUSE_MOVE for N seconds and analyze inter-event gaps.
// node mouse.mjs <outfile> [seconds]
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { uIOhook } = require("../poc-16/node_modules/uiohook-napi");
import { writeFileSync } from "node:fs";

const out = process.argv[2] || "evidence/mouse.json";
const seconds = Number(process.argv[3] || 12);

const moves = [];
let done = false;

uIOhook.on("input", (e) => {
  if (e.type === 9) moves.push({ t: e.time, x: e.x, y: e.y });
});

function analyze() {
  const times = moves.map((m) => m.t).sort((a, b) => a - b);
  const gaps = [];
  for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  const sorted = [...gaps].sort((a, b) => a - b);
  const q = (p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null);
  const le1 = gaps.filter((g) => g <= 1).length;
  const le2 = gaps.filter((g) => g <= 2).length;
  const le5 = gaps.filter((g) => g <= 5).length;
  const gt20 = gaps.filter((g) => g > 20).length;
  const span = times.length > 1 ? times[times.length - 1] - times[0] : 0;
  // "active" = gaps shorter than 100ms (excludes idle pauses between moves)
  let activeMs = 0;
  const segments = [];
  let segCount = 0;
  for (const g of gaps) {
    if (g < 100) { activeMs += g; segCount++; }
    else if (segCount) { segments.push(segCount); segCount = 0; }
  }
  if (segCount) segments.push(segCount);
  const hist = {};
  for (const g of gaps) { const k = g <= 1 ? "0-1ms" : g <= 5 ? "2-5ms" : g <= 20 ? "6-20ms" : g <= 50 ? "21-50ms" : ">50ms"; hist[k] = (hist[k] || 0) + 1; }
  return {
    events: moves.length,
    spanMs: span,
    activeMs,
    activeRatePerSec: activeMs > 0 ? Math.round((moves.length / activeMs) * 10000) / 10 : 0,
    segments: segments.length,
    maxSegmentEvents: segments.length ? Math.max(...segments) : 0,
    gapHistogram: hist,
    ratePerSec: span > 0 ? Math.round((moves.length / span) * 10000) / 10 : 0,
    gapCount: gaps.length,
    gap: { min: sorted[0] ?? null, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: sorted[sorted.length - 1] ?? null, mean: gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 100) / 100 : null },
    gapsLe1ms: le1,
    gapsLe2ms: le2,
    gapsLe5ms: le5,
    gapsGt20ms: gt20,
    distinctPoints: new Set(moves.map((m) => `${m.x},${m.y}`)).size,
    xRange: moves.length ? [Math.min(...moves.map((m) => m.x)), Math.max(...moves.map((m) => m.x))] : null,
    yRange: moves.length ? [Math.min(...moves.map((m) => m.y)), Math.max(...moves.map((m) => m.y))] : null,
    first: moves.slice(0, 3),
    last: moves.slice(-3),
  };
}

uIOhook.start();
setTimeout(() => {
  if (done) return;
  done = true;
  try { uIOhook.stop(); } catch {}
  const result = analyze();
  writeFileSync(out, JSON.stringify(result, null, 1));
  console.log(JSON.stringify(result));
  setTimeout(() => process.exit(0), 100);
}, seconds * 1000);
