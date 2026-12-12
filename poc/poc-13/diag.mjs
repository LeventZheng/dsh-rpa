// EXPERIMENT - POC-13 diagnostic: measure hook delivery lag vs injection timeline.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const HWND = process.argv[2] ?? "31402874";
const mod = await import("file:///D:/MyProjectAI/dsh-rpa/poc/poc-16/node_modules/uiohook-napi/dist/index.js");
const uiohook = mod.uIOhook ?? mod.uiohook;
const TYPE = { 4: "KD", 5: "KU", 6: "CLICK", 7: "MD", 8: "MU", 9: "MM", 11: "WH" };
const t0 = process.hrtime.bigint();
const now = () => Math.round(Number(process.hrtime.bigint() - t0) / 1e6 * 1000) / 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
console.log("hook.start at", now(), "typeof time=", "pending");
let first = null;
uiohook.on("input", (e) => {
  const at = now();
  if (first == null) {
    first = e;
    console.log("first event keys:", Object.keys(e).map((k) => k + ":" + typeof e[k] + "=" + String(e[k])).join(" | "));
  }
  if (e.type === 4 || e.type === 5) console.log(TYPE[e.type], "keycode=", e.keycode, "arrive=", at, "evTime=", e.time);
});
uiohook.start();
await sleep(500);
console.log("inject spawn at", now());
const child = spawn(join(HERE, "kinject.exe"), ["d:81:16,u:81:16,w:400,d:87:17,u:87:17,w:400,d:69:18,u:69:18", String(HWND)], { stdio: ["ignore", "pipe", "pipe"] });
let so = "";
child.stdout.on("data", (d) => (so += d));
child.stderr.on("data", (d) => (so += d));
child.on("exit", (c) => console.log("inject exit", c, "at", now(), "out=", so.trim()));
await sleep(4000);
uiohook.stop();
await sleep(100);
console.log("stopped at", now());
process.exit(0);
