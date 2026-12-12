import { readFileSync, writeFileSync } from "node:fs";
const p = "docs/poc/POC-14-result.md";
let d = readFileSync(p, "utf8");
d += `

## 9. 追加：Electron \`screen\` API @150% 混合 DPI（2026-12-12 18:33）

**装置**：同 §7（\`poc/poc-16/escreen.cjs\`），主屏切到 150%（物理 2880×1620，DIP 1920×1080），副屏保持 100%。证据：\`poc/poc-16/evidence/escreen150-20261212T1833.json\`。

| 检查 | 结果 |
|---|---|
| 显示器枚举（DIP） | 主屏 id 1244929767：bounds (0,0) **1280×720**，\`scaleFactor=1.5\`；副屏 id 386781919：bounds (1280,0) **1920×1080**，\`scaleFactor=1\` |
| \`getCursorScreenPoint()\` | 注入物理 (960,540) → Electron **(640,360)** = 物理/1.5 |
| 与物理坐标比对 | 640,360 = 960/1.5, 540/1.5，**Δ=0** |

**判定**：Electron \`screen\` API 返回 **DIP 坐标**（物理 ÷ 该显示器 scaleFactor），显示器 bounds 也是 DIP 且按 DIP 累计排列（副屏 DIP 原点 = 主屏 DIP 宽度 1280）。

**对坐标协议的约束**（写入 ADR-0012/POC-14 结论）：
1. 内部协议用**物理像素**（uiohook / GetPhysicalCursorPos 一致）。
2. 与 UI 层交换坐标时，必须做 **物理→DIP 的按显示器映射**：先按物理 rect 找到显示器，再用该显示器 \`scaleFactor\` 除；**不能用单一全局比例**（混合 DPI 下副屏 1.0、主屏 1.5）。
3. Electron 侧只能拿到 DIP，所以 UI 点击/悬浮提示的位置需要反向（DIP→物理）换算，且窗口要用 \`setBounds\` 的 DIP 值。
`;
writeFileSync(p, d);
console.log("ok");
