# dsh-rpa 架构方案对比：独立插件 / Fork pilot / 提取底层模块

> 调研对象：DSH Desktop `0.2.2-rc.5`（Electron `44.7.0` / Node `24.21.0`），本机 profile 插件生态；候选依赖 `@momasiku/dsh-pilot@0.7.7`、`uiohook-napi@1.5.5`。
> 本文只做对比与推荐，**不做最终架构决策**；同类结论的取证细节见 `deepseek-harness.md`、`dsh-pilot.md`、`input-recording.md`。
> 标注约定：**✅ 已确认**（本机源码行号或官方文档原文）／**🟡 推测**／**🔬 需 POC**。
> 路径前缀：`$CLI` = `D:\Software\resources\app.asar\dsh\node_modules\@deepseek-ai`；`$PROFILE` = `C:\Users\leo\.dsh\profiles\desktop`；`$PILOT` = `$PROFILE\node_modules\@momasiku\dsh-pilot`。

---

## 0 结论速览

| 方案 | 一句话 | 满足「精确间隔 / 按下释放 / 拖拽 / 中途停止」 | 不与 pilot 冲突 | 开发成本 | 推荐度 |
| --- | --- | --- | --- | --- | --- |
| A 独立插件直接依赖 pilot | 走 spawn 其 PS1 worker 或假 ctx 截获工具定义 | 🟠 只有「中途停止」达标（检查点级），另三项受限 | ✅ | 低 | ★★☆☆☆ |
| B Fork pilot 叠加录制 | 改 pilot 源码补齐执行层 | ✅ 可做到 | ❌ 工具重名 | 高 | ★★☆☆☆ |
| C 提取底层执行模块 | vendor pilot 的 PS1 执行脚本（MIT），自写封装 | ✅ 可做到 | ✅ | 中 | ★★★★☆ |
| **C+D 混合（推荐）** | **C1 vendor 执行脚本 + uiohook 采集 + 自写 SendInput 回放** | ✅ | ✅ | 中 | ★★★★★ |

一句话：**「直接依赖 pilot」在能力层面天花板明显**——它不提供可复用的服务边界，注入层缺 down/up、拖拽轨迹固定、动作间隔硬编码；「中途停止」虽有四层机制但是检查点级而非即时。能复用的是它那 8 个自包含的 PowerShell 脚本（核心 6 个，MIT），而录制层必须另起炉灶（uiohook-napi 或自写钩子）。

---

## 1 决定对比结论的七条前置事实

