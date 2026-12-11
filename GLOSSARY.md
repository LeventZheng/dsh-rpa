# dsh-rpa

DSH 插件，把「人工键鼠操作」变成可保存、可手动回放、也可被 Agent 调用的工作流。上下文只覆盖插件自身：录制、回放、工作流管理。

## Language

### 核心对象

**Workflow（工作流）**:
一次录制会话产出的完整产物：命名、可回放的键鼠与窗口操作序列、及其元数据。
_Avoid_: 宏、脚本、任务、流程

**Recording Session（录制会话）**:
从开始录制到停止之间的过程，一个会话产出一个工作流。
_Avoid_: 录像、抓取

**Raw Event Stream（原始事件流）**:
录制会话产出的、带相对时间戳的底层输入事件与窗口切换记录，尚未聚合成语义步骤。
_Avoid_: 步骤序列、动作列表

**Recording Granularity（录制粒度）**:
记录输入的详细程度。MVP 定为「原始事件级」：记录每一次按键/移动/点击与窗口切换时刻，不记录控件级语义（控件名、角色、路径）。
_Avoid_: 采样率

### 运行时

**Replay（回放）**:
把工作流中的事件按时间戳重新注入系统的过程。
_Avoid_: 执行、播放、运行

**Manual Replay（手动回放）**:
由人通过 dock UI 或全局快捷键触发的回放。
_Avoid_: 人工执行

**Agent Replay（Agent 调用回放）**:
由 DSH Agent 通过工具调用触发的回放，与手动回放走同一服务入口。
_Avoid_: 自动执行

**Live Status（实时状态）**:
dock UI 上展示的插件当前状态：空闲、录制中、回放中、已中止、错误。
_Avoid_: 进度条

### 安全

**Window Guard（窗口校验）**:
回放开始前与每个窗口切换点，比对当前前台窗口和录制时记录是否一致；不一致则中止回放。
_Avoid_: 焦点检查、前置条件

**Abort（紧急停止）**:
在录制或回放进行中，由用户（全局快捷键）或系统（超时、校验失败）立即终止当前操作，与正常结束区分。
_Avoid_: 取消（「取消」留给用户主动放弃尚未开始的回放）

**Cross-application Replay（跨应用回放）**:
工作流允许跨越多个应用窗口，回放按录制时记录的切换顺序还原；只要求忠实重放，不做跨应用流程编排。
_Avoid_: 多应用自动化、编排

**Safety Release（安全释放）**:
录制或回放被中止时，把本次注入中仍处于按下状态的鼠标键与按键全部释放，避免系统残留按住状态。
_Avoid_: 清理、复位

### 共存

**External Activity（外部自动化活动）**:
由 dsh-rpa 以外的工具（如 dsh-pilot）向系统注入输入的行为。
_Avoid_: 干扰、别的操作

**Activity Confidence（活动判定置信度）**:
外部活动检测的三态：**已确认活动**（有直接证据表明正在执行任务）、**疑似活动**（仅加载/空闲信号，无法证明在跑任务）、**未知**（探测失败或降级）。
_Avoid_: 在跑、没在跑（二元判断不允许）

**Strict Mode（严格模式）**:
检测结果为「已确认」或「疑似」时拒绝开始录制/回放的用户可选项；默认关闭，默认只提示。
_Avoid_: 安全模式

**Task Lock（任务互斥锁）**:
dsh-rpa 内部同一时刻只允许一个录制或一个回放；录制与回放互斥，回放之间互斥。
_Avoid_: 队列、并发控制

### 触发与生命周期

**Record Toggle（录制开关）**:
`Ctrl+Alt+R` 单键切换开始/停止录制；同一键在录制中按下即为停止。
_Avoid_: 录制按钮

**Emergency Stop（紧急停止）**:
`Ctrl+Alt+X` 全局快捷键，录制与回放都适用；由用户触发的立即终止。
_Avoid_: 取消（系统侧中止路径仍叫 Abort）

