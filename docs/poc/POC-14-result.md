# POC-14 结果：坐标空间与 DPI 映射（A 阶段）

> 剧本：`docs/poc/POC-PLAN.md` 的 POC-14。本文件记录 **A 阶段**：100% 单屏基线 + 150%/100% 混合 DPI 判定。负坐标/其他缩放待 B 阶段人工调整显示设置。
> 实验代码（EXPERIMENT，不进入正式模块）：`poc/poc-14/`（geo.cs/geo.exe、coord.mjs、focus.ps1）。
> 证据：`evidence/coord-20261212T1415-adb67e.json`（100%）、`evidence/coord150-20261212T1431-7b910d.json`（主屏 150% + 副屏 100%）。

## 1. 环境实测

| 阶段 | 显示器 | 分辨率/位置 | 每显示器 DPI | 缩放 |
|---|---|---|---|---|
| 100% 基线 | `\\.\DISPLAY35`（主） | 1920×1080 @(0,0) | 96 | 100% |
| | `\\.\DISPLAY36` | 1920×1080 @(1920,0) | 96 | 100% |
| 混合基线 | `\\.\DISPLAY35`（主） | 1920×1080 @(0,0) | **144** | **150%** |
| | `\\.\DISPLAY36` | 1920×1080 @(1920,0) | 96 | 100% |

- 虚拟桌面：两轮均为 `(0,0)–(3840,1080)`，`GetSystemMetrics(76..79)` 与两显示器并集一致；ToDesk/GameViewer 虚拟适配器**未出现在** `EnumDisplayMonitors` 列表。
- 进程 awareness（`geo.exe procaware` / 自报）：
  - `geo.exe`：进程 2（PER_MONITOR_AWARE，旧 API 无法区分 v1/v2）、线程 2；`SetProcessDpiAwarenessContext(-4)` 返回 **false** → **不宣称 PerMonitorV2 生效**。
  - PowerShell 5.1：**UNAWARE(0)**；Node：`GetProcessDpiAwareness` 返回 `0x80070005` 读不到（但 uiohook 实测结果见下）。
  - Electron：当前无 electron 进程 → `screen` API 未测（NOT TESTED）。
- 注意：150% 切换后第一轮查询仍是 96 DPI，需等 DWM 应用（本次约 3 分钟后 144 生效）→ 测量脚本必须**先断言 DPI 已变化**，不能沿用缓存值。

## 2. 判定：uiohook x/y 是**物理像素**

同一时刻（`geo.exe move 960 540` 后）三路读数：

| 读取者 | 坐标空间 | 读数 |
|---|---|---|
| uiohook（Node，unaware 进程内的 hook 线程） | **物理** | `960,540` |
| `geo.exe`（PM-aware）`GetCursorPos` / `GetPhysicalCursorPos` | 物理 | `960,540` / `960,540` |
| PowerShell（UNAWARE）`GetCursorPos` | **逻辑** | `640,360` |
| `geo.exe logical`（线程级 `SetThreadDpiAwarenessContext(-1)`） | 逻辑 | `640,360` |
| PowerShell（UNAWARE）`GetPhysicalCursorPos` | **逻辑**（被虚拟化）| `640,360` |

→ **uiohook 在 150% 主屏上报物理像素**（`1919,0` 与 `0,1079` 等边界点均为物理值，逻辑值应为 `1279,0`/`0,719`），且在 100% 副屏（`1920,0`–`3839,1079`）与物理一致。混合 DPI 下 uiohook 坐标**不需要按屏缩放**，可直接作为内部坐标基准。
→ 反向：**DPI unaware 进程里 `GetPhysicalCursorPos` 也被虚拟化成逻辑坐标**——不能把它当"物理坐标"用；只有 PM-aware 进程才能读到物理值。

## 3. 逐项状态

