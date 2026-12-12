// 配对复核：用「仅 keycode」配对键重算一份已采集 JSONL 的 Down/Up 配对。
// 背景：Phase B 证据文件里的 pairing 用的是含 shift 状态的旧键，会把 Shift+A（先松 Shift）
// 的同一物理按键算成 2 个未配对。本脚本不改原始证据，只输出复核结果（带 Run ID）。
// 用法：node reanalyze-pairing.mjs <events.jsonl> <source-evidence.json>
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const [jsonlPath, sourceJson] = process.argv.slice(2);
if (!jsonlPath || !sourceJson) { console.error('usage: node reanalyze-pairing.mjs <events.jsonl> <source.json>'); process.exit(2); }
const source = JSON.parse(readFileSync(sourceJson, 'utf8'));
const lines = readFileSync(jsonlPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

const open = new Map();
const p = { keyPairs: 0, keyUnmatchedDown: 0, keyUnmatchedUp: 0, mousePairs: 0, mouseUnmatchedDown: 0, mouseUnmatchedUp: 0 };
const keys = new Map();
let shiftDown = 0, ctrlDown = 0, altDown = 0;
for (const e of lines) {
  if (e.type === 'KEY_DOWN') {
    open.set('k' + e.k, (open.get('k' + e.k) || 0) + 1);
    keys.set(e.k, (keys.get(e.k) || 0) + 1);
    if (e.shift) shiftDown++; if (e.ctrl) ctrlDown++; if (e.alt) altDown++;
  } else if (e.type === 'KEY_UP') {
    const key = 'k' + e.k;
    if ((open.get(key) || 0) > 0) { open.set(key, open.get(key) - 1); p.keyPairs++; } else p.keyUnmatchedUp++;
  } else if (e.type === 'MOUSE_DOWN') open.set('m', (open.get('m') || 0) + 1);
  else if (e.type === 'MOUSE_UP') { if ((open.get('m') || 0) > 0) { open.set('m', open.get('m') - 1); p.mousePairs++; } else p.mouseUnmatchedUp++; }
}
for (const [k, v] of open) { if (k === 'm') p.mouseUnmatchedDown += v; else p.keyUnmatchedDown += v; }

const out = {
  runId: randomUUID(),
  kind: 'pairing-reanalysis',
  sourceEvidence: path.basename(sourceJson),
  sourceJsonl: path.basename(jsonlPath),
  sourceScenario: source.scenario,
  sourceRuntime: source.runtime,
  generatedAt: new Date().toISOString(),
  method: 'pair key = keycode only (no modifier state); mouse pair = m',
  events: lines.length,
  pairing: p,
  keyDowns: source.events?.perType?.KEY_DOWN ?? null,
  keyUps: source.events?.perType?.KEY_UP ?? null,
  modifierDowns: { shift: shiftDown, ctrl: ctrlDown, alt: altDown },
  distinctKeys: keys.size,
  perKeyDownCount: Object.fromEntries(keys),
  note: '原始证据未改动；旧 pairing 计数含 shift 键缺陷，本文件为复核结果。',
};
const outPath = path.join(path.dirname(sourceJson), `pairing-reanalysis-${source.runtime}-${out.runId.slice(0, 8)}.json`);
writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ file: outPath, pairing: p, distinctKeys: keys.size, events: lines.length }));
