# 调研总结：dsh-rpa 技术可行性 · 推荐方案 · 风险 · POC 计划

> 调研对象：本机实际安装的 DSH Desktop `0.2.2-rc.5`（Electron `44.7.0` / Node `24.21.0` / Chrome `152`）、`@momasiku/dsh-pilot@0.7.7`、上游 `uiohook-napi@1.5.5`。
> 取证口径：只读本机源码/类型定义与官方仓库原文；所有关键结论附 `文件:行号` 或链接。
> 标注：**✅ 已确认** ／ **🟡 推测** ／ **🔬 需 POC**。全部链接访问日期 2026-12-11。
> 配套文档：[`deepseek-harness.md`](./deepseek-harness.md)、[`dsh-pilot.md`](./dsh-pilot.md)、[`input-recording.md`](./input-recording.md)、[`architecture-comparison.md`](./architecture-comparison.md)。

---

## 0 一句话结论

**技术可行，但不能把 dsh-pilot 当作可直接调用的执行服务**：pilot 没有对外服务边界（无 `ctx.provide`、导出无执行函数），注入层缺 `SendInput`、缺 down/up、动作间隔硬编码、拖拽固定 24×18ms；「中途停止」虽有四层机制但是检查点级而非即时；它完全没有录制能力。**能复用的是它那 8 个 MIT 的 PowerShell 执行脚本（核心 6 个）**，录制层必须另起（推荐 `uiohook-napi` 采集 + PowerShell/C# 语义与回放），最终以 **C1 混合路线**落地（vendor 脚本 + 自写封装 + DSH Host service + 薄壳工具/UI）。四个 🔬 必须先用 POC 拍死：Electron 内加载 `.node`、`stop()` 后重启、中文 IME 的 `vkCode`、150% 缩放 + 负坐标的 1px 一致性。

---

## 1 技术可行性结论（按模块）

| 模块 | 可行性 | 关键依据 | 前置条件 |
| --- | --- | --- | --- |
| 键鼠**事件录制** | 🟡 有条件可行 | `uiohook-napi@1.5.5` 有 win32-x64 **N-API prebuild**（`prebuildify --napi`，install 只查 prebuild 不编译，目标机无需 VS 工具链）；MIT | 🔬 宿主 Electron 内 `require` `.node` 能否成功（POC-1） |
| 录制**字符/中文** | 🟡 需绕路 | Windows 上 `keychar` 恒 `CHAR_UNDEFINED`（`input_hook.c:221,263`）；JS 侧只有 `keycode/rawcode/keychar`（`uiohook.h:88-95`），无 flags；`keycode` 是 `VC_*` 扫描码编码 | 中文走剪贴板注入（`input-recording.md` §6）；🔬 IME 激活时 `vkCode` 是否为 `VK_PROCESSKEY`（POC-3） |
| 录制**坐标一致性** | 🟡 需设计 | 宿主主进程 per-monitor DPI aware（awareness=2）；本机两屏 96dpi、无负坐标（`(0,0)-(3840,1080)`） | `SendInput` 绝对坐标 0..65535 + `MOUSEEVENTF_VIRTUALDESK` + 保存布局快照；🔬 150% 缩放/负坐标（POC-4） |
| 工作流**本地存储** | ✅ 可行 | 纯文件 I/O，无宿主依赖；参考 pilot 的 `.dsh-pilot/` 目录约定（仓库级） | 定 schema 与版本号、原子写、并发锁 |
| **手动回放** | ✅ 可行（自写） | pilot 的 `SendInput` 式注入在 PS1 层可直接改造（`_dsh-win32.ps1:20-23` 现为 `mouse_event`/`keybd_event`） | 替换为 `SendInput` 以支持 down/up 分离、精确间隔、拖拽插值、取消令牌 |
| **Agent 调用工作流** | ✅ 可行 | Host 插件 `export function apply(ctx, config)` + `ctx.tools.register(definition, { when? }): () => void`（`$CLI\dsh-tools\src\index.ts:128`）；工具 `output` 必填 `{schema, render, presentationMeta?}`；pod 内工具名 `run_code` 被禁用 | 正确声明 `inject: ['tools']`；工具只做薄壳 |
| **插件互调（不经 LLM）** | ✅ 可行（对本插件自身工具） | `ctx.tools.execute(ToolBatchInput)`（`dsh-tools\src\index.ts:375-377`）`agent` 可省；🟡 对「别的 agent 私有工具」可达性未验证 | POC-6 顺带验证 |
| **UI 扩展（录制按钮/列表/状态）** | 🟡 有条件可行 | slot service 名为 `slots`（`dsh-client-ui-renderer/src/client/registry.ts:159`）；声明 `dsh.client.platform: 'web'` + `./client` + `external`；官方要求 UI 经 `ctx.remote.commands.execute()` 回 Host service | 🔬 `conversation.composer.dock` 在两种外壳下的实际渲染（POC-6） |
| **复用 pilot 能力** | 🟡 仅脚本层 | pilot 无 `ctx.provide`、导出无执行函数、`actionWorker` 私有单例（`$PILOT\lib\index.js:473,2023`）；8 个 PS1 自包含（核心 5 个 8–33KB）、MIT | vendor 脚本（保留版权）；不 import 包 |
| **与已装 pilot 共存** | 🟡 需验证 | 双方都会装全局键鼠钩子/热键（pilot overlay 注册 Esc，`_dsh-overlay.ps1:429`） | POC-5：双钩子 + Esc 热键叠加行为 |
| **许可合规** | ✅ 基本可行 | pilot MIT；`uiohook-napi` npm 与仓库 LICENSE 均 MIT（`unpkg.com/uiohook-napi@1.5.5/LICENSE`）；🟡 其 C 源派生自 libuiohook（上游为 GPL 系），二进制分发建议法务口径确认 | 保留 LICENSE/文件头；记录 vendor 来源与版本 |

