# 技术验证状态报告（W0–W8 / 13 个 POC）

- 生成时间：2026-12-12（Asia/Shanghai）
- 依据：`docs/poc/POC-PLAN.md`、13 个 POC 计划/结果文档、`poc/` 实验代码与 `evidence/`、`git log`
- 目的：回答「W0–W8 实际完成到哪一步、哪些 POC 已完成、哪些未开始、遗留什么风险」，供评审决定下一步

## 0 结论摘要

1. **技术验证未完成**：13 个 POC 中只有 **5 个**有实验代码与结果（02/09/13/14/16），其中 **3 个已收口**（02/09/16）、**2 个只完成 A 阶段并冻结**（13/14，B/C 阶段待人工配合）。
2. **W3–W8 的 8 个 POC（03/05/06/08/10/11/12/15）只有验证清单文档**，没有实验代码、没有 `evidence/`、没有 result 文档 → 状态 **NOT STARTED**。
3. 因此**不满足**「全部 POC 已完成 → 提交最终总结 → to-spec」的条件；下一步应按 `POC-PLAN` 继续 W3 起的验证，而不是进入正式编码或规格拆分。
4. 已完成 5 个 POC 共 **53 个验收项**：PASS 33 / PARTIAL 9 / BLOCKED 2 / NOT TESTED 9 / **FAIL 0**。FAIL 为 0 不等于技术风险清零——BLOCKED/NOT TESTED 的 11 项全部集中在「需要真实物理会话、需要系统设置变更、需要发布环境」三类。
5. 实施方案草案（`docs/w2/implementation-plan.md`）只作为后续规划草案：里程碑已按评审意见改名为 **M0–M7**，与 POC 波次 W0–W8 区分，**不作为编码授权**。

## 1 波次状态

| 波次 | POC | 状态 | 说明 |
| --- | --- | --- | --- |
| W0 | POC-02、POC-16 | **已收口** | 02：存储路径/权限/原子写/schema；16：Bundle 装配与执行单元 |
| W1 | POC-09 | **已收口** | 采集吞吐/内存/体积/时钟/回灌；含 10/30 分钟长跑与 1000 次 IPC 补测 |
| W2 | POC-13、POC-14 | **A 阶段冻结** | 13：9 PASS / 1 NOT TESTED；14：9 PASS / 3 NOT TESTED；B/C 阶段待人工 |
| W3 | POC-03 | NOT STARTED | 中文输入保真度与敏感信息（ADR-0008） |
| W4 | POC-12 | NOT STARTED | 崩溃恢复、临时文件、键鼠安全释放（ADR-0011） |
| W5 | POC-10 | NOT STARTED | 回放授权与基础安全校验（ADR-0007） |
| W6 | POC-15 | NOT STARTED | 回放引擎时间精度、注入状态、安全释放（ADR-0013） |
| W7 | POC-11 | NOT STARTED | Agent 工具机制、异步任务、授权隔离（ADR-0010） |
| W8 | POC-06 → POC-05 | NOT STARTED | UI 控制面（ADR-0009）→ 插件共存（ADR-0003） |

## 2 逐 POC 明细

| POC | 主题 | 计划文档 | 结果文档 | 实验代码/证据 | 最后 commit | 计数（PASS/PARTIAL/BLOCKED/NOT TESTED） |
| --- | --- | --- | --- | --- | --- | --- |
| 02 | 存储路径、权限、原子写入、schema | `POC-02-storage-path-and-schema.md` | ✅ `POC-02-result.md` | `poc/poc-02/`（4 文件，`evidence/`） | `cdcee59` | 8 / 1 / 1 / 1 |
| 09 | 事件采集性能与体积 | `POC-09-plan.md` | ✅ `POC-09-result.md` | `poc/poc-09/`（79 文件，含 `evidence/`） | `ce24619` | 3 / 2 / 0 / 2 |
| 13 | 键盘规范化（键码/配对/字符） | `POC-13-plan.md` | ✅ `POC-13-result.md` | `poc/poc-13/`（31 文件） | `6dfdb6a` | 9 / 0 / 0 / 1 |
| 14 | 坐标与 DPI | `POC-14-plan.md` | ✅ `POC-14-result.md` | `poc/poc-14/`（18 文件） | `a6e7c23` | 9 / 0 / 0 / 3 |
| 16 | 架构与执行单元（Bundle/IPC/HUD） | `POC-16-architecture-and-execution-unit.md` | ✅ `POC-16-result.md` | `poc/poc-16/`（161 文件） | `cdcee59` | 4 / 6 / 1 / 2 |
| 03 | 中文输入与敏感信息 | `POC-03-ime-and-sensitive.md` | ❌ | ❌ | — | NOT STARTED |
| 05 | 插件共存与外部活动检测 | `POC-05-coexistence.md` | ❌ | ❌ | — | NOT STARTED |
| 06 | UI 控制面（Dock/胶囊/托盘） | `POC-06-ui-surface.md` | ❌ | ❌ | — | NOT STARTED |
| 08 | 触发语义、热键过滤、录制草稿 | `POC-08-triggers-and-draft.md` | ❌ | ❌ | — | NOT STARTED |
| 10 | 回放授权与基础安全校验 | `POC-10-replay-safety.md` | ❌ | ❌ | — | NOT STARTED |
| 11 | Agent 工具机制、异步任务、授权隔离 | `POC-11-agent-tools.md` | ❌ | ❌ | — | NOT STARTED |
| 12 | 崩溃恢复、临时文件、安全释放 | `POC-12-crash-recovery.md` | ❌ | ❌ | — | NOT STARTED |
| 15 | 回放引擎时间精度、注入状态 | `POC-15-replay-engine.md` | ❌ | ❌ | — | NOT STARTED |

