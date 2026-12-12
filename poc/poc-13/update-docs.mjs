// one-off doc updater: revises POC-13 §7 verdict and ADR-0012 supplement after the clean rerun
import { readFileSync, writeFileSync } from "node:fs";

const p13 = "docs/poc/POC-13-result.md";
let a = readFileSync(p13, "utf8");
a = a.replace(/## 7\. 长按 \/ 自动重复与输入链路限速（A 阶段补充，2026-12-12）[\s\S]*$/, `## 7. 长按 / 自动重复与输入链路限速（A 阶段补充，2026-12-12）

**本节修正表 1 第 4、5 行。**

**7.1 首轮（远程会话）现象：疑似系统级限速**
- 装置：\`longpress.mjs\`（自建 WinForms 测试窗口 + \`geo focus\` 物理点击聚焦 + uiohook）；\`kbprobe2.exe\`（同进程 \`WH_KEYBOARD_LL\` + TextBox，用应用层收到字符数当真值）。
- 现象：长按 A 3s 仅 21 次 down（≈312ms 一个）；交叉验证中 TextBox 只收到 28 字符（≈30Hz 应 ≈75）、C# 钩子 30 条后静默、之后 42 次按键全丢。
- 当时判定 BLOCKED（疑似 ToDesk/GameViewer 全局钩子阻塞）。

**7.2 改判（重连后复测，2026-12-12 17:57）**
- 根因：首轮实验期间用户经 **ToDesk 远程会话**操作，远程输入通道卡顿造成量化/丢事件，**不是本机钩子或采集层缺陷**。重连、会话流畅后复测：
- \`evidence/crosscheck-20261212T175250.json\`：TextBox 收到 \`a=49, b=21, len=70\`；同进程钩子 \`A down=49, B down=21\` —— **逐类型完全一致、0 丢失**。
- \`evidence/longpress-20261212T1757-27dbf0.json\`：专用窗口前台采样 173/173 全等（\`sameShare=1\`，focus ok）；长按 A 1.77s = **40 次重复 down**（≈22.6/s，含首延迟）；Shift+A 1.06s = 18 次且 \`shiftKey\` 恒 true；第二次 Shift+A 1.65s = 36 次；5 次点按 80–100ms **各自成组**；Ctrl 1.4s = 29 次；\`unmatchedUp=0\`，11 次 UP 与 11 组 DOWN 一一对应。
- 两种 Shift 释放顺序（同时松 / 先松 A）均无未配对；修饰键的 UP 与 A 的 UP 交错出现，**配对必须按 keycode，不能假设相邻**。
- **改判：表 1 第 4、5 项 → PASS。**

**7.3 遗留约束（写入 ADR-0012）**
- 高频/重复键采集**不得经远程控制会话验收**（ToDesk 等会聚合/限速输入）；必须在物理本机会话或明确的低延迟条件下测试，并在证据里记录会话方式。
- 干净输入下 hooks 与 TextBox 一致 → 采集层不丢事件的结论成立（本机、100% 缩放、物理本机会话）。
`);
writeFileSync(p13, a);

const p12 = "docs/adr/0012-capture-stack.md";
let b = readFileSync(p12, "utf8");
b = b.replace(/### 补充（2026-12-12）：钩子链阻塞导致事件丢失[\s\S]*$/, `### 补充（2026-12-12）：远程会话会污染高频采集验收

首轮长按测试经 **ToDesk 远程会话**进行，观测到 ≈312ms 事件量化、应用层与钩子同时丢事件；重连（会话流畅）后同装置复测：TextBox 收到 49×a+21×b，钩子记录 49×A down + 21×B down，**逐类型完全一致**；长按 A 1.77s 稳定记录 40 次重复 down。结论：丢事件来自远程输入通道，**不是 libuiohook / 本机钩子缺陷**。

**验收门**：采集层高频/重复键能力必须在**物理本机会话**（或明确的低延迟通道）下验收，证据中记录会话方式；远程控制会话下的丢键结果不得用于判定采集层 FAIL。详见 \`docs/poc/POC-13-result.md\` §7。
`);
writeFileSync(p12, b);
console.log("docs updated");