| 编号 | 事实 | 证据 | 置信度 | 对选型的影响 |
| --- | --- | --- | --- | --- |
| F1 | **pilot 没有对外服务边界**：全包无 `ctx.provide`，`export { Config, apply, inject, name, pruneAbsent, windowInfoOf }`，导出里没有执行函数；执行器是模块私有的 `actionWorker` 单例 | `$PILOT\lib\index.js:2023`；`actionWorker` 定义 `$PILOT\lib\index.js:473` | ✅ | 「另一个插件直接调用 pilot 执行能力」**不存在官方入口**，只能 spawn 子进程或假 ctx |
| F2 | pilot 注入层 = `mouse_event` / `keybd_event` / `SetCursorPos`（P/Invoke），**无 `SendInput`**；`action` 协议里没有独立的 mouseDown/Up、keyDown/Up；拖拽固定 24 步 × 18ms；动作内保持间隔（click 45ms、双击 70ms、移动后 80ms、松开后 90ms）全部硬编码不可配 | `$PILOT\lib\scripts\_dsh-win32.ps1:20-23,79-89`；`_dsh-action.ps1:98-117,306-365` | ✅ | 用户要的「按键按下/释放分离、可配精确间隔、任意拖拽时长」在 pilot 能力内**做不出**；`mouse_event` 是历史 API，UIPI/提权场景更脆弱 |
| F2b | pilot **支持中途停止**，四层机制：Esc 热键（`RegisterHotKey` 0x1B）→ cancel 文件 → 各检查点抛 `cancelled`；工具 `exec.signal` abort；`timeoutMs`(20s) 超时 kill；`stopOnError` 逐批中断。但**非即时**：只在检查点生效，动作内部不可打断 | `_dsh-overlay.ps1:112,429`；`_dsh-action.ps1:598-612`；`index.js:1420-1458,157-169,387-442` | ✅ | 「中途停止」这一项 pilot 达标，A 方案不必自研；但 20s 超时 + 检查点粒度对长流程不够 |
| F3 | pilot **完全没有录制能力**：包内 grep `SetWindowsHookEx`/`WH_*_LL`/`GetAsyncKeyState`/`WM_INPUT`/`uiohook` 零命中；`_dsh-capture` 是截屏 | `$PILOT\lib\scripts\_dsh-capture.ps1:210`（`CopyFromScreen`） | ✅ | 录制层无论如何都要新写 |
| F4 | pilot 是**打包产物**：`lib\index.js` 86KB 单文件 bundle，无 TS 源；真正可移植的资产是 8 个自包含 PS1（核心 5 个 8–33KB，另 3 个 1.9–3.7KB 薄入口）与 worker 的 base64 JSON 行协议 | `$PILOT\lib\index.js` 文件大小；`desktop-worker.ps1:7-16` | ✅ | Fork 要改的是压缩后的 bundle，成本高；而 PS1 可原样复用 |
| F5 | DSH 侧的正确扩展点：Host 插件导出 `apply(ctx, config)`，注册 `ctx.tools.register(definition, { when? })`，工具 `output` 必填；UI 薄壳经 `ctx.remote.commands.execute()` 回调 Host service（官方「同一操作只实现一次」要求）；跨插件调用可用 `ctx.tools.execute(ToolBatchInput)`（`agent` 可省） | `$CLI\dsh-tools\src\index.ts:375-377`（`execute` 委托 `selectExecutor(input.agent)`）；`$DOC\user-actions.md`；`$CLI\dsh-tools\src\index.ts:128` | ✅（F5 前三条）；🟡（无 agent 时能否触达别的 agent 私有工具） | dsh-rpa 自身能力应做成 Service，工具与 UI 都只是薄壳 |
| F6 | pilot 的 `inject` 声明了它依赖的宿主服务，但**不提供**任何服务；DSH 内置 `dsh-cua-bundle` 只支持 macOS，Windows 上的桌面工具全部来自 pilot | `$PILOT\lib\index.js:55`（"Services this plugin registers against."）；`deepseek-harness.md` §桌面自动化归属 | ✅ | 不能指望换一个内置 bundle 兜底；Windows 上要么用 pilot 子进程，要么自写 |

### 1.1 由此推出的关键判断

1. **「复用 pilot」的真实含义**不是 import 一个类，而是复用它的 PS1 执行脚本与 worker 协议 → 这天然落到方案 C。
2. **A 方案的隐性成本**：spawn 私有 worker 意味着把 `desktop-worker.ps1` 的行协议当 API 用；pilot 任一内部改动都会破坏 dsh-rpa，而 pilot 无版本契约、单文件 bundle，diff 困难。
3. **B 方案与用户约束冲突**：用户明确「不修改现有开源项目」。fork 后改源码属于「在副本上改」，是否越界需用户拍板（见 §4）。
4. **任何方案都必须新增原生/低层能力**：录制要么 `uiohook-napi`（MIT、N-API prebuild），要么自写 `SetWindowsHookEx`（C#/PS）；回放要补齐 `SendInput` 语义。

---

## 2 方案 A：独立开发 dsh-rpa 插件，直接依赖 dsh-pilot

### 2.1 做法
- dsh-rpa 作为独立 bundle 安装，`inject: ['tools']`，导出 `apply(ctx, config)`，自身注册 Service（如 `rpa`）+ 5 个工具（录制开始/停止/回放/列表/状态）。
- 执行层两种接法：
  - **A1 子进程接法（唯一确定可行）**：直接 `spawn powershell -File $PILOT\lib\scripts\desktop-worker.ps1`，按 base64 JSON 行协议发 `action` 批次，拿 stdout 结果。协议已逆向：每行一个 base64 JSON 对象（`desktop-worker.ps1:7-16`）。✅
  - **A2 假 ctx 接法（未验证）**：`import { apply } from '@momasiku/dsh-pilot'`，用伪造 `ctx` 调 `apply`，从 `ctx.tools.register` 截获 3 个工具定义后自行调用其 `execute`。🟡 未实跑；且这些定义内部仍走私有 `actionWorker`，等于绕过它的生命周期管理。

### 2.2 评价