## 3 已收口 5 个 POC 的结论与遗留

### 3.1 POC-02（存储，8 PASS）

结论：KnownFolder 派生路径 + `workflowsDir` 覆盖可用；不可写目录抛 `EPERM` 且不静默切换；ENOSPC 注入下写失败即停、已写 JSONL 逐行可解析；v999/v0/损坏 JSON 均被明确拒绝且不覆盖；20 轮 × 6 进程并发写无覆盖、无 `.tmp-` 残留；CON/PRN/AUX/非法字符/超长名全部安全落盘（UUID 文件名 + 显示名）。

遗留：
- `#1b` 中文 Windows 用户名 **NOT TESTED**（本机 `USERNAME=leo` 为 ASCII；用中文目录名替代，不等价）。
- `#3b` 真实磁盘满 **BLOCKED**（只做了 ENOSPC 注入，模拟不等于真实）。
- `#2c` 「降级到可配置目录并显示实际目录」为 **PARTIAL**（解析器已返回 `{dir, source}`，UI 展示属 Dashboard 层，未在纯 Node POC 中验证）。

### 3.2 POC-09（采集，3 PASS / 2 PARTIAL / 2 NOT TESTED）

结论：100/1000Hz 合成事件流零丢失（20 万事件）；节点与 Electron 内存线性增长 ≈230B/事件、空闲 RSS 净增 1.3–6.0MB、CPU 0.14–0.27%；JSONL 115–138B/事件；10/30 分钟 × 双运行时 × 空闲/负载 8 项长跑无崩溃、无迟到事件、落盘条数等于采集条数；rel 单调、wall 记录跳变；1000 次 IPC 开销 mean 41–93µs、p99 <1ms（Node 与 Electron 分别计）。

遗留：
- `#3` 体积「提示阈值」PARTIAL（真实 10/30 分钟体积已测，阈值 UI 未定）。
- `#5` 录制 JSONL 重注入成功 46/46，但**时间误差未测**（无权威采样基准）→ NOT TESTED。
- `#6` 是否插值 → NOT TESTED（需与 POC-15 回放视觉一致性联合判定）。
- `#7` 真实系统时钟跳变/休眠未测（模拟通过）→ PARTIAL。

### 3.3 POC-16（架构与执行单元，4 PASS / 6 PARTIAL / 1 BLOCKED / 2 NOT TESTED）

结论：host 单包双条目可加载（`--dump-config` 出现 `# == dsh-rpa-poc16`）；native `uiohook-napi` 在 Electron 主进程 / as-Node / Host Node 三种运行时均可 `require`（7ms/6–7ms/13ms）；headless 挂载、HUD 页面装配、Compose 禁用/启用流程可跑通；卸载后配置清理正常。

遗留：
- `#3` 打包分发：tgz 装入 profile 可解析 `index.mjs`，但 **asar 内 `.node` 未验证**（与 ADR-0005 发布阻塞同源）→ PARTIAL。
- `#6` 崩溃隔离 **BLOCKED**（受限环境无法稳定复现进程异常退出，需真实 desktop profile 验证）。
- `#1/#2/#7/#10/#11` PARTIAL：Electron 内 actual hook 未跑、HUD 为静态页面非产品级、Q3 为 stub 参数、IPC 生命周期简化。
- `#12/#13` NOT TESTED（未在真实 DSH 桌面端常驻验证）。

### 3.4 POC-13（键盘，A 阶段冻结 9 PASS / 1 NOT TESTED）

结论：uiohook Windows 事件字段只有 `type/time/{alt,ctrl,meta,shift}Key/keycode`，无 rawcode/flags；`keycode` = 注入扫描码，扩展键带 `E0` 前缀（源码 `keycode_to_scancode` 取 `VC_*` 表列）；配对按 keycode 不依赖修饰键（39/39）；Shift↓A↓Shift↑A↑ 可正确配对；`ToUnicodeEx` flags=0 与 flags=4（bit2）在 53 键 × 双布局下**逐字节相同、无状态副作用**；左右修饰键/扩展键/小键盘/功能键/OEM 身份可区分；p99 <1ms（映射函数本身）。

