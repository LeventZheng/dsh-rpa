# 采集栈分层：Capture Adapter + Normalizer 拆分，坐标与键盘归一化各归其位，不 fork 上游

- **Status**: accepted
- **Date**: 2026-12-12
- **来源**: grill-with-docs 第 12 轮（用户 m01092）
- **关联**: ADR-0006（事件协议）、ADR-0008（文本与敏感）、POC-03、POC-09、POC-13、POC-14

## 事实核实（用户要求重新核对，避免把不同层混为一谈）

| 层 | 是什么 | 核实依据 |
| --- | --- | --- |
| `uiohook-napi@1.5.5` | npm 包，TypeScript 源码 + C/C++ N-API 绑定，内嵌 `libuiohook` 作为 git submodule（`@ f259ff3`）并随包发布预编译 `.node`；构建用 `node-gyp-build` + `prebuildify --napi`，**不是 Go、不是 cgo** | npm registry 元数据：`license: MIT`、`dependencies.node-gyp-build`、`scripts.prebuild = prebuildify --napi`、`gypfile: true`；仓库 README 自述 “N-API C-bindings for libuiohook” |
| `libuiohook` | C 库，跨平台用户态键鼠钩子；**本 fork 的原生层** | 上游源码头注释 |
| `dsh-pilot` | JS 插件（`lib/index.js`）+ PowerShell P/Invoke 脚本（`_dsh-win32.ps1` 等）；**不依赖 libuiohook，也没有全局键盘钩子**，Esc 热键是它自己的机制 | 仓库源码直读（`docs/research/01-pilot-analysis.md`） |

**许可证分层结论（必须单独确认，不能沿用 npm 包上的 MIT）**：

- `uiohook-napi` 自身代码：MIT（npm `license` 字段 + 仓库 LICENSE）。
- `libuiohook`：上游**源码头注释**写的是 LGPL-3.0-or-later（"GNU Lesser General Public License ... version 3"），但多个发行版打包元数据把它标成 GPL-3.0（Solus、nixpkgs、repology 均为 GPL-3.0 类）。**两者义务完全不同**，必须在分发前按 pinned commit 的 `COPYING` 实文确认。
- 若按 LGPL-3.0：随插件分发预编译 `.node` 需附许可证文本与第三方声明，并满足「可替换/可重链接」义务；若按 GPL-3.0：整个插件分发要重新评估（MVP 阶段这是**发布阻塞项**，不是可选项）。
- **eval 注入路径的出处**尚未核实到「哪一层」，不在文档中当既定事实；POC-13 与代码复核时确认（候选：`uiohook-napi` 的注入 API vs pilot 的 PS1 实现）。

## 决定

1. 底座：`uiohook-napi@1.5.5`，**锁精确版本 + 提交 lockfile**；升级必须先跑完相关 POC 与回归。
2. **不 fork** 上游，不维护 native 构建链，不重写 Win32 Hook；仅在 POC 证明「核心录制/安全过滤/坐标精度」不可满足时才重新评估。
3. **Capture Adapter 隔离**：uiohook-napi 的原始事件类型只在 Adapter 内部出现；**禁止**作为持久化协议或业务层公共接口。
4. **Normalizer 职责分离**，逻辑上拆成五个协作件，禁止变成一个什么都干的大类：
   - `KeyboardNormalizer`（物理事件 → 字符/键语义）
   - `CoordinateMapper`（屏幕坐标 ↔ DIP/虚拟桌面）
   - `ControlEventFilter`（过滤插件自身控制面操作）
   - `SensitiveFilter`（密码框/敏感内容判定）
   - `ImeTextCollector`（中文/IME 已提交文本采集）