**Record Draft（录制草稿）**:
紧急停止录制后保留的已采集数据，状态为 `draft`，必须出现在工作流列表中可命名保存或删除。
_Avoid_: 临时文件、缓存

**Host Service（RPA 服务）**:
唯一的业务实现入口；快捷键、Dock UI、Agent Tool 都只是薄壳，共用同一状态机与任务锁。
_Avoid_: 核心模块、引擎层

**Record Consent（录制授权）**:
录制只能由用户显式触发并伴随可见状态指示；Agent 调用录制工具须先获得用户确认，不得静默后台录制。
_Avoid_: 权限、授权弹窗

### 存储与标识

**Workflow ID（工作流 ID）**:
创建时生成、永不变的 UUID；重命名、移动目录、改文件都不改变它。Agent 与工具只用它引用工作流。
_Avoid_: 文件名、路径、序号

**Workflow Name（工作流名称）**:
给人看的显示名，可重命名；与 ID 无关。同名保存自动追加 `-2`、`-3`。
_Avoid_: 标题

**Storage Root（存储根）**:
工作流目录，默认取系统 Documents 下的 `dsh-rpa/workflows`，可由 `workflowsDir` 覆盖。
_Avoid_: 数据目录、库

**Plugin Config（插件配置）**:
由 DSH 配置机制管理的设置（快捷键、`strictMode`、`workflowsDir`）；与工作流数据分离，不随工作流文件走。
_Avoid_: 设置文件、profile 配置

### 数据协议

**Standardized Event（标准化事件）**:
dsh-rpa 自有协议里的一条事件（按下/释放/移动/滚轮/窗口切换），与具体录制引擎的实现结构无关。
_Avoid_: 原始事件、uiohook 事件

**Event Stream（事件流）**:
工作流的唯一持久化内容：按稳定顺序排列的标准化事件序列（MVP 不持久化步骤层）。
_Avoid_: 操作序列、动作列表

**Monotonic Timeline（单调时间轴）**:
事件时间戳来自单调时钟、以相对首事件的毫秒数表示；回放按统一时间轴调度，不依赖墙钟。
_Avoid_: 时间戳、绝对时间

**Window Snapshot（窗口快照）**:
窗口切换事件里携带的校验依据：进程、可执行路径、类名、矩形、标题等多个字段，不单靠标题或 HWND。
_Avoid_: 窗口信息、截图

**Preflight Check（基础安全校验）**:
每次回放必做的四项检查：目标窗口、屏幕布局、注入权限、工作流数据有效性。与「用户授权」相互独立，strict 只能加严不能跳过。
_Avoid_: 前置条件、检查清单

**Replay Authorization（回放授权）**:
回放的授权来源：UI 点按钮（视为授权）或 Agent 调用（须用户确认）。授权之后仍要过 Preflight。
_Avoid_: 确认框、许可

**Replay Result（回放结果）**:
四态：`completed`（预定事件已回放）/ `cancelled`（用户或系统中止）/ `failed`（注入失败或异常）/ `rejected`（前置校验未通过）。`completed` 不代表业务目标达成。
_Avoid_: 成功、失败

### 文本与敏感信息

**Text Input Event（文本输入事件）**:
事件流里表示「一段已提交文本」的事件（通常来自 IME 或粘贴）；回放走文本注入而非逐键重放。
_Avoid_: 粘贴事件、字符串事件

**Manual Input Event（人工输入事件）**:
事件流里表示「此处需要人输入或确认」的事件，用 `reason` 区分场景（`password` 密码输入、`privacy-pause` 隐私暂停、`unreliable-text` 文本无法可靠回放等）；所有场景共用同一套暂停、提示、确认与恢复机制，确认前持锁并重新校验目标窗口。
_Avoid_: 密码占位、人工操作占位、确认弹窗