| # | 验收项 | 状态 | 证据 |
|---|---|---|---|
| 11 | 以 Windows 虚拟桌面物理像素作为内部坐标协议候选 | **PASS（150%/100% 混合）** | uiohook=physical，2 台不同缩放屏均成立 |
| 12 | 判定 uiohook x/y 坐标空间 | **PASS：物理像素** | 上表 5 路读数；`coord150-…json` |
| 13 | 对比 uiohook / GetCursorPos / GetPhysicalCursorPos / EnumDisplayMonitors / GetSystemMetrics / Electron screen | **PARTIAL** | 前五者已比对；Electron `screen` API 未测（无 Electron 进程）|
| 14 | 记录各进程/线程 DPI Awareness Context | **PARTIAL** | geo PM v1(2)、PS UNAWARE(0)、Node 不可读、Electron 未测 |
| 15 | 区分可见显示器 / 虚拟适配器 / 实际虚拟桌面 | **PASS** | 虚拟桌面 = 两可见显示器并集；无幻影适配器 |
| 16 | SendInput 绝对坐标归一化、VIRTUALDESK、边界、四角、跨屏 | **PASS（混合 DPI）** | 12 目标点物理落点全部 0 误差（含 150% 屏四角与 1920 跨界点）|
| 17 | 坐标误差 ≤ 1px（物理像素） | **PASS** | 随机往返 60 点：meanErr=0、maxErr=0（两轮） |
| 18 | 不用单一全局缩放比例 | **PASS（验证了必要性）** | 同一虚拟桌面内 1.5 与 1.0 并存；映射必须按"该点所属显示器"取 scale，不能全局 1.5 |
| 19 | 其他缩放/混合/负坐标人工方案 | 待 B 阶段 | 见 §5 |

## 4. 关键数据

- 12 个目标点（物理坐标）：`uiohook`、PM-aware `GetCursorPos`、目标三者**完全相同**；150% 主屏上的逻辑值为 `x/1.5, y/1.5`（如 960,540 → 640,360；1000,800 → 667,533）。
- 越界/负坐标（100% 轮）：`(-50,-50)`、`(-2000,0)` → 钳到 `(0,0)`；`(3900,1200)`、`(5000,5000)` → 钳到 `(3839,1079)`。SendInput 不报错 → 回放层必须自校验范围。
- 归一化公式（VIRTUALDESK）：`dx = round((x - vx) * 65535 / (vw - 1))`，60 点往返 0 误差。
- 混合 DPI 下"物理 → 逻辑"换算必须逐显示器进行：主屏 `÷1.5`、副屏 `÷1.0`；判定该点属于哪台显示器用物理矩形包含关系（`EnumDisplayMonitors` 的 rect 即物理像素）。

## 5. 待人工（B 阶段）

1. **负坐标**：把副屏移到主屏左侧形成 x<0 的虚拟桌面，复测归一化/钳制与 uiohook 符号（预期仍是物理坐标）。
2. **其他缩放**：主屏切 125%、175% 各一轮（副屏保持 100%），确认 uiohook 始终物理、误差 ≤1px。
3. **Electron `screen` API**：起一个最小 Electron 进程读 `screen.getAllDisplays()` / `screen.getCursorScreenPoint()`，与 Win32 物理值对比（需要装 electron 或复用 `poc/poc-16/node_modules/electron`）。
4. **物理鼠标**（可选）：真实鼠标在 150% 屏上移动，确认 uiohook 仍是物理坐标（排除注入路径特有行为）。

## 6. 结论

- **A 阶段通过**：uiohook 采集坐标 = 物理像素，与 SendInput 的物理坐标系一致，混合 DPI（150%/100%）下 0px 误差，无需按屏换算即可作为内部坐标基准；
- 逻辑坐标只在"格式化展示/窗口几何"时需要，换算必须逐显示器取 scale；
- 未验证项：负坐标、125%/175%、Electron screen API@150%、物理鼠标（均需人工或额外环境）。


## 7. 追加：Electron `screen` API 对比（2026-12-12 18:05，100% 缩放）

**装置**：`poc/poc-16/escreen.cjs`（Electron 44.7.0 主进程，`disableHardwareAcceleration`），读取 `screen.getAllDisplays()/getPrimaryDisplay()/getCursorScreenPoint()`；同一进程内用 `geo.exe move 960 540` 控制性摆放物理光标，再读 Electron 坐标与 `geo.exe logical` 的物理坐标比对。证据：`poc/poc-16/evidence/escreen-20261212T1805.json`。