5. `ToUnicodeEx` **仅**是键盘字符转换的候选技术；**不得**当成「获取中文 IME 最终提交文本」的方案——中文文本仍走 ADR-0008 的文本采集（UIA 候选），由 POC-03 验证。
6. **不默认**用 `GetKeyboardLayout(0)`；优先验证 `GetForegroundWindow` → `GetWindowThreadProcessId` → `GetKeyboardLayout(threadId)`（前台窗口所属线程的布局）。
7. POC-13 必须覆盖：Shift、Caps Lock、AltGr、左右修饰键、布局切换、Dead Key、组合字符，以及 `ToUnicodeEx` **对键盘转换状态的潜在副作用**（不能污染后续按键）。
8. **保留物理事件必要信息**（`scanCode` / `vkCode` / `flags` / 按下释放 / 修饰位）；字符转换失败时**不得丢弃原始有效按键事件**，也**不得静默生成错误字符**。
9. `CoordinateMapper` 独立抽象，**采集标准化层与回放引擎共用**，不允许两处各写一套坐标转换。
10. POC-14 验证：不同 DPI、多显示器混合 DPI、负坐标、虚拟桌面、`SendInput` 坐标转换；**MVP 不承诺任意分辨率之间自适应回放**。
11. 回放继续用**独立 SendInput 实现**，不依赖 uiohook-napi 的注入能力。
12. 所有持久化事件必须在 `ControlEventFilter` 与 `SensitiveFilter` **之后**写入 JSONL / 标准 JSON；字符转换**不得绕过**敏感保护。
13. 不 vendor npm 依赖源码，但锁定版本与完整性信息（lockfile + integrity）；**真实 DSH Electron 中的 native 模块加载、ABI 兼容性、插件打包分发能力必须 POC 验证**（Electron 44 = Node 24 ABI，见 POC-01 类环境项）。
14. POC-13 与 POC-03（IME/敏感）、POC-09（采集性能）**共享验收场景**，避免重复造测试；POC-14 与 POC-10（回放安全）共享坐标/窗口场景。

## 管道顺序（固定）

```
uiohook 原始事件
  → Capture Adapter（类型隔离、批量、时间戳）
  → KeyboardNormalizer（字符/键语义，失败保留原始字段）
  → CoordinateMapper（统一到虚拟桌面坐标）
  → ControlEventFilter（插件自身控制面）
  → SensitiveFilter（密码框/敏感）
  → JSONL 追加写（临时）→ 标准 JSON（正式）
```

## 后果

- `Normalizer` 不是一个类，而是五个件的组合；模块边界在 C1 架构里必须体现（见后续架构决策）。
- 因为「字符转换失败也要保留按键」，持久化协议必须允许 `char` 缺失但有 `scanCode/vk` 的事件——这会影响回放侧：只能按物理键回放，不能假设字符。
- 因为 libuiohook 的许可证尚未定论，**发布前必须完成许可证核实与第三方声明**；若为 GPL-3.0，MVP 的发布方式需要重新设计（可能只能自用，不公开分发二进制）。
- 因为不改上游，中文文本能力的上限由 POC-03 决定，而不是由「换个 hook 库」决定。

## POC 验证回写（A 阶段，2026-12-12）

> 技术事实回写，不改变产品决策。详见 `docs/poc/POC-13-result.md`、`docs/poc/POC-14-result.md`。

