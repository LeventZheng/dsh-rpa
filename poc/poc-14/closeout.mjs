import { readFileSync, writeFileSync } from "node:fs";

const plan = "docs/poc/POC-PLAN.md";
let s = readFileSync(plan, "utf8");
s = s.replace(
  "| POC-13 | 键盘标准化 | 11 | ADR-0012 |",
  "| POC-13 | 键盘标准化 | 11 | ADR-0012（A 阶段完成：PASS 9 / NOT TESTED 2）|"
);
s = s.replace(
  "| POC-14 | 坐标与 DPI | 8 | ADR-0012 |",
  "| POC-14 | 坐标与 DPI | 8 | ADR-0012（A 阶段 8 PASS / 1 PARTIAL：1000Hz 需本机复核 / 负坐标与 125-175% 待测）|"
);
writeFileSync(plan, s);

const doc = "docs/poc/POC-14-result.md";
let d = readFileSync(doc, "utf8");
d += `
## 10. A 阶段收口（2026-12-12 18:38）

**会话限制（必须记录）**：本阶段后段实验经 **ToDesk 远程会话**进行。远程通道会聚合/限速键鼠事件，因此：
- 键盘长按丢事件（已复测改判 PASS，§7）与本阶段鼠标 ≈120 事件/秒（§8）**都不能作为 uiohook 本机能力的结论**；
- 坐标/DPI/Electron 结论（§2–§9）不依赖输入速率，**远程会话下仍成立**。

**A 阶段状态汇总**

| 项 | 状态 | 备注 |
|---|---|---|
| 1 uiohook 坐标空间 = 物理像素 | PASS | §2/§4，三源 Δ0 |
| 2 150% 主屏 + 100% 副屏跨屏 | PASS | §4，12 点 Δ0 |
| 3 100%：GetCursorPos = GetPhysicalCursorPos | PASS | §4 |
| 4 混合 DPI 取物理坐标 | PASS | §5（SetThreadDpiAwarenessContext(-1) 受控实验） |
| 5 虚拟桌面范围 | PASS | EnumDisplayMonitors + 实测 (0,0,3840×1080) |
| 6 SendInput 绝对归一化 | PASS | 边界/四角/跨屏 |
| 7 误差 <1px | PASS | 所有受控点 Δ0，roundtrip 0 |
| 8 Electron screen API = DIP | PASS | §7（100%）、§9（150%，Δ0 需换算） |
| 9 鼠标 1000Hz 捕获上限 | **PARTIAL** | §8：远程下 ≈120 事件/秒，**需本机会话复核** |
| 10 负坐标 | NOT TESTED | 需人工把副屏拖到主屏左侧 |
| 11 125% / 175% | NOT TESTED | 需人工改缩放 |

**待人工（本机会话一次性做完）**：① 鼠标高速移动复测；② 副屏左侧（负坐标）；③ 主屏 125%/175% 各一次 escreen+coord。完成后回写 ADR-0012 与本文件。
`;
writeFileSync(doc, d);
console.log("ok");
