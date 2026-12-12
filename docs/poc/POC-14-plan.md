# POC-14 实验方案：坐标映射、DPI Awareness 与混合显示器

- **状态**: 方案待批准（W2，2026-12-12）
- **归属**: ADR-0012（CoordinateMapper）、ADR-0006（事件协议）；共享：POC-10（回放前置校验）
- **目标**: 证明「录制与回放共用同一 CoordinateMapper」后，在真实 Windows 多显示器 / 混合 DPI / 负坐标环境下，点击落点误差在既定阈值内；并确认 uiohook 坐标与 Windows 物理像素的真实关系。
- **不写正式业务代码**: 实验程序放 `poc/poc-14/`，结论回写 `docs/poc/POC-14-result.md` 与 ADR-0012。

## 0. prototype skill 的应用方式

- **LOGIC 分支**：核心是「坐标换算模型 + 边界行为」能不能对上真实系统，不是 UI。
- 按用户授权放宽「零持久化」：允许写实验脚本、断言、证据 JSON；不写生产模块。
- 代码放 `poc/poc-14/`，文件头标注 `EXPERIMENT — throwaway`。

## 1. 本机实际环境（2026-12-12 只读探测，作为方案基线）

| 项 | 实测值 |
| --- | --- |
| OS | Windows 11 build 26200 |
| 可见显示器（WinForms） | `\\.\DISPLAY35`（主屏，0,0，1920×1080）、`\\.\DISPLAY36`（1920,0，1920×1080） |
| 显示适配器 | RTX 4070 Ti（1920×1080@60）、ToDesk Virtual Display（1920×1080@60）、GameViewer Virtual Display（1920×1200@144） |
| 当前缩放（注册表 AppliedDPI） | 144 → 150% |

- **注意**：可见显示器与适配器列表不一致（虚拟显示器多），因此「每个物理显示器各自的有效 DPI」必须用 `GetDpiForMonitor(MDT_EFFECTIVE_DPI)` 实测，不能用注册表单一值推断。
- 本机目前**没有**天然覆盖：100%、125%、175%、200%、副屏在左侧（负坐标）、三屏以上。这些配置需用户手动调整显示设置（**未经批准不做**），否则标 NOT TESTED。

## 2. 要回答的问题（对应验收项 + 用户补充点）

| # | 问题 | 判定 |
| --- | --- | --- |
| Q1 | 各运行环境（Node / Electron-as-Node / Electron 主进程 / DSH Host / PowerShell）的实际 DPI Awareness 是什么？ | 逐个记录枚举值 |
| Q2 | 100% / 125% / 150% / 200% 缩放下，单点点击偏差？ | 各 ≤ 2px |
| Q3 | 多显示器混合 DPI（如 100% + 150%）跨屏边界两侧点击偏差？ | 每侧 5 次全部 ≤ 2px |
| Q4 | 负坐标（副屏在主屏左侧）录制与回放是否一致、越界判定是否正确？ | 坐标一致、拒绝越界 |
| Q5 | 虚拟桌面范围与 `SendInput` 归一化坐标边界（0 / 65535）是否越界/翻转？ | 四角点击正确 |
| Q6 | uiohook 报告的 x/y 与 Windows 物理像素坐标的实际关系？ | 给出公式或换算表，误差 ≤ 1px |
| Q7 | `SendInput` 绝对坐标转换公式与边界精度（含右下角）？ | 边界 ±1px，无 off-by-one |
| Q8 | 100 次「物理像素 → 归一化 → 回读物理像素」往返累积误差？ | ≤ 1px，无单向漂移 |
| Q9 | 录制中改缩放能否检测并明确中止/标记？ | 能检测，不静默产出错位工作流 |
| Q10 | 回放前分辨率/布局变化能否被前置校验拒绝？ | 明确拒绝（与 POC-10 共享判定） |
| Q11 | 「MVP 不承诺跨分辨率自适应回放」的边界说明？ | 用户可见文档化 |

用户补充点已并入：各运行时 DPI Awareness（Q1）、100/125/150/200（Q2）、多显示器混合 DPI/负坐标/虚拟桌面（Q3–Q5）、uiohook 坐标与物理像素关系（Q6）、SendInput 绝对坐标与边界精度（Q7/Q8）、既定验收目标（≤2px / 往返 ≤1px）、本机无法提供的配置标 NOT TESTED。

## 3. 环境与隔离

- 运行时矩阵：A=Node 26.14.0；B=Electron 44.7.0-as-Node；C=真实 Electron 主进程（NOT TESTED，POC-16 #6 未解）；D=PowerShell 5.1（作参考）；E=DSH Host（NOT TESTED）。
- 采集：`uiohook-napi`（POC-09 已验证的 ABI 组合）。
- 注入：`poc/poc-09/inject.exe`（SendInput 绝对移动）。
- 坐标读取：`geo.exe`（C#，**PerMonitorV2 清单编译**，csc 4.0.30319），提供 `GetPhysicalCursorPos`、`EnumDisplayMonitors`、`GetDpiForMonitor`、`GetDpiForWindow`、`GetAwarenessFromDpiAwarenessContext`。
- 不改系统显示设置；不改缩放；不碰真实 DSH profile。

## 4. 测量方法（逐项）

### Q1 DPI Awareness

- 对每个运行时调用 `GetProcessDpiAwareness`（Win8.1+）/ `GetThreadDpiAwarenessContext` + `GetAwarenessFromDpiAwarenessContext`（Win10 1607+）。
- 记录：枚举值（UNAWARE / SYSTEM / PER_MONITOR_AWARE / PER_MONITOR_AWARE_V2）、是否受虚拟化影响、`GetDpiForSystem`、`GetDpiForWindow`（有窗口时）。
- 通过标准：五个运行时各一行，**已知会有差异**（Node 无清单通常 unaware，Electron 有清单通常 PerMonitorV2），差异本身就是要证明的结论。

