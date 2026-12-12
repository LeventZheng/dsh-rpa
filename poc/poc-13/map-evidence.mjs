// EXPERIMENT - POC-13 throwaway: pair injected tokens with captured events to prove keycode semantics.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const file = process.argv[2];
const outFile = process.argv[3];
const ev = JSON.parse(readFileSync(file, "utf8"));
const tokens = ev.tokens.split(",").filter((t) => t && !t.startsWith("w:"));
const keys = ev.summary.keySequence;

const NAMES = {
  0x41: "A", 0x51: "Q", 0x5a: "Z", 0x31: "1", 0xba: ";", 0x70: "F1", 0x7b: "F12",
  0x25: "LEFT", 0x26: "UP", 0x27: "RIGHT", 0x28: "DOWN", 0x24: "HOME", 0x23: "END",
  0x2d: "INSERT", 0x2e: "DELETE", 0x21: "PGUP", 0x22: "PGDN", 0x30: "NUMPAD0",
  0x65: "NUMPAD5", 0x6e: "NUMPAD_DECIMAL", 0xa2: "LCTRL", 0xa3: "RCTRL",
  0xa0: "LSHIFT", 0xa1: "RSHIFT", 0xa4: "LALT", 0xa5: "RALT", 0x5b: "LWIN", 0x5c: "RWIN",
  0x5d: "APPS", 0xb3: "MEDIA_PLAY_PAUSE", 0xaf: "VOLUME_UP", 0xa6: "BROWSER_BACK", 0xe2: "OEM_102",
};

const rows = [];
for (let i = 0; i < Math.min(tokens.length, keys.length); i++) {
  const [kind, vk, scan] = tokens[i].split(":");
  const k = keys[i];
  rows.push({
    token: tokens[i],
    vk,
    vkHex: "0x" + Number(vk).toString(16).toUpperCase(),
    scan,
    scanHex: "0x" + Number(scan).toString(16).toUpperCase(),
    name: NAMES[Number(vk)] ?? "?",
    type: k.type,
    capturedKeycode: k.keycode,
    keycodeHex: "0x" + Number(k.keycode).toString(16).toUpperCase(),
    keycodeEqualsScan: Number(k.keycode) === Number(scan),
    shiftKey: k.shiftKey,
    evTime: k.evTime,
  });
}

const mismatch = rows.filter((r) => !r.keycodeEqualsScan);
const summary = {
  file,
  paired: rows.length,
  tokens: tokens.length,
  events: keys.length,
  keycodeEqualsInjectedScanAll: mismatch.length === 0,
  mismatches: mismatch,
  distinctKeycodes: [...new Set(rows.map((r) => r.capturedKeycode))].length,
  rows,
};
if (outFile) writeFileSync(outFile, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ paired: rows.length, allEqualScan: mismatch.length === 0, mismatches: mismatch.length, sample: rows.slice(0, 6) }, null, 1));