| 维度 | 结论 | 依据 |
| --- | --- | --- |
| 开发成本 | **低**：录制层除外，执行层 1–2 天可接通 | 协议简单、脚本即插即用 |
| 技术可行性 | **受限可行**：能跑，但能力被 pilot 上限锁死 | F2 |
| 维护成本 | **中高**：依赖未文档化私有协议；pilot 升级无契约 | F1、F4 |
| 兼容性 | **好**：不 fork、不改上游，与用户现有 pilot 并存 | — |
| 扩展性 | **差**：加不了 down/up、拖拽轨迹、分步取消、更长超时、遮挡窗口截图 | F2；`timeoutMs` 20s 上限（`dsh-pilot.md`） |
| 需求覆盖 | **一半达标**：「中途停止」✅（四层机制，检查点级）；「精确操作间隔」🟠（只能调 `wait` 动作与 `stepSettleMs`，动作内 45/70/80/90/18ms 硬编码）；「按下/释放分离」❌；「拖拽时长/轨迹」❌（固定 24×18ms） | F2、F2b |

### 2.3 结论
适合做**一周内可用的最小验证**，但不能作为终态：它把用户明确要求的四项执行语义里，「中途停止」算达标，但「按下/释放分离」「可配精确间隔」「任意拖拽」三项判死或打折。若选 A，必须显式接受「回放能力 = pilot 能力」这一上限。

---

## 3 方案 B：Fork dsh-pilot，在其上增加录制与工作流管理

### 3.1 做法
- fork → 在 `lib/index.js`（bundle）里加 `ctx.provide('desktop', …)`、导出 `runAction`、加录制工具、把注入层换成 `SendInput`、协议加 `down/up`、拖拽改为可配置贝塞尔、截屏加 `PrintWindow`。
- 同时接管 UI：录制按钮、工作流列表。

### 3.2 评价

| 维度 | 结论 | 依据 |
| --- | --- | --- |
| 开发成本 | **高**：要改 86KB 压缩 bundle 的编排层；或把 bundle 反解重写 | F4 |
| 技术可行性 | **可行但逆向重**：PS1 层好改（源码），JS 编排层是产物 | F4 |
| 维护成本 | **高**：自持 fork，与上游永久 diverged；上游修 bug 无法直接合入 | — |
| 兼容性 | **差**：与用户已装的 pilot 工具 **同名**（`desktop_control`/`desktop_sequence`/`screen_view`），DSH 对重名工具的裁决行为未验证 🔬，最坏情况覆盖用户现有工作流 | `dsh-pilot.md` §3 |
| 扩展性 | **最好**：完全掌控执行层与协议，可加任意动作语义 | — |
| 约束冲突 | 与用户「不修改现有开源项目」直接冲突（除非用户认可 fork 场景） | 用户 m00738 |

### 3.3 结论
能力上限最高，但成本、冲突面、约束冲突三项都最差。**不建议**，除非后续发现 pilot 的某个模块无法用 PS1 复刻（目前未发现这种模块——F3 表明录制它根本没有，执行层全部在 PS1 里）。

---

## 4 方案 C：提取 pilot 底层执行模块，作为 dsh-rpa 的内部依赖