**Privacy Pause（隐私暂停）**:
录制中由用户主动触发的「停止采集」区间；恢复后生成 `reason=privacy-pause` 的 Manual Input Event。
_Avoid_: 暂停录制、屏蔽

**Clipboard Guard（剪贴板保护）**:
文本注入前后对系统剪贴板的备份与安全恢复，避免破坏用户内容或覆盖他人新写入。
_Avoid_: 剪贴板操作、临时粘贴

### 控制面

**Control Surface（控制面）**:
Dock、悬浮胶囊、托盘三者；都只读 Host Service 状态并调其接口，不持有自己的业务状态机。
_Avoid_: 界面、前端

**HUD Capsule（悬浮胶囊）**:
屏幕角落的无边框置顶小窗，显示运行状态（录制/暂停/等待/倒计时/回放/等待人工输入）并提供停止与暂停按钮。
_Avoid_: 浮窗、小工具

**Control-event Filter（控制事件过滤）**:
只过滤「插件自身控制面」上的操作（胶囊、托盘菜单、Dock 控制按钮），不排除整个 DSH 应用的输入。
_Avoid_: 屏蔽 DSH、全局排除

### 任务

**Task ID（任务 ID）**:
标识一次录制或回放任务；与 Workflow ID（资产）分离。`rpa_abort` 等工具按它定位，过期/伪造的 taskId 不得影响当前任务。
_Avoid_: 任务号、runId

**Async Task（异步任务）**:
工具只负责受理并返回 `taskId` 与当前状态，任务由 Host Service 在后台推进；Agent 会话结束不中止已授权任务。
_Avoid_: 后台线程、后台进程

**Authorization Binding（授权绑定）**:
一次授权只对「这个 taskId + 这份工作流内容」有效；工作流在确认后变化则授权失效，须重新获取。
_Avoid_: 复用授权、记住确认

**Runtime State（运行时状态）**:
插件/Host 当前在干什么，单实例唯一，由 Host Service 的状态机管理（idle / pending-confirmation / recording / replaying / …）。
_Avoid_: 任务状态、插件状态码

**Task Result（任务结果）**:
一次录制/回放任务怎么结束的：completed / cancelled / failed / rejected / interrupted。
_Avoid_: 任务状态（与 Runtime State 混淆）

**Workflow Status（工作流状态）**:
落盘在工作流文件里的资产性质：draft / saved / interrupted-draft。
_Avoid_: 草稿状态、文件状态

**Interrupted Draft（中断草稿）**:
进程崩溃或强杀后从临时 JSONL 恢复出的草稿；永久保留、不自动续录、不可直接回放，完整性校验通过后才能保存为正式工作流。
_Avoid_: 崩溃草稿、残稿

**Watchdog（看门狗）**:
独立于回放主流程的监控组件，负责在回放崩溃时释放已注入的键鼠状态；它是「不盲目释放用户真实按键」的兜底手段，不是任务调度器。
_Avoid_: 守护进程、监工

**Terminal（终止态）**:
任务结束路径的集合，不是单个状态；资源清理与任务锁释放完成后 Runtime State 回到 idle。
_Avoid_: 结束状态、完成态

### 采集栈

**Capture Adapter（采集适配器）**:
隔离 `uiohook-napi` 的边界层；上游原始事件类型只在这里出现，绝不外泄为持久化协议或业务接口。
_Avoid_: hook 层、底层

**Normalizer（标准化层）**:
把原始输入变成自身协议事件的组合体（键盘标准化、坐标映射、控制事件过滤、敏感过滤、IME 文本采集），不是单一类。
_Avoid_: 大 Normalizer、转换器

**KeyboardNormalizer（键盘标准化）**:
把物理键事件转成字符/键语义；转换失败保留原始 `scanCode/vk/flags`，不猜字符、不丢键。
_Avoid_: 字符转换器

