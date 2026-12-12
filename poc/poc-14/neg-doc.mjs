import { readFileSync, writeFileSync } from "node:fs";

const doc = "docs/poc/POC-14-result.md";
let d = readFileSync(doc, "utf8");
d += `
## 11. 追加：负坐标与多显示器错位布局（2026-12-12 18:40）

**布局**：副屏拖到主屏左侧且未对齐（副屏 y 从 -52 起）→ 虚拟桌面 \`(-1920,-52) 3840×1132\`；主屏 \`0,0,1920,1080\`、副屏 \`-1920,-52,0,1028\`。装置：\`poc/poc-14/negtest.mjs\`（14 个目标点：各屏四角/中心 + 虚拟桌面四角）。证据：\`poc/poc-14/evidence/neg-20261212T1840-*.json\`。

| 指标 | 结果 |
|---|---|
| 负坐标目标点 | 8 个 |
| uiohook 原样上报负数 | **8/8** |
| 合法点注入精确命中（Δ=0） | 12/12 个"落在某显示器内"的点 Δ=0 |
| 极端负边界 3 点 | Δ=**1px**（-1918→-1919、-1919→-1920），源于 SendInput 绝对坐标 1/65535 归一化取整 |
| 落在**显示空洞**的 2 点 | 被 OS 钳到最近合法点（(-1919,1078)→(0,1078)、（1918,-51)→(1918,0)），此时 uiohook 报的是注入值而 \`GetPhysicalCursorPos\` 报钳后值（两者不一致，属预期） |

**判定**：
- **负坐标 PASS**：\`MOUSEEVENTF_ABSOLUTE|VIRTUALDESK\` 以虚拟桌面原点归一化，可精确摆放负坐标；uiohook 原样上报负值，\`GetPhysicalCursorPos\` 一致（Δ0）。
- 误差上界 **≤1px**（归一化取整），满足"不超过 1px"的验收目标；**不是所有点都能做到 0**。
- **显示空洞必须规避**：多显示器错位会产成不属于任何显示器的坐标，注入会被钳位、且 uiohook 与物理读回不一致 → 回放/编辑必须先把坐标映射到某台显示器的 rect 内。
`;
writeFileSync(doc, d);

const adr = "docs/adr/0012-capture-stack.md";
let a = readFileSync(adr, "utf8");
if (!a.includes("### 补充（2026-12-12）：负坐标")) {
  a += `
### 补充（2026-12-12）：负坐标与归一化取整

副屏置于主屏左侧（虚拟桌面原点 (-1920,-52)）时：\`SendInput\` 的 \`MOUSEEVENTF_ABSOLUTE|VIRTUALDESK\` 以虚拟桌面原点归一化，负坐标可精确摆放；uiohook 原样上报负值。极端边界点存在 **≤1px 取整误差**（1/65535 归一化），验收口径为"不超过 1px"而非"恒为 0"。多显示器错位造成的**显示空洞**坐标会被 OS 钳位，且 uiohook 与 \`GetPhysicalCursorPos\` 会不一致，回放前必须把坐标映射进某台显示器 rect。
`;
  writeFileSync(adr, a);
}
console.log("ok");