1. **事件字段**：Windows 上 `uiohook-napi@1.5.5` 的按键事件只有 `type/time/altKey/ctrlKey/metaKey/shiftKey/keycode`；`rawcode`（VK）在 C 侧存在但**未导出到 JS**，`scanCode/mask` 不存在。→ 正常化表不能依赖 VK；协议里的「物理键身份」以 keycode 为准。
2. **keycode 语义**：`keycode` = libuiohook 的 `VC_*` 常量（`keycode_to_scancode()` 取表第一列，`input_helper.c:293`），**不是 Windows 扫描码**。且上游编码不自洽：`VC_HOME/END/INSERT/DELETE/PAGE_UP/CONTROL_R = 0x0Exx`，`VC_LEFT/UP/RIGHT/DOWN = 0xE0xx`。→ 正常化层必须同时接受两种前缀，并维护显式映射表（含媒体键/OEM 键）。
3. **修饰键**：Down/Up 配对用 keycode 配对与 Shift/Ctrl/Alt 状态无关；Shift↓A↓Shift↑A↑ 场景 39/39 配对、0 未配对（A 阶段实测）。
4. **ToUnicodeEx**：`wFlags bit2 (0x4)` 在本机 zh-CN 布局下对 53 键的输出与 `flags=0` **逐字节相同**，无死键/状态变化；仍需在前台线程布局（HKL）下调用，`VK_DIVIDE` 需去 `E0` 前缀。
5. **性能口径**：纯映射函数 p99 3.8–16.9µs（n=10000）不能代表完整采集链路；链路指标以 POC-09 的 42.9µs/事件为准，两者分开记录。
6. **坐标（POC-14 A）**：混合 DPI 实测（主屏 150% / 副屏 100%）下 **uiohook 的 x/y 是物理像素**，与 PM-aware 进程的 `GetCursorPos`/`GetPhysicalCursorPos` 及 SendInput 物理目标三者一致，12 个目标点 0px 误差、60 点随机往返 0px；uiohook 坐标**无需按屏缩放**，可直接作为内部坐标基准（ADR-0006 Coord 协议维持「物理像素」）。反向证据：DPI-unaware 进程里 `GetCursorPos` **和** `GetPhysicalCursorPos` 都被虚拟化成逻辑坐标（150% 屏 960,540 → 640,360），只有 PM-aware 进程能读到物理值；`SetProcessDpiAwarenessContext(-4)` 返回 false → 不宣称 PerMonitorV2 生效。逻辑坐标仅用于展示/窗口几何，换算必须逐显示器取 scale（同一虚拟桌面内 1.5 与 1.0 并存，全局比例公式不成立）。
7. **注入安全**：注入 `LWIN` 会抢前台（本次实测导致 55/78 事件落在非测试窗口）。→ 回放/实验默认**禁止注入 Win/系统键**，除非有专门白名单 + 前台守卫。

### 补充（2026-12-12）：远程会话会污染高频采集验收

首轮长按测试经 **ToDesk 远程会话**进行，观测到 ≈312ms 事件量化、应用层与钩子同时丢事件；重连（会话流畅）后同装置复测：TextBox 收到 49×a+21×b，钩子记录 49×A down + 21×B down，**逐类型完全一致**；长按 A 1.77s 稳定记录 40 次重复 down。结论：丢事件来自远程输入通道，**不是 libuiohook / 本机钩子缺陷**。

**验收门**：采集层高频/重复键能力必须在**物理本机会话**（或明确的低延迟通道）下验收，证据中记录会话方式；远程控制会话下的丢键结果不得用于判定采集层 FAIL。详见 `docs/poc/POC-13-result.md` §7。

### 补充（2026-12-12）：负坐标与归一化取整

副屏置于主屏左侧（虚拟桌面原点 (-1920,-52)）时：`SendInput` 的 `MOUSEEVENTF_ABSOLUTE|VIRTUALDESK` 以虚拟桌面原点归一化，负坐标可精确摆放；uiohook 原样上报负值。极端边界点存在 **≤1px 取整误差**（1/65535 归一化），验收口径为"不超过 1px"而非"恒为 0"。多显示器错位造成的**显示空洞**坐标会被 OS 钳位，且 uiohook 与 `GetPhysicalCursorPos` 会不一致；**回放前必须检测并拒绝**这类目标（错误码 `target-outside-displays`），**不得静默钳位**到其他显示器。

**DIP 换算口径**：只能按**每台显示器各自的原点与缩放**换算（`dip = (phys - mon.physOrigin) / mon.scale + mon.dipOrigin`），原点取自 `EnumDisplayMonitors` 的 `rcMonitor` 与 Electron `screen.getAllDisplays().bounds` 的逐屏对应；全局统一比例在混合 DPI 下已证错误。