**Coordinate Mapper（坐标映射）**:
采集与回放**共用**的坐标系转换（像素 ↔ DIPs ↔ 虚拟桌面 ↔ SendInput 归一化）。
_Avoid_: 坐标工具、clicker

**IME Text（IME 文本）**:
输入法**已提交**的文本，作为文本事件进入事件流；与物理按键事件并存，不互相替代。
_Avoid_: 输入字符、中文键

**Physical Event（物理事件）**:
带扫描码/虚拟键码/标志位的真实按键事件；即使字符转换失败也必须保留。
_Avoid_: 原始事件（易与上游 hook 事件混淆）

### 回放

**Replay Timeline（回放时间轴）**:
以回放起始时刻为原点、按事件相对时间戳计算的**绝对**计划时刻表；不按实际执行时间累加。
_Avoid_: 计时器、步进

**Scheduling Lag（调度滞后）**:
事件实际注入时刻与计划时刻之差；P95 15ms 为初值、200ms 为中止阈值，均待 POC 复核。
_Avoid_: 延迟、卡顿

**Injected Input State（注入状态）**:
本任务**成功注入且尚未释放**的键与按钮集合（含左右修饰键）；安全释放的唯一依据，任务结束即清理、不持久化。
_Avoid_: 按键记录、键盘状态

**Safe Release（安全释放）**:
按 Injected Input State 只释放自己注入且仍按下的键/按钮；无法确认时明确报告未解决，不谎称成功。
_Avoid_: 清空按键、复位键盘

**Injection Conflict（注入冲突）**:
回放期间出现外部（物理）输入与注入交叠；MVP 的处理是**中止并释放**，不是合并。
_Avoid_: 输入抢占

### 架构

**Host Service（宿主服务）**:
插件内唯一的状态与任务所有者：装配引擎、持任务锁、跑状态机、做授权校验、对外暴露工具与 UI 接口；所有入口都必须经过它。
_Avoid_: 主进程服务、后台服务

**Core（核心层）**:
不依赖 DSH/Electron 的引擎代码（协议、状态机、存储、采集、回放、执行、平台封装），可脱离 DSH 单测。
_Avoid_: 引擎包、业务层

**Surfaces（表面层）**:
用户可见的界面集合 = Dock（client 插件）+ HUD（独立悬浮窗口）+ 托盘；都不直接访问引擎与文件系统。
_Avoid_: UI 层

**HUD（悬浮胶囊）**:
浮在其它应用之上、DSH 最小化仍可见的独立透明置顶窗口，用于录制/回放状态与控制；与 Dock 是同一套状态的两个视图。
_Avoid_: 悬浮窗、overlay、胶囊（与 Dock 混用）

**ExecutionUnit（执行单元）**:
承载回放/录制执行的独立单元（Worker Thread 或子进程）；只暴露启动、命令、状态通知、取消、异常、释放六项能力。
_Avoid_: 工作线程、后台任务框架

**Contracts（契约层）**:
跨层共享的命令、状态快照、通信类型与 DTO；只放契约，不放业务实现，也不放敏感原始事件流。
_Avoid_: 公共工具库、shared 杂物

### 代码来源

**Standalone（独立插件）**:
dsh-rpa 不依赖任何其他第三方插件的安装或运行时存在即可完整工作。
_Avoid_: 内置、捆绑

**Vendored Scripts（副本脚本）**:
从上游复制进本仓库、纳入自有版本管理并可修改的第三方源码；只放在 `scripts/vendor/`，带来源版本与改动记录。
_Avoid_: 第三方依赖、submodule

**Upstream（上游）**:
副本脚本的来源项目（dsh-pilot）。它的仓库与已安装包都只读；升级是人工比对后的新决策。
_Avoid_: 原项目、官方

**PATCHES（改动记录）**:
`scripts/vendor/PATCHES.md`：逐文件记录对副本脚本做了什么修改、为什么、对应哪次上游版本。
_Avoid_: diff 文件
