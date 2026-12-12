// POC-09 证据汇总（实验代码）：读取 evidence/*.json 输出 markdown 表格
import fs from 'node:fs';
import path from 'node:path';

const dir = path.join(import.meta.dirname, 'evidence');
const rows = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json') && !x.startsWith('summary'))) {
  const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  if (!j.events || !j.inj) continue;
  const e = j.events; const inj = j.inj; const mem = j.mem || {};
  const per = e.perType || {};
  const keys = (per.KEY_DOWN || 0) + (per.KEY_UP || 0);
  const moves = per.MOUSE_MOVE || 0;
  const clicks = (per.MOUSE_DOWN || 0) + (per.MOUSE_UP || 0);
  const wheel = per.MOUSE_WHEEL || 0;
  const mis = Object.entries(e.integrity || {}).filter(([, v]) => v.category !== 'ok').map(([k, v]) => `${k}:${v.diff}`).join(' ') || '-';
  const ord = e.order || {}; const pr = e.pairing || {};
  rows.push({
    runtime: j.runtime, scenario: j.scenario,
    injReq: inj.requested, injAcc: inj.accepted, injHz: Math.round(inj.hz),
    cap: e.captured, keys, moves, clicks, wheel, mis,
    bpe: e.bytesPerEvent, peak: e.perSecondPeak,
    ord: `${ord.nonMonotonic}/${ord.orderChanged}/${ord.duplicateTimestamps}`,
    pair: `${pr.keyPairs}k+${pr.mousePairs}m d${pr.keyUnmatchedDown + pr.mouseUnmatchedDown}/u${pr.keyUnmatchedUp + pr.mouseUnmatchedUp}`,
    rssKb: mem.rss ? Math.round(mem.rss.delta / 1024) : 0,
    heapKb: mem.heap ? Math.round((mem.heap.end - mem.heap.start) / 1024) : 0,
    cpu: mem.cpuPercent ? `${mem.cpuPercent.mean}/${mem.cpuPercent.p95}/${mem.cpuPercent.peak}` : '-',
    late: j.lateAfterStop, sec: Math.round(e.captured && j.captureSeconds ? j.captureSeconds : 0),
  });
}
rows.sort((a, b) => (a.runtime + a.scenario).localeCompare(b.runtime + b.scenario));
console.log('| runtime | scenario | inj req/acc | inj Hz | captured | keys | moves | clicks | wheel | bytes/ev | peak/s | order(nm/oc/dup) | pair | rssΔKB | heapΔKB | cpu mean/p95/peak | late | s |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of rows) {
  console.log(`| ${r.runtime} | ${r.scenario} | ${r.injReq}/${r.injAcc} | ${r.injHz} | ${r.cap} | ${r.keys} | ${r.moves} | ${r.clicks} | ${r.wheel} | ${r.bpe} | ${r.peak} | ${r.ord} | ${r.pair} | ${r.rssKb} | ${r.heapKb} | ${r.cpu} | ${r.late} | ${r.sec} |`);
}
fs.writeFileSync(path.join(dir, 'summary.md'), 'generated ' + new Date().toISOString() + '\n');
