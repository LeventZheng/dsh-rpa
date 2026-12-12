import { readFileSync, writeFileSync } from "node:fs";
const p = "docs/poc/POC-14-result.md";
let d = readFileSync(p, "utf8");

d = d.replace(
  "3. **Electron `screen` API**：起一个最小 Electron 进程读 `screen.getAllDisplays()` / `screen.getCursorScreenPoint()`，与同一时刻的物理坐标比对（需人工配合或后台常驻实例）。",
  "3. ~~**Electron `screen` API**~~ —— 已在 100% 下完成（见 §7）；150%/混合 DPI 下仍需切缩放后复测。"
);

d = d.replace(
  "- 未验证项：负坐标、125%/175%、Electron screen API、物理鼠标（均需人工或额外环境）。",
  "- 未验证项：负坐标、125%/175%、Electron screen API@150%、物理鼠标（均需人工或额外环境）。"
);

d += `

## 7. 追加：Electron \`screen\` API 对比（2026-12-12 18:05，100% 缩放）

**装置**：\`poc/poc-16/escreen.cjs\`（Electron 44.7.0 主进程，\`disableHardwareAcceleration\`），读取 \`screen.getAllDisplays()/getPrimaryDisplay()/getCursorScreenPoint()\`；同一进程内用 \`geo.exe move 960 540\` 控制性摆放物理光标，再读 Electron 坐标与 \`geo.exe logical\` 的物理坐标比对。证据：\`poc/poc-16/evidence/escreen-20261212T1805.json\`。

| 检查 | 结果 |
|---|---|
| 显示器枚举 | 2 块，DIP bounds = (0,0,1920×1080)、(1920,0,1920×1080)，\`scaleFactor=1\` |
| \`getCursorScreenPoint()\` 坐标空间 | 注入物理 (960,540) → Electron (960,540)，与 \`GetPhysicalCursorPos\` **完全一致（Δ=0）** |
| 虚拟桌面 | \`geo\` 报告 (0,0,3840×1080)，与 Electron 两台显示器 DIP 拼接一致 |

**结论**：100% 缩放下 Electron \`screen\` API 返回 **DIP 坐标，与物理像素 1:1**；坐标协议可用"物理像素基准 + screen API 仅用于显示器枚举"落地。**150%/混合 DPI 下 Electron 返回的是 DIP（应等于物理/缩放），需切缩放后复测**（B 阶段人工项）。
`;
writeFileSync(p, d);
console.log("ok");