### Q2 单屏缩放

- 在当前 150% 下先做基线：录制点击 10 次、回放 10 次，比较注入后 `GetPhysicalCursorPos` 与目标点。
- 100% / 125% / 175% / 200% 需用户手动改缩放 → **PENDING-USER**；每档记录：显示器有效 DPI、`Screen.Bounds`、`GetDpiForMonitor`、10 次点击偏差。
- 通过标准：每档偏差 ≤ 2px（绝对值，不算平均）。

### Q3 混合 DPI 多显示器

- 每屏各设不同缩放（100% + 150%）→ 需用户改设置（PENDING-USER）。
- 跨屏边界两侧各 5 次点击（距边界 5px、20px 各 5 次）。
- 通过标准：全部 ≤ 2px；坐标不被二次缩放（典型错误：把物理像素当 DIP 再乘缩放）。

### Q4 负坐标

- 副屏位于主屏左侧（X<0）→ 需用户改布局（PENDING-USER）。
- 录制/回放同一组点；检查 `SendInput` 归一化在负原点的偏移计算；越界点（虚拟桌面外）必须被拒绝，不注入。
- 通过标准：正负坐标一致；越界拒绝有明确错误。

### Q5 虚拟桌面边界

- 三屏或双屏拼接的四角（含最左负 X、最右 X+W-1、最上负 Y、最下 Y+H-1）各点 3 次。
- 通过标准：0/65535 归一化边界不翻转、不越界；落点误差 ≤ 2px。

### Q6 uiohook 坐标 vs 物理像素

- 用 `inject.exe` 把光标移到已知物理点（由 PerMonitorV2 的 `GetPhysicalCursorPos` 读出为准），同时 uiohook 采集 `x,y`。
- 覆盖：主屏中心、副屏中心、跨屏边界两侧、负坐标（若可测）、150% 与 100% 屏各一组。
- 判定：建立映射关系（预期为直接等于物理像素；若为虚拟化后的 DIP，则误差随 DPI 变化）。**这是本 POC 的核心未知项**，结论决定 CoordinateMapper 是否需要在采集侧反缩放。

### Q7 SendInput 绝对坐标

- 公式：`nx = round((x - vx) * 65535 / (vw - 1))`，`ny = round((y - vy) * 65535 / (vh - 1))`（`vx,vy,vw,vh` 为虚拟桌面物理边界）。
- 测：四角、中心、每边中点；回读 `GetPhysicalCursorPos` 与目标比较。
- 通过标准：|偏差| ≤ 1px；右下角不发生截断（65535 → 正确映射到 vw-1）。

### Q8 往返误差

- 100 个随机点（覆盖全虚拟桌面，含负坐标分区），每个点：「像素 → 归一化 → SendInput → 回读像素」。
- 通过标准：单点误差 ≤ 1px；100 次后均值不漂移（比较前 10 次与后 10 次均值差 ≤ 0.5px）。

### Q9 录制中改缩放

- 录制中（用户手动改缩放，PENDING-USER）检测 `WM_DISPLAYCHANGE` 或轮询显示器 DPI/边界变化。
- 通过标准：检测到变化后明确中止录制并标记「布局已变」，已录数据保留；不产出可回放的错位工作流。

### Q10 回放前置校验

- 不改真实回放（POC-10 负责）：本 POC 只验证「比较录制时快照与当前快照」的 API 可行性（显示器数、每屏 bounds、每屏 DPI、缩放）。
- 判定：能给出稳定快照与差异描述；POC-10 直接复用。

### Q11 文档化

- 在 `docs/poc/POC-14-result.md` 写「MVP 不承诺跨分辨率自适应回放」的边界说明，供用户文档引用。

## 5. 执行阶段

- **阶段 A（无需额外授权）**：Q1、Q2 的 150% 基线、Q6、Q7、Q8、Q10、Q11。
- **阶段 B（需用户配合）**：Q2 其余缩放、Q3、Q4、Q5、Q9——需要用户在 Windows 设置里手动改缩放/布局，改完告知；每档前后各跑一次完整测量并记录 Run ID。用户改完可恢复原设置（由用户操作）。
- 阶段 B 若用户不配合/环境不支持：该项标 NOT TESTED，不得以模拟（改 API 返回值、伪造 DPI）替代。

## 6. 判定与产出

- `docs/poc/POC-14-result.md`：Q1–Q11 逐项结论 + 每档缩放/布局的偏差表 + `CoordinateMapper` 公式与边界条件 + 快照结构草案。
- 回写 ADR-0012：坐标基准（物理像素/虚拟桌面）、uiohook 换算、SendInput 转换、DPI 变更检测、前置校验快照字段。
- 失败处理按 POC-PLAN §5：混合 DPI 失败 → 限「单屏 100%/125%，跨屏标实验性」，**需用户批准**，不自行降级。

## 7. 明确不做

- 不做回放引擎（POC-15）、不做提权跨会话回放（POC-10）。
- 不改系统缩放/分辨率/排列（一律由用户手动操作）。
- 不写生产模块；不对真实 DSH profile 做改动。

## 8. 需要的授权与配合

1. 阶段 B：用户手动切 100/125/175/200%、混合 DPI、负坐标布局（每档约 3 分钟测量），改完允许恢复。
2. 录制中改缩放（Q9）需用户在录制进行时操作一次。
3. 注入仅用于把光标移到已知点，不点击真实业务窗口。
