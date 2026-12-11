// PROTOTYPE — POC-16 #11 helper: a child that heartbeats until killed.
import fs from 'node:fs';

const file = process.argv[2];
let n = 0;
setInterval(() => {
  n += 1;
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, n, at: Date.now() }));
}, 50);
if (process.send) process.send({ type: 'ready', pid: process.pid, file });