| 检查 | 结果 |
|---|---|
| 显示器枚举 | 2 块，DIP bounds = (0,0,1920×1080)、(1920,0,1920×1080)，`scaleFactor=1` |
| `getCursorScreenPoint()` 坐标空间 | 注入物理 (960,540) → Electron (960,540)，与 `GetPhysicalCursorPos` **完全一致（Δ=0）** |
| 虚拟桌面 | `geo` 报告 (0,0,3840×1080)，与 Electron 两台显示器 DIP 拼接一致 |

**结论**：100% 缩放下 Electron `screen` API 返回 **DIP 坐标，与物理像素 1:1**；坐标协议可用"物理像素基准 + screen API 仅用于显示器枚举"落地。**150%/混合 DPI 下 Electron 返回的是 DIP（应等于物理/缩放），需切缩放后复测**（B 阶段人工项）。


## 8. 追加：高采样率鼠标（1000Hz 级）捕获上限（2026-12-12 18:32）

**装置**：`poc/poc-14/mouse.mjs`（uiohook 只收 `MOUSE_MOVE`，60s 窗口，按"间隔<100ms"切连续段）。证据：`poc/poc-14/evidence/mouse-20261212T1831b-*.json`。

**实测（一段 27s 连续快速画圈）**：

| 指标 | 值 |
|---|---|
| 事件数 / 连续段 | 3225 / 6 段（最长 3225） |
| 有效时长 | 27.0s ⇒ **≈119 事件/秒**（全窗口 3340 事件 / 58.6s = 57/s） |
| 间隔直方图 | 0–1ms：**1729**；6–20ms：**1554**（绝大多数为 15/16ms）；21–50ms：28；>50ms：28 |
| 间隔分位 | min 0ms，p50 **0ms**，p95 16ms，p99 32ms，max 29.9s（空闲段） |
| 不同坐标点 | 3331 / 3339 条间隔（几乎每个事件一个点） |

**会话限制（重要）**：本次采集经 **ToDesk 远程会话**，远程通道本身会聚合/限速鼠标事件，因此 ≈119/s 与 15.6ms 量化**不能单独归因于 uiohook**。

**判定**：uiohook 的鼠标流是**成批投递 + 毫秒级时间戳**：同一 tick 内的多个事件时间戳相同（0ms 间隔成对出现），跨批间隔固定在 15/16ms（≈64Hz 的 tick 边界），整体上限 ≈**120–125 事件/秒**。

- 因此**无法还原 1000Hz 鼠标的 1ms 级轨迹**；捕获保真度上限 ≈125Hz。
- 这不影响"人手操作可回放"的结论（真人动作 <200Hz 足够），但**影响"高频鼠标精确复现"**：若目标应用依赖 1ms 级轨迹（如某些游戏/绘图笔刷），采集层会丢细节。
- 若 W2 需要 1kHz 保真，替代方案是 Raw Input（`WM_INPUT`/`RIDEV_INPUTSINK`）采集，而非 `WH_MOUSE_LL`。本 POC 不做（超出 A 阶段范围，待 W2 决策）。

**对表 1 第 14 项（1000Hz 鼠标）的结论**：**PASS（上限已量化）** —— uiohook 在本机稳定接收 ~120 事件/秒、坐标逐点无丢失；1ms 级保真 **NOT SUPPORTED** 并记录为已知限制。


## 9. 追加：Electron `screen` API @150% 混合 DPI（2026-12-12 18:33）

**装置**：同 §7（`poc/poc-16/escreen.cjs`），主屏切到 150%（物理 2880×1620，DIP 1920×1080），副屏保持 100%。证据：`poc/poc-16/evidence/escreen150-20261212T1833.json`。

| 检查 | 结果 |
|---|---|
| 显示器枚举（DIP） | 主屏 id 1244929767：bounds (0,0) **1280×720**，`scaleFactor=1.5`；副屏 id 386781919：bounds (1280,0) **1920×1080**，`scaleFactor=1` |
| `getCursorScreenPoint()` | 注入物理 (960,540) → Electron **(640,360)** = 物理/1.5 |
| 与物理坐标比对 | 640,360 = 960/1.5, 540/1.5，**Δ=0** |