### 4.1 现实拆解
「提取模块」在 pilot 上只有一个真实现：**PS1 脚本本身就是模块**。`_dsh-win32.ps1`（P/Invoke 声明）、`_dsh-action.ps1`（动作语义）、`_dsh-capture.ps1`（截屏）、`_dsh-uia.ps1`（UIA/密码框）、`_dsh-overlay.ps1`（遮罩/热键）、`desktop-worker.ps1`（常驻 + 行协议）都是自包含的、无第三方依赖的源码文件，MIT 许可，可直接 vendor 进 `dsh-rpa\scripts\` 并保留版权声明。

由此分两支：

- **C1（vendor 脚本 + 自写封装）**：拷贝上述 PS1 到本仓库，写自己的 Node/PowerShell 封装层调用它们；按需 patch 副本（如把 `mouse_event` 换成 `SendInput`、加 `down/up` 动作）。不 import pilot 包，不依赖其 npm 版本。
- **C2（只借鉴，自写执行层）**：以 PS1 为参考实现，重写一份精简执行器（SendInput + 轮询 + 取消令牌）。代码归自己，风格统一，但要多花 2–3 天。

### 4.2 评价

| 维度 | C1 | C2 |
| --- | --- | --- |
| 开发成本 | 中（2–3 天，脚本可用） | 中高（4–6 天） |
| 技术可行性 | ✅ 脚本自包含 | ✅ |
| 维护成本 | 中：vendored 副本不自动跟随上游，但 PS1 接口稳定、可自行修 | 中：全自有代码，但需自己承担 Win32 细节 bug |
| 兼容性 | **好**：不与 pilot 工具重名；可与之共装（需处理「全局钩子 + 其 Esc 热键」叠加 🔬） | 同 |
| 扩展性 | **好**：可自由加 `SendInput`、down/up、拖拽插值、取消、日志 | 最好 |
| 许可 | MIT，保留 `LICENSE` 与文件头声明即可 ✅ | 无第三方代码 |
| 对上游影响 | 零（用户约束满足） | 零 |

### 4.3 结论
**C1 是「复用 pilot 现有能力」与「不修改上游」的最佳交点**；C2 是它成本更高、更干净的备选。二者都不锁定 pilot 版本。

---

## 5 三方案横向对比

### 5.1 评分（1–5，越高越好）

| 维度 | 权重 | A 直接依赖 | B Fork | C1 vendor | C2 自写 |
| --- | --- | --- | --- | --- | --- |
| 需求覆盖（四项执行语义） | 30% | 2.5 | 5 | 5 | 5 |
| 开发成本（反向计分） | 20% | 5 | 1 | 4 | 3 |
| 技术可行性 | 15% | 3 | 3 | 5 | 5 |
| 维护成本（反向计分） | 15% | 3 | 2 | 4 | 4 |
| 兼容性（与 pilot 共存） | 10% | 5 | 1 | 5 | 5 |
| 扩展性 | 10% | 2 | 5 | 5 | 5 |
| **加权分** | | **3.35** | **3.05** | **4.65** | **4.45** |

### 5.2 非评分维度的决定性差异

1. **A 的「隐性耦合」不可控**：它依赖的 worker 协议没有版本号、没有文档；pilot 一次重排脚本目录就断。
2. **B 的「同名工具」是真冲突风险**：DSH 侧重名注册行为未验证（🔬 Q7），而用户当前工作流已依赖 pilot 的三件套。
3. **C 的「vendored 副本」是可审计的耦合**：代码就在本仓库，diff 可见，出问题能自己修；这是与 A 的本质区别。

---

## 6 推荐（供用户确认，非决策）

### 6.1 推荐组合：C1 骨架 + 录制层新增 + 自写回放语义

```
dsh-rpa（DSH bundle）
├─ Host service  rpa（.dsh-rpa/ 工作流存储、状态机、事件）
│   ├─ 录制：uiohook-napi（采集 raw 事件）＋ PS1 语义补全（窗口标题/密码框/坐标归一化）
│   ├─ 回放：vendor 的 _dsh-win32.ps1 改造版（SendInput + down/up + 精确 sleep + 取消令牌）
│   └─ 存储：JSON（schema 自带版本号；附件目录存窗口快照）
├─ Tools（薄壳）：rpa_record_start / rpa_record_stop / rpa_play / rpa_list / rpa_status
└─ Client UI（薄壳）：composer dock 录制按钮 + 工作流列表 + 实时状态（ctx.slots）
```

### 6.2 理由（三条，按重要性）
1. **唯一能同时满足四条执行语义的路线**：`SendInput` 支持 down/up 分离与绝对坐标归一化，鼠标/键盘支持可配时间轴（精确间隔），拖拽轨迹可插值，取消令牌支持中途停止——A 方案只能拿到最后一项。
2. **复用真实存在的资产而不耦合私有协议**：PS1 脚本是源码级、MIT、自包含；vendor 后既省掉 Win32 细节，又能在本仓库内 patch。
3. **与 DSH 的扩展模型同构**：能力做成 Service，工具与 UI 都只是薄壳（官方 `user-actions.md` 要求），因此 Agent 调用、UI 按钮、CLI 复用同一实现，不会出现两套逻辑。

### 6.3 与三方案的关系
推荐并不是第四个「全新方案」，而是 **C1 为骨架、A 的「直接复用」只保留到脚本层、B 的能力进到 patch 层**。

### 6.4 不推荐项
- 不推荐 A 作为终态（能力天花板 + 私有协议耦合）。
- 不推荐 B（成本最高、冲突最大、触碰用户「不改开源项目」约束）。

---

## 7 需要用户拍板的问题（见 `summary.md` §4 详表）

1. 「不修改开源项目」是否允许 **fork 后修改自己的副本**（B 方案的前提）？
2. 是否要求与已装 pilot **共存**（若否，可考虑接管其工具名，简化 UI 与热键）？
3. 录制触发方式：全局热键（F8 类）／DSH UI 按钮／两者都要？
4. 工作流存储位置：`~/.dsh-rpa/`（用户级）还是仓库内 `.dsh-rpa/`（项目级）？
5. 是否需要「录制时屏蔽 pilot 的 Esc 热键」以免双钩子冲突？