---

## 2 推荐方案

### 2.1 方案名
**C1 混合路线**：vendor pilot 的 PS1 执行脚本 + `uiohook-napi` 采集 + 自写 `SendInput` 回放 + DSH Host service/工具/Client UI 薄壳。

### 2.2 结构

```
dsh-rpa（DSH bundle，MIT）
├─ index.js                  Host 插件入口：export function apply(ctx, config) → 注册 service `rpa` + 5 个工具
├─ service/rpa.js            核心：状态机（idle/recording/playing）· 工作流 CRUD · 事件订阅 · 取消令牌
├─ recorder/                 uiohook 事件采集 → 语义补全（窗口标题/密码框/DPI 归一化）→ JSON
├─ player/                   回放：SendInput 批 + 精确 sleep + 可中断 + 失败点快照
├─ scripts/                  vendored PS1（_dsh-win32/_dsh-action/_dsh-capture/_dsh-uia/desktop-worker，MIT 声明）
├─ workflows/                工作流 JSON（schema `dsh-rpa/workflow@1`）
├─ locale/{en,zh}.json        工具描述与 UI 文案
└─ client/                   UI 薄壳（composer dock：录制按钮 + 列表 + 状态）
```

### 2.3 三个理由
1. **满足用户四条硬需求**：精确间隔（自写 sleep/时间轴）、按下/释放分离（`SendInput` 的 KEYDOWN/KEYUP）、任意拖拽（插值 + 可配时长）、中途停止（取消令牌 + 逐步检查）。
2. **复用真实资产、不耦合私有协议**：PS1 是源码级自包含文件，vendor 后可审计可 patch；对比 A 方案 spawn 私有 worker 的「协议即 API」风险。
3. **与 DSH 扩展模型同构**：Service 承载能力，工具/UI 只是薄壳（官方 `user-actions.md` 明确要求），保证 Agent 调用、UI 点击、脚本调用同一实现。

### 2.4 明确不选
- **不选 A 为终态**：能力被 pilot 锁死（缺 down/up、固定拖拽、20s 批超时、遮挡窗口截不到）。
- **不选 B（fork）**：bundle 无 TS 源、与已装 pilot 工具同名、触碰「不修改开源项目」约束。

---

## 3 技术风险登记

