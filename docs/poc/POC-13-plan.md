# POC-13 实验方案：键盘标准化、键码映射与字符转换正确性

- **状态**: 方案待批准（W2，2026-12-12）
- **归属**: ADR-0012（采集栈分层）、ADR-0006（事件协议）；共享：POC-03（IME/敏感）、POC-09（性能基线）
- **目标**: 证明「不 fork 上游 + 自写 KeyboardNormalizer」能在真实 Windows 上做到：物理事件不丢、键码映射可解释、字符转换不吞字、不造假字符、`ToUnicodeEx` 不污染布局状态。
- **不写正式业务代码**: 只写一次性实验程序与断言；结论回写 `docs/poc/POC-13-result.md` 与 ADR-0012。

## 0. prototype skill 的应用方式

本 POC 回答的是「状态模型/逻辑是否站得住」而不是 UI 长什么样 → 走 **LOGIC 分支**，但按用户授权（m01296 #3、m01970）放宽「零持久化/不写测试」：允许写实验性持久化、断言、故障注入与最小接口，**不写生产模块**。

- 实验代码放 `poc/poc-13/`，文件头统一标注 `EXPERIMENT — throwaway, not production`。
- 每次实验输出一份带 Run ID 的 JSON 证据（规则见 `docs/poc/POC-PLAN.md` §8）。
- 结论只沉淀到 `docs/poc/POC-13-result.md` 与 ADR-0012，**代码不进 src/**。

## 1. 要回答的问题（对应验收项 + 用户补充点）

| # | 问题 | 判定 |
| --- | --- | --- |
| Q1 | uiohook 原始字段能否映射到 Windows 键码三元组（VK / scanCode / extended）？ | 映射表完整率 100%，无歧义项单列 |
| Q2 | 左右修饰键（Shift/Ctrl/Alt/Win 各左右）能否区分？ | 能区分，或证明不可区分且协议显式允许 |
| Q3 | 扩展键（方向键、Home/End/PgUp/PgDn、小键盘 Enter、右 Ctrl/Alt、PrintScreen）能否正确标注？ | 逐键通过 |
| Q4 | 长按产生的自动重复事件如何表现？会不会丢事件或与「按下未释放」混淆？ | 重复可识别、不丢；给出建模建议 |
| Q5 | Shift / Caps Lock / Num Lock 状态能否在事件上如实记录？ | 状态位与物理状态一致 |
| Q6 | 前台窗口**所属线程**的 Keyboard Layout 是否可靠？与 `GetKeyboardLayout(0)` 差异如何？ | 两者差异可复现、线程布局正确 |
| Q7 | `ToUnicodeEx` 的字符转换能力、状态副作用与适用边界？ | 常见键正确；副作用可控；失败可识别 |
| Q8 | 物理语义与字符语义能否同时保留？ | 两者字段并存，字符可为缺失 |
| Q9 | 转换失败时是否保留可靠物理信息、不生成错误字符？ | char 缺失 + 物理字段完整 + 日志原因 |
| Q10 | 性能：每键 Normalizer 开销 p99 < 1 ms？ | 达标或给出实测值 |
| Q11 | 敏感保护：字符是否可能绕过 SensitiveFilter 进入持久化？ | 不绕过（与 POC-03 共享判定） |
| Q12 | 中文输入（拼音上屏「你好」）下物理事件完整、字符不吞、空字符不静默？ | 物理完整；空字符显式标记；不产错字 |

用户补充点已并入：原始字段与 Windows 键码映射（Q1）、左右修饰键（Q2）、扩展键（Q3）、长按及重复（Q4）、Shift/CapsLock/NumLock（Q5）、前台窗口线程布局（Q6）、ToUnicodeEx 能力/副作用/边界（Q7）、物理与字符语义区分（Q8）、失败保留物理信息不造假字（Q9）。

## 2. 环境与隔离

- OS：Windows 11 build 26200（与 W1 相同）。
- 运行时矩阵（分别记录，不合并结论）：
  - A = Node 26.14.0（ABI 147）
  - B = Electron 44.7.0 `ELECTRON_RUN_AS_NODE=1`（ABI 149）
  - C = 真实 Electron 主进程——**本 POC 不做**（POC-16 #6/#7 仍 BLOCKED/NOT TESTED）；C 只作为「上层未验证」标注。
- 输入来源：
  - **物理输入**（用户亲自按键，用于 Q1–Q5、Q12）
  - **注入输入**（`poc/poc-09/inject.exe`，仅用于 Q3 扩展键覆盖与 Q7 的重复转换；注入结果单列，不冒充实物理）
  - **程序内直接调用**（`ToUnicodeEx` 探针，不产生系统输入）
- 隔离：沿用 POC-09 的 `%TEMP%\dsh-rpa-poc13-<runId>\`；不碰真实 DSH profile / DSH Home；不写注册表、不改系统设置。
- 键盘布局：**只读枚举**（`GetKeyboardLayoutList`）与前台线程布局查询；**不主动切换/安装布局**。需要第二布局（德语 AltGr、US-International 死键）时，先向用户申请，批准后由用户手动切换并回读，绝不代改。

## 3. 证据类型（不混用）

1. `kbdprobe`（C# 小工具，csc 4.0.30319 编译）：输入 `vk,scan,modifiers,layout`，输出 `char / deadkey / none`、耗时（QPC）、调用前后 `GetKeyboardState` 快照（Q7）。
2. 采集侧：uiohook 原始事件（`type/rawcode/keycode/mask/time`）+ 标准化后事件（`vk/scan/extended/leftRight/mods/repeat/char?`）。
3. 物理输入基准：用户按**预先约定的固定按键清单**（打印在屏幕上，按顺序按），每键按下/抬起各 1 次；这样本轮就有 ground truth，补上 Phase B 的取证缺口。
4. 失败样例：不可转换键（Q9）、密码框（Q11，与 POC-03 共享）。

## 4. 测量方法（逐项）

### Q1 字段与键码映射

- 采集 60 个按键（字母、数字、F1–F12、方向、Home/End/PgUp/PgDn、小键盘、修饰键、`\`、`;`、`'`、`,`、`.`、`/`、`[`、`]`、`-`、`=`）。
- 对每个事件记录：uiohook `keycode`、`rawcode`、`mask`；由 `MapVirtualKeyEx(vk, MAPVK_VK_TO_VSC_EX)` 得到 scanCode + extended；`GetAsyncKeyState` 读左右。
- 通过标准：能给出「uiohook keycode ↔ VK ↔ scanCode(+0x100 扩展位) ↔ 左右」的**完整映射表**；无法一一对应的（如 VK_PROCESSKEY 0xE5、媒体键）列入「不可映射清单」并说明后果，不强行编造。

### Q2 左右修饰键

- 依次单按/组合：LShift/RShift、LCtrl/RCtrl、LAlt/RAlt、LWin/RWin。
- 判定：事件中左右可区分（uiohook mask 的左右标志 / 自算的 scanCode 左右集）；若某键不可区分，记录并给出协议层处理（如标记 `lr: unknown`，禁止猜测）。

### Q3 扩展键

- 用物理输入 + 注入各覆盖：↑↓←→、Home/End/PgUp/PgDn、Insert/Delete、小键盘 Enter、右 Ctrl/Alt、PrintScreen、Pause。
- 判定：`extended=true` 的集合与 Windows 已知扩展键集合一致（scanCode 前缀 0xE0/0xE1 语义）；注入与物理结论一致（不一致时以物理为准并单列）。

### Q4 长按与重复

- 按住 `a` 1.5 s、按住方向键 1.5 s、按住 Shift 2 s。
- 记录：DOWN/UP 序列、相邻 DOWN 间隔、是否所有重复 DOWN 都有对应 UP。
- 判定：重复事件可识别（同一 vk 连续 DOWN 且无 UP）；不丢事件；给出建模建议（保留原始重复 + 派生 `repeat` 标记，或折叠为一次按下——**MVP 建议保留原始并在回放时按原间隔重发**，最终由用户批准）。

### Q5 状态位

- 事件发生时读 `GetKeyState(VK_SHIFT/CAPITAL/NUMLOCK)` 与 `GetAsyncKeyState`。
- 覆盖：Shift 按住/松开、Caps Lock 开→关→开、Num Lock 开→关、Caps Lock 开时按字母（大写）。
- 判定：`mods.shift/ctrl/alt/meta` 与物理状态一致；`capsLock/numLock` 记录为「事件时刻状态」；Caps 切换键本身是一次普通按键 + 状态翻转，不产生第二个事件。

### Q6 前台窗口线程布局

- 读：`GetForegroundWindow` → `GetWindowThreadProcessId` → `GetKeyboardLayout(threadId)`；对照 `GetKeyboardLayout(0)`、`GetKeyboardLayout(GetCurrentThreadId())`。
- 场景：前台为实验窗口、前台为记事本（同布局）、前台为 DSH Web（浏览器，可能不同线程）分别读。
- 判定：线程布局查询路径可用；`GetKeyboardLayout(0)` 与线程布局在前台窗口属于其他进程时是否一致要**实测记录**；不一致时以线程布局为准（ADR-0012 #6）。
- 第二布局（德语/US-International）：**PENDING-USER**（需用户手动切换布局，批准后做；不做则标 NOT TESTED）。

### Q7 ToUnicodeEx

- 覆盖：普通字母（Shift 组合）、数字行符号、死键序列（若布局支持）、`AltGr`（若布局支持）、IME 组词中的键（应返回 0 或 -1，不产错字）。
- 三次调用对比：正常调用；调用前后 `GetKeyboardState` 快照；连续 200 次转换后再校验普通键仍正确。
- 副作用处理候选（实验验证，不预先定论）：
  - 调用后若返回死键（-1），立即用同一 vk 再调一次以「冲掉」死键状态；
  - 或转换在**独立线程/独立键盘状态**上做（`SetThreadDesktop` 不适用；用 `AttachThreadInput` 隔离代价大，需实测）；
  - 记录每种方式对后续按键的影响，选一个「不污染」的方案写进 ADR-0012。
- 判定：普通键字符正确；死键不吞（`é` 完整）；连续 200 次后无状态漂移；副作用方案有实测依据。

### Q8 物理 vs 字符语义

- 事件同时输出：`vk/scanCode/extended/leftRight/mods/repeat`（物理）与 `char`（字符，可缺失）、`charSource: "ToUnicodeEx"`。
- 判定：字段并存；字符缺失时物理字段完整；回放只依赖物理字段也能工作（逻辑检查，不实跑回放）。

### Q9 转换失败

- 构造：`VK_PROCESSKEY`（IME 组词中）、媒体键（若有）、`ToUnicodeEx` 返回 0 的键。
- 判定：`char` 缺失（不是 `""`、不是猜测值）；`charUnavailableReason` 有值；物理字段保留；事件不丢。

### Q10 性能

- 在 Node 与 Electron-as-Node 各测：对 1 万个事件调用 Normalizer（含布局查询 + ToUnicodeEx），记录 p50/p95/p99/max（µs）。
- 通过标准：p99 < 1000 µs；与 POC-09 同机同负载（空闲）测量。
- 若 csc 侧 `ToUnicodeEx` 必须跨进程调用（Node 无 addon），则分别记录「进程内 C# 调用耗时」与「Node→exe 往返耗时」，**前者用于判定，后者只作参考**（避免用 IPC 开销冒充 Normalizer 开销）。

### Q11 敏感保护（与 POC-03 共享）

- 在密码框输入 → 检查临时 JSONL：字符不得出现；`SensitiveFilter` 必须在字符写入前拦截。
- 判定：grep 不到明文；事件保留物理字段但 `char` 被清空/标记 `sensitive`。具体判定以 POC-03 为主，本 POC 只验证「Normalizer 不绕过过滤」。

### Q12 中文输入

- 用系统拼音输入法输入「你好」并上屏，再输入英文与数字。
- 判定：物理 DOWN/UP 完整（预计组词期间有多次按键）；上屏字符**不以 char 形式出现在按键事件里**（避免重复文本）；IME 文本事件由 POC-03 的 `ImeTextCollector` 负责；不出现 `char: ""` 的静默吞字。

## 5. 执行阶段

- **阶段 A（无需额外授权，可立即做）**：环境探针（运行时 ABI、布局枚举、DPI 无关信息）、Q1（部分键）、Q3（物理）、Q4、Q5、Q8、Q9 的构造键、Q10 进程内耗时基线。
- **阶段 B（需用户配合）**：Q2、Q12、Q6 的「用户手动切布局」、Q7 的死键/AltGr 分支——用户在场按固定清单与输入中文。
- **阶段 C（需用户批准才做）**：切换/安装第二键盘布局（德语或 US-International）。
- 每阶段独立 Run ID、独立提交；阶段之间可暂停评审。

## 6. 判定与产出

- `docs/poc/POC-13-result.md`：Q1–Q12 逐项结论（PASS / PARTIAL / FAIL / NOT TESTED / PENDING-USER）+ 映射表 + 各布局实测表 + 「Normalizer 是否足以替代 fork」结论。
- 回写 ADR-0012：字段定义、左右/扩展键处理、重复事件建模、`ToUnicodeEx` 调用策略与副作用方案、失败语义。
- 若「中文保真」失败：按 POC-PLAN §4 可降级为「按键重放 + 明确提示不保真」，**不自行降级**。

## 7. 明确不做

- 不实现 W3 的 IME 文本提取（POC-03）。
- 不 fork/改 uiohook 上游；不改系统键盘布局配置（除非用户批准）。
- 不写生产模块、不做回放引擎（POC-15）。
- 不对真实 DSH profile 做任何改动。

## 8. 需要的授权与配合

1. 阶段 B：用户在场按固定清单按键 + 输入中文（约 10 分钟）。
2. 阶段 C：是否允许临时切换/安装第二键盘布局（会改系统输入法配置，**默认不做**）。
3. 注入工具只在 Q3 扩展键覆盖与 Q7 重复转换时使用，注入前确认目标窗口为实验窗口。
