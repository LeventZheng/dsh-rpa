// one-off patcher: fixes hwnd read + adds foreground sampler to longpress.mjs
import { readFileSync, writeFileSync } from "node:fs";
const p = "longpress.mjs";
let c = readFileSync(p, "utf8");
c = c.replace('import { writeFileSync, mkdirSync, existsSync } from "node:fs";', 'import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";');
c = c.replace("const v = readFileSyncSafe(hwndFile).trim();", "const v = safeRead(hwndFile).trim();");
c = c.replace(/function readFileSyncSafe\(f\)[^\n]*\nfunction require_fs\(\)[^\n]*\n/, 'function safeRead(f) { try { return readFileSync(f, "utf8"); } catch { return ""; } }\n');
c = c.replace("// 2) capture", `const fgFile = join(os.tmpdir(), "dsh-poc13-fg-" + Date.now() + ".txt");
const fgWatch = spawn(GEO, ["watchfg", fgFile, "400", String((SECONDS + 15) * 1000)], { stdio: "ignore" });
fgWatch.unref();

// 2) capture`);
c = c.replace("// 3) analysis", `const focusSamples = (() => {
  const txt = safeRead(fgFile);
  const rows = txt.split(/\\r?\\n/).filter((l) => l.trim()).map((l) => l.trim().split(" "));
  const counts = new Map();
  for (const r of rows) counts.set(r[1], (counts.get(r[1]) ?? 0) + 1);
  const total = rows.length || 1;
  const same = hwnd ? (counts.get(String(hwnd)) ?? 0) : 0;
  return { samples: rows.length, distinct: [...counts.keys()], sameShare: Math.round((same / total) * 1000) / 1000, top: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4) };
})();

// 3) analysis`);
c = c.replace("  seconds: SECONDS,\n", "  seconds: SECONDS,\n  focusSamples,\n");
c = c.replace("summary: evidence.summary, runs }", "summary: evidence.summary, focusSamples, runs }");
writeFileSync(p, c);
console.log("patched");