| # | 风险 | 影响 | 概率 | 缓解 / 验证 |
| --- | --- | --- | --- | --- |
| R1 | **Electron 内加载 uiohook `.node` 失败**（ABI/preload/asar 路径） | 录制路线整体不可行，需回退自写 C# 钩子 | 中 | POC-1；回退方案：`SetWindowsHookEx` 放 PS1 子进程，事件经行协议回传（成本 +2 天） |
| R2 | `stop()` 后无法重启（上游 #57/#67 有 `start()` 假成功） | 每次录制需重启宿主，不可接受 | 中 | POC-2；缓解：录制器常驻单例 + 状态机自检 + 失败即重建进程 |
| R3 | **中文 IME** 语义丢失（`VK_PROCESSKEY`、拼音被录） | 回放打出拼音而非汉字 | 高 | POC-3；缓解：录制时对 IME 态标记「需剪贴板注入」，回放前用剪贴板写入再 Ctrl+V |
| R4 | **DPI/多屏坐标偏移** | 回放点错位，可能点到错误窗口（危险） | 中 | POC-4；回放前校验目标窗口矩形与快照一致，不一致则中止 |
| R5 | 与 pilot 双钩子/热键冲突（Esc、全局钩子） | 录制误停或 pilot 遮罩异常 | 中 | POC-5；缓解：可配置禁用冲突热键、录制期提示 |
| R6 | **回放注入到用户正在用的应用** | 真实破坏性（本次调研前的冒烟测试已踩过） | 高 | 硬性护栏：回放前校验「首个动作坐标落在录制时窗口矩形内」且窗口标题匹配，否则拒绝；默认 dry-run 预览 |
| R7 | 敏感信息被录入工作流（密码、密钥） | 泄露到磁盘/仓库 | 中 | 录制时用 UIA `IsPasswordProperty` 判定密码框 → 该段按键不落盘只记「密码令牌」；工作流目录 `.gitignore` |
| R8 | 录制/回放阻塞宿主主进程（同步 PS 调用或长 sleep） | UI 卡顿、工具超时 | 中 | 全部走异步子进程 + `timeoutMs` 显式声明；状态机不阻塞事件循环 |
| R9 | 主进程崩溃/退出时钩子未卸载 | 全局键鼠卡顿 | 低 | `process.on('exit'/'SIGINT')` + 子进程 watchdog 强制 kill |
| R10 | `uiohook-napi` 上游 GPL 系 C 源的许可口径 | 分发合规 | 低 | 记录来源与版本；必要时改为自写 C# 钩子（POC-1 的回退路径同时规避） |
| R11 | DSH 工具重名（若未来与 pilot 撞名） | 工具被覆盖 | 低 | 统一 `rpa_` 前缀 ✅ |
| R12 | 宿主升级（Electron/DSH 小版本）改变 `.node` ABI 或 slot 名 | 插件失效 | 中 | 版本声明 `engines.dsh`；CI 在宿主升级后跑 POC-1 冒烟 |

---

## 4 待确认问题（需用户或宿主维护者回答）

| # | 问题 | 谁能答 | 不答的后果 |
| --- | --- | --- | --- |
| Q1 | 「不修改现有开源项目」是否允许 fork 后修改自己的副本？（决定 B 是否出局） | 用户 | 无法排除 B 方案，架构对比留悬 |
| Q2 | 是否必须与已装的 `@momasiku/dsh-pilot` **共存**？ | 用户 | UI/热键设计需按最严格假设做 |
| Q3 | 录制触发方式：全局热键（如 F8/F9）、DSH UI 按钮，还是两者都要？ | 用户 | 影响 Host/Client 分工与 POC-5 |
| Q4 | 工作流存储位置：`~/.dsh-rpa/`（用户级，跨项目）还是仓库内 `.dsh-rpa/`（项目级）？ | 用户 | schema 与 `.gitignore` 决策 |
| Q5 | 是否需要「跨应用工作流」还是只允许「录制窗口 + 同应用」？ | 用户 | 决定回放护栏强度（R6）与安全边界 |
| Q6 | 回放前的安全确认：默认 dry-run / 默认直接执行 / 每次弹确认？ | 用户 | 直接关系 R6 的实现形态 |
| Q7 | DSH 对两个 bundle 注册**同名工具**的裁决规则（报错/后者覆盖/前者保留） | DSH 维护者或 POC | 兼容性结论无法闭环 |
| Q8 | 无 `agent` 的 `ctx.tools.execute` 能否触达在别的 agent 上下文注册的私有工具？ | DSH 维护者或 POC-6 | 影响「复用 pilot 工具定义」这条 A2 路线是否成立 |
| Q9 | `conversation.composer.dock` 在 Desktop 外壳与本机 Web 外壳下的实际渲染与可交互性 | POC-6 | UI 方案可能退回「只有工具、无按钮」 |
| Q10 | `engines.dsh` 的合法取值范围与宿主升级兼容策略 | DSH 维护者 | 插件发布时的版本声明只能保守猜 |

---

## 5 POC 验证计划

> 顺序即优先级：P0 组决定「录制路线是否成立」，任何一项失败都要在写业务代码前改路线。预计总工时 2.5–3.5 人日。

### P0-1 Electron 主进程加载 `uiohook-napi` 🔬（0.5 天，最高优先级）
- **目的**：证明 DSH 宿主进程内能 `require('uiohook-napi')` 并起钩子。
- **最小实验**：在 `$PROFILE` 下 `npm i uiohook-napi@1.5.5`（或从 asar 外临时目录），用 `ELECTRON_RUN_AS_NODE=1 & "D:\Software\DeepSeek Harness.exe" -e "require('uiohook-napi')"` 验证 ABI；再用一个 Host 插件 `apply` 内 `import` 一次，`start()` 后按 3 次键看是否收到事件、`stop()` 退出。
- **验收**：宿主正常启动、事件计数 = 按键次数、退出后无残留钩子、无 `NODE_MODULE_VERSION` 错误。
- **失败回退**：`SetWindowsHookEx` 放 PS1/C# 子进程，行协议回传（成本 +2 天）。

