# POC-14 结果：坐标空间与 DPI 映射（A 阶段）

> 剧本：`docs/poc/POC-PLAN.md` 的 POC-14。本文件只记录 **A 阶段**（当前 100% 缩放下的物理坐标一致性），其他缩放/混合 DPI/负坐标待人工调整显示设置后执行。
> 实验代码（eXPERIMENT）：`poc/poc-14/`（geo.cs/geo.exe、coord.mjs、focus.ps1）。
> 证据：`poc/poc-14/evidence/coord-20261212T1415-adb67e.json`。

## 1. 环境实测（与计划基线的偏差，先说）

| 项 | 实测 | 说明 |
|---|---|---|
| 显示器 | `\\.\DISPLAY35` @(0,0) 1920×1080 primary；`\\.\DISPLAY36` @(1920,0) 1920×1080 secondary | `EnumDisplayMonitors` + `MONITORINFOEX` |
| 虚拟桌面 | (0,0)–(3840,1080)，`GetSystemMetrics` 76-79 = 0/0/3840/1080 | 与两显示器并集完全一致；ToDesk/GameViewer 的虚拟适配器**未出现在** EnumDisplayMonitors 列表 |
| 每显示器 DPI | 两台均 96×96 → **100%** | `GetDpiForMonitor(MDT_EFFECTIVE_DPI)` |
| 进程 DPI awareness | geo.exe：进程 2（PER_MONITOR_AWARE v1）、线程 2；`SetProcessDpiAwarenessContext(-4)` 返回 **false**（未生效）| manifest 里写的是 PerMonitorV2，但运行时 `GetProcessDpiAwareness` 只能报 2（旧 API 无法区分 v1/v2）；thread context 值 2 = PER_MONITOR_AWARE → **不能宣称 v2 生效** |
| 其他进程 | PowerShell：UNAWARE(0)；node：`GetProcessDpiAwareness` 返回 `0x80070005`（无法读取）；Electron：当前无 electron 进程 | 记录口径：awareness 只能按"实测可得"写，不臆测 |

> ⚠ **计划基线修正**：此前记录的"150% DPI"与本机实测不符。注册表 `AppliedDPI=144` 是遗留值；`PerMonitorSettings` 里 ToDesk 设备 `DpiValue=0`（推荐值）；当前生效缩放为 **100%**。因此"150% 基线"必须由用户手动切换后重测，不能沿用旧假设。

## 2. 逐项状态

| # | 验收项 | 状态 | 证据 |
|---|---|---|---|
| 11 | 以 Windows 虚拟桌面物理像素作为内部坐标协议候选 | **PARTIAL** | 100% 下成立（见 12/16/17）；>100% 未验证 |
| 12 | 判定 uiohook x/y 的坐标空间 | **NOT TESTED（>100%）** | 100% 下 uiohook x/y == 目标 == GetPhysicalCursorPos，无法区分逻辑/物理（二者重合）|
| 13 | 对比 uiohook / GetCursorPos / GetPhysicalCursorPos / EnumDisplayMonitors / GetSystemMetrics / Electron screen | **PARTIAL** | 前五者已比对（12 目标点全等，delta 0）；Electron screen API 未测（无 Electron 进程）|
| 14 | 记录各进程/线程 DPI Awareness Context | **PARTIAL** | geo PM v1(2)、PowerShell UNAWARE(0)、node 不可读；Electron 未测 |
| 15 | 区分可见显示器 / 虚拟适配器 / 实际虚拟桌面范围 | **PASS** | 虚拟桌面 = 两可见显示器并集；远程显示虚拟适配器不在枚举列表 |
| 16 | SendInput 绝对坐标归一化、VIRTUALDESK、边界、四角、跨屏 | **PASS（100%）** | 12 目标点（两屏四角 + 虚拟边缘 + 中心 + 跨屏 1920/2600/1000）全部精确落点，delta 全 0 |
| 17 | 坐标误差 ≤ 1px（物理像素） | **PASS（100%）** | 随机往返 60 点：meanErr=0、maxErr=0 |
| 18 | 不用单一全局缩放比例 | **PASS（设计）** | coord.mjs 用 `VIRTUALDESK` 归一化到虚拟桌面范围，无全局 scale 常量；混合 DPI 方案留给实验决定 |
| 19 | 提交其他缩放/混合 DPI/负坐标的人工操作方案 | 待办（A 阶段完成后提交）| 见 §4 |

## 3. 关键实测数据

- 12 个目标点 `[0,0]、[1919,0]、[0,1079]、[1919,1079]、[1920,0]、[3839,0]、[1920,1079]、[3839,1079]、[960,540]、[2880,540]、[2600,300]、[1000,800]`：
  每一个 `uiohook x/y`、`GetCursorPos`、`GetPhysicalCursorPos` 与目标**完全相同**（delta 0/0）。
  `target=[0,0]` 时 hook 无事件（位置未变化时 uiohook 不派发 MOUSE_MOVE），属正常。
- 越界/负坐标：`[-50,-50]`、`[-2000,0]` → 归一化钳到 `[0,0]`；`[3900,1200]`、`[5000,5000]` → 钳到 `[3839,1079]`（偏差 -61/-121、-1161/-3921）。**SendInput 不会报错**，只会落到边界 → 回放层必须自己做范围校验并在录制/回放时记录越界。
- `SendInput` 的 `dx` 归一化公式（VIRTUALDESK）：`dx = round((x - vx) * 65535 / (vw - 1))`，64 位运算下 0 误差（60 点往返）。
- 坐标空间的判定条件（供 150% 复测）：当 scale≠100% 时，若 `uiohook x == GetCursorPos`（逻辑）而 `GetPhysicalCursorPos == x*1.5`，则 uiohook 是**逻辑坐标**；反之若 uiohook == physical，则为物理坐标。当前 100% 下二者不可区分 → 无法提前写死缩放公式（符合用户要求 12）。

## 4. 待人工（B 阶段，需用户手动调整显示设置）

1. 先把主显示器切到 **150%**（保留第二屏 100%），重跑 `coord.mjs`，观察 uiohook/GetCursorPos/GetPhysicalCursorPos 三者关系 → 判定坐标空间。
2. 混合 DPI 场景：主屏 150% + 副屏 100%，测跨屏移动、四角、边界 ±1px。
3. 负坐标场景：把副屏移到主屏左侧，形成 x<0 的虚拟桌面，复测归一化/钳制。
4. 其他缩放：125%、175% 各一轮（同命令，改完显示设置后重跑）。
5. Electron `screen` API 对比：需要启动一个最小 Electron 进程读取 `screen.getAllDisplays()`（A 阶段未测，B 阶段补）。

## 5. 结论

- 100% 缩放下：**uiohook 采集坐标、Win32 物理坐标、SendInput 绝对坐标三者一致，误差 0px**；虚拟桌面范围与显示器枚举一致；越界需自校验。
- 但 **uiohook 的坐标空间语义（逻辑 vs 物理）在 >100% 下仍未验证**——这是坐标映射的关键未知，必须靠 B 阶段人工切换缩放才能定论。当前环境不是 150%，不满足原计划的基线假设。
