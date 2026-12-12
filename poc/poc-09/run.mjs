// POC-09 Node 运行时入口（实验代码）。用法: node run.mjs --scenario type --hwnd <hwnd>
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { main } = require('./core.cjs');
await main(process.argv.slice(2));