### P0-2 `stop()` → `start()` 重复启停 🔬（0.5 天）
- **目的**：录制按钮要能反复点。
- **实验**：循环 20 次 `start(); sleep 300ms; stop()`，记录失败次数与错误码（对照上游 #57/#67）。
- **验收**：20/20 成功，或明确失败模式与可接受的进程重建方案（每次 stop 后重建子进程的上限 < 300ms）。

### P0-3 中文 IME 语义 🔬（0.5 天）
- **目的**：确定 IME 激活时钩子看到的 `vkCode` 与是否录到拼音。
- **实验**：微软拼音开启，依次输入 `你好`、`abc`、`123`，记录 `keycode/rawcode/keychar` 序列。
- **验收**：能区分「IME 组合态」与「直接键」；给出回放策略（剪贴板注入 vs 逐键）的判定规则。

### P0-4 150% 缩放 + 负坐标录放一致性 🔬（0.5 天）
- **目的**：锁死坐标管线。
- **实验**：系统缩放改 150%，副屏置于左侧（负坐标），录制「点窗口四角 → 拖拽」→ 回放 → 逐点比对像素误差。
- **验收**：四角与拖拽端点误差 ≤ 1px；给出归一化公式与布局快照字段清单。

### P0-5 与 pilot 共存 🔬（0.25 天）
- **目的**：确认双钩子/热键不打架。
- **实验**：启用 pilot（Esc 热键、overlay）+ 本机 POC 钩子，同按 Esc/F8，观察谁响应、是否有卡顿。
- **验收**：给出热键分配表（录制/停止/取消）与冲突规避配置项。

### P0-6 UI 与工具互调 🔬（0.5 天，可与 P0-1 并行）
- **目的**：验证 `ctx.slots` 在 composer dock 的渲染，与 `ctx.tools.execute` 无 agent 调用自身工具。
- **实验**：最小 Client 插件注册一个按钮（点击 → `ctx.remote.commands.execute('rpa.ping')`）；工具侧注册 `rpa_ping` 并用 `ctx.tools.execute({ calls: [{ name: 'rpa_ping', arguments: {} }] })` 调一次。
- **验收**：按钮可见可点、Host 收到命令、工具互调返回结构化结果；记录 Desktop/Web 两种外壳差异。

### P1-1 回放语义原型 🔬（0.5 天，P0-1 通过后）
- **目的**：证明 `SendInput` + down/up + 精确间隔 + 拖拽插值 + 取消令牌可跑通。
- **实验**：PS1 原型脚本，回放一段「按住 Shift 拖拽 + 100ms 间隔点击 ×5 + 中途 Ctrl+C 取消」。
- **验收**：每次回放 Timing 误差 < 15ms；取消后 200ms 内停止注入。

---

## 6 交付物清单

| 文件 | 行数 | 内容 |
| --- | --- | --- |
| `docs/research/deepseek-harness.md` | 256 | 插件机制：目录/入口/生命周期/工具注册/插件通信/UI 扩展，全部带本机源码行号 |
| `docs/research/dsh-pilot.md` | 370 | 源码结构、注入实现、3 工具接口、能力矩阵（含「中途停止」四层机制）、录制能力判定（无） |
| `docs/research/input-recording.md` | 377 | uiohook-napi 与 Win32 钩子对比、IME/DPI/多屏、启停与资源释放、推荐混合路线 |
| `docs/research/architecture-comparison.md` | 132 | 三方案（A/B/C）做法、成本、可行性、维护、兼容、扩展对比 + 加权评分 + 推荐 |
| `docs/research/summary.md` | 163 | 本文件：可行性、推荐、风险、待确认、POC 计划 |

---

## 7 下一步

**按用户要求：调研到此为止，不进入开发阶段。**

等待用户确认三件事后，才可进入 POC 阶段：
1. 推荐路线（C1 混合）是否接受；
2. Q1–Q6 的业务口径（尤其 Q5「是否允许跨应用工作流」与 Q6「回放前确认方式」）；
3. 是否先做 P0 组 POC（2.5 天）再决定是否动业务代码。

用户确认前**不写正式业务代码、不安装依赖、不修改任何开源项目**。