遗留：`#8` 第二键盘布局 **NOT TESTED**（用户不批准安装/切换布局）；`#4` 长按自动重复已在干净会话复测（§7.2），距表已同步。

### 3.5 POC-14（坐标，A 阶段冻结 9 PASS / 3 NOT TESTED）

结论：uiohook x/y = **物理屏幕像素**（150% 主屏 + 100% 副屏跨屏 12 点 Δ0；`GetCursorPos`/`GetPhysicalCursorPos`/`EnumDisplayMonitors`/`GetSystemMetrics`/Electron `screen` 五源对比完成）；SendInput 绝对归一化 + `MOUSEEVENTF_VIRTUALDESK` 边界/四角/跨屏可用；坐标误差 ≤1px（受控点全 0）；负坐标 8/8 原样上报、合法点 Δ0；Electron `screen` 返回 **DIP**（需按每屏 scaleFactor 换算）；混合 DPI 下**不能**用单一全局比例（已证必要性）。

遗留（3 项 NOT TESTED，均需人工/环境）：
- 鼠标 1000Hz 捕获上限：仅在 ToDesk 远程会话测得 ≈120 事件/秒，用户决定跳过本机复测 → **不据此判定**。
- 125% / 175% 缩放（两项）：需人工改显示设置。
- 另记：落在虚拟桌面显示空洞的坐标会被 OS 钳位，属平台行为，不作为产品保证。

## 4 未开始的 8 个 POC

| POC | 已有文档内容 | 缺什么 |
| --- | --- | --- |
| 03 | 验证清单（IME 中文、密码/敏感、剪贴板注入、多应用矩阵） | 实验代码、真实 IME 输入、敏感字段判定用例 |
| 05 | 验证清单（与 pilot 共存、外部活动检测、strict 模式） | pilot 0.7.7 安装态实验、双插件同时加载 |
| 06 | 验证清单（Dock/胶囊/托盘、宿主能力边界、六态回显） | client 插件、HUD 真实窗口、状态同步 |
| 08 | 验证清单（触发语义、热键过滤、草稿抢救） | 全局热键注册实验、过滤矩阵、草稿恢复 |
| 10 | 验证清单（免抢焦点等待、注入权限预判、失败可观测） | 窗口等待/权限探测实验、失败注入 |
| 11 | 验证清单（工具返回 taskId 后续跑、授权不串任务、会话结束不丢） | 真实 DSH 会话内 async 任务实验 |
| 12 | 验证清单（崩溃恢复、临时文件、键鼠安全释放、状态机） | 崩溃注入、孤儿按键检测、恢复实验 |
| 15 | 验证清单（20 个时间精度/注入状态/安全释放场景） | 回放引擎实验代码、20 场景执行 |

## 5 阻塞与发布风险（按 POC-PLAN）

- **开发阻塞 10 项**：已完成 5（02/16/09/13-A/14-A），**未完成 5**（03/12/10/15/11）→ 这 5 项不完成，正式开发不应开始。
- **发布阻塞 3 项**：① libuiohook MIT 许可证与 `.node` 分发未落地（POC-16 #3）；② Electron 内 asar/native 加载未验证；③ POC-11 真实会话异步任务未验证。
- **可降级项**（可按 Plan B 降级，但不得取消状态提示与紧急停止）：POC-06/05 UI 与共存、POC-13 中文输入、POC-09 插值、POC-15 高密度 mousemove（不得限速抽样）。

## 6 下一步（建议顺序，未经授权不执行）

1. W3 = POC-03（中文/敏感）：需真实 IME 与测试应用矩阵，可与 W5(POC-10)/W6(POC-15) 的纯逻辑部分并行；全局 Hook/注入类实验串行。
2. W4 = POC-12（崩溃恢复与安全释放）：含「子进程强杀 ≠ 安全释放」验证（评审第 6 条）。
3. W5 = POC-10（回放授权/安全校验）。
4. W6 = POC-15（回放引擎）：吸收 SendInput spike（koffi vs C# helper 同序列计时）与「一包双条目」实验（评审第 4/5/21 条）。
5. W7 = POC-11（Agent 工具/异步任务）。
6. W8 = POC-06 → POC-05（UI → 共存）。
7. 全部完成后再：提交最终技术验证总结 → 评审 → `to-spec` → `to-tickets` → 按 M0–M7 开发。

## 7 与实施方案草案的关系

`docs/w2/implementation-plan.md` 保留为开发规划草案（里程碑 M0–M7），已按评审意见加注：SendInput 选型需 spike 后定、Child 优先但待 POC-12/15 结论、HUD 优先且允许降级为托盘+Dock、UUID 目录需与 ADR-0005 对齐、不做 schema 迁移器、键盘配对以 POC-13 为准、坐标参数以 POC-14 实测为准、删除 ≥18/20 数量门槛、15.5 人日为初估。
