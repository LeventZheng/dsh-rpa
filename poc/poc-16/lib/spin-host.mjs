// PROTOTYPE — POC-16 #10 helper: a worker that spins synchronously until a shared flag flips.
import { workerData, parentPort } from 'node:worker_threads';

const { sab } = workerData;
const arr = new Int32Array(sab);
parentPort.postMessage({ type: 'armed' });
parentPort.on('message', (msg) => {
  if (msg.type === 'go') {
    const t0 = Date.now();
    while (Atomics.load(arr, 0) === 0) { /* spin: no yield, no event loop */ }
    parentPort.postMessage({ type: 'spun-exit', observedAt: Date.now(), spinMs: Date.now() - t0 });
  }
});