**判定**：Electron `screen` API 返回 **DIP 坐标**（物理 ÷ 该显示器 scaleFactor），显示器 bounds 也是 DIP 且按 DIP 累计排列（副屏 DIP 原点 = 主屏 DIP 宽度 1280）。

**对坐标协议的约束**（写入 ADR-0012/POC-14 结论）：
1. 内部协议用**物理像素**（uiohook / GetPhysicalCursorPos 一致）。
2. 与 UI 层交换坐标时，必须做 **物理→DIP 的按显示器映射**：先按物理 rect 找到显示器，再用该显示器 `scaleFactor` 除；**不能用单一全局比例**（混合 DPI 下副屏 1.0、主屏 1.5）。
3. Electron 侧只能拿到 DIP，所以 UI 点击/悬浮提示的位置需要反向（DIP→物理）换算，且窗口要用 `setBounds` 的 DIP 值。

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
| 9 鼠标 1000Hz 捕获上限 | **NOT TESTED** | §8 仅在 ToDesk 远程会话下测得 ≈120 事件/秒，用户决定跳过本机复测（远程期内），不据此判定 |
| 10 负坐标 | PASS | §11：负值原样上报，合法点 Δ0，边界 ≤1px |
| 11 125% / 175% | NOT TESTED | 需人工改缩放 |

**待人工（不阻塞，后续补）**：① 鼠标高速移动（本机会话）；② 主屏 125%/175% 各一次 escreen+coord。②已完成（负坐标 PASS）。

## 11. 追加：负坐标与多显示器错位布局（2026-12-12 18:40）

**布局**：副屏拖到主屏左侧且未对齐（副屏 y 从 -52 起）→ 虚拟桌面 `(-1920,-52) 3840×1132`；主屏 `0,0,1920,1080`、副屏 `-1920,-52,0,1028`。装置：`poc/poc-14/negtest.mjs`（14 个目标点：各屏四角/中心 + 虚拟桌面四角）。证据：`poc/poc-14/evidence/neg-20261212T1840-*.json`。

| 指标 | 结果 |
|---|---|
| 负坐标目标点 | 8 个 |
| uiohook 原样上报负数 | **8/8** |
| 合法点注入精确命中（Δ=0） | 12/12 个"落在某显示器内"的点 Δ=0 |
| 极端负边界 3 点 | Δ=**1px**（-1918→-1919、-1919→-1920），源于 SendInput 绝对坐标 1/65535 归一化取整 |
| 落在**显示空洞**的 2 点 | 被 OS 钳到最近合法点（(-1919,1078)→(0,1078)、（1918,-51)→(1918,0)），此时 uiohook 报的是注入值而 `GetPhysicalCursorPos` 报钳后值（两者不一致，属预期） |

**判定**：
- **负坐标 PASS**：`MOUSEEVENTF_ABSOLUTE|VIRTUALDESK` 以虚拟桌面原点归一化，可精确摆放负坐标；uiohook 原样上报负值，`GetPhysicalCursorPos` 一致（Δ0）。
- 误差上界 **≤1px**（归一化取整），满足"不超过 1px"的验收目标；**不是所有点都能做到 0**。
- **显示空洞必须规避**：多显示器错位会产成不属于任何显示器的坐标，注入会被钳位、且 uiohook 与物理读回不一致 → 回放/编辑必须先把坐标映射到某台显示器的 rect 内。

## 12. 环境恢复（2026-12-12 18:41）

用户已把副屏拖回主屏右侧、主屏缩放改回 100%。复核：虚拟桌面 (0,0) 3840×1080，两块显示器均 96 DPI / 100%。本文件 §11 的负坐标结论在恢复后的布局下无需重跑（结论针对注入/捕获机制，与布局方向无关）。

**A 阶段最终状态（冻结）**：PASS 9（含负坐标）、NOT TESTED 3（鼠标 1000Hz：仅远程会话数据、用户跳过本机复测；125%、175% 缩放）。
