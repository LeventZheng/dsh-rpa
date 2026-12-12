# 技术验证状态报告（W0–W8 / 13 个 POC）

- 版本：v2（2026-12-12，评审后修订）
- 依据：`docs/poc/POC-PLAN.md`、13 个 POC 计划/结果文档、`poc/` 实验代码与 `evidence/`、`git log`
- 修订点：FAIL 统计口径、POC-08 波次归属、libuiohook 许可证分层、POC-13 布局覆盖澄清、keycode↔扫描码映射边界、DIP 换算按每屏原点、显示空洞目标拒绝、POC-16 结论与原始文档对齐

## 0 结论摘要

1. **技术验证未完成**：13 个 POC 中只有 **5 个**有实验代码与结果（02/09/13/14/16）：3 个已收口（02/09/16）、2 个只完成 A 阶段并冻结（13/14）。W3–W8 的 8 个 POC（03/05/06/08/10/11/12/15）只有验证清单，**NOT STARTED**。
2. **不满足 to-spec 条件**（13 个 POC 未全部完成）。下一步按 `POC-PLAN` 继续 W3 起的验证；W3（POC-03）已获准进入**方案设计**阶段（`docs/poc/POC-03-plan.md`）。
3. **统计口径（修正）**：主验收项 53 个（5 个 POC 的方案项）——PASS 33 / PARTIAL 9 / BLOCKED 2 / NOT TESTED 9；**另有独立 FAIL 1 项：POC-09「键盘高频注入（>3.2 ev/s）本机不可达」（§7）**。该 FAIL 不属于 POC-09 的 7 个主验收项，而是独立的「注入侧」结论，**不得**在总览中合并为「PASS」或省略；另计 6 个 POC-09 子项 NOT TESTED（见 §3.2）。
4. **FAIL 不因 Plan B 消失**：键盘高频注入的 FAIL 保留；POC-15 的 Plan B（koffi/C#/addon 同序列对比）只解决「调用方式是否影响耗时」，不改变「本机当前环境不可达」的事实，也不改变时间轴语义（不允许静默降速）。
5. 实施方案 `docs/w2/implementation-plan.md` 保留为规划草案（M0–M7），**不是编码授权**。

## 1 波次状态

| 波次 | POC | 状态 | 说明 |
| --- | --- | --- | --- |
| W0 | POC-02、POC-16 | 已收口（有遗留） | 02 存储；16 Bundle/执行单元/IPC/HUD（内建部分 PARTIAL/BLOCKED） |
| W1 | POC-09 | 已收口（含 1 项独立 FAIL） | 采集、长稳、Phase B；键盘高频注入 FAIL |
| W2 | POC-13、POC-14 | A 阶段冻结 | 13：9 PASS / 1 NOT TESTED；14：9 PASS / 3 NOT TESTED；B/C 与人工项待补 |
| W3 | POC-03 | **A 阶段完成** | 中文 IME 文本与敏感信息；A 阶段结果 `POC-03-result.md`，B 阶段待人工输入验证 |
| W4 | POC-12（+ POC-08 草稿恢复） | NOT STARTED | 崩溃恢复、安全释放；吸收 POC-08 草稿恢复子项 |
| W5 | POC-10（+ POC-08 热键/过滤） | NOT STARTED | 回放授权与安全校验；吸收 POC-08 全局热键与控制事件过滤 |
| W6 | POC-15（+ POC-08 紧急停止） | NOT STARTED | 回放引擎；吸收 POC-08 紧急停止响应 |
| W7 | POC-11 | NOT STARTED | Agent 工具、异步任务、授权隔离 |
| W8 | POC-06 → POC-05（+ POC-08 UI 触发一致性） | NOT STARTED | UI 控制面 → 插件共存；吸收 POC-08 UI 触发一致性 |

## 2 逐 POC 明细

| POC | 主题 | 计划文档 | 结果文档 | 实验代码/证据 | 最后 commit | 计数（PASS/PARTIAL/BLOCKED/NOT TESTED + 独立 FAIL） |
| --- | --- | --- | --- | --- | --- | --- |
| 02 | 存储路径、权限、原子写入、schema | `POC-02-storage-path-and-schema.md` | ✅ `POC-02-result.md` | `poc/poc-02/` | `cdcee59` | 8 / 1 / 1 / 1 |
| 09 | 事件采集性能与体积 | `POC-09-plan.md` | ✅ `POC-09-result.md` | `poc/poc-09/` | `ce24619` | 3 / 2 / 0 / 2，**独立 FAIL 1** |
| 13 | 键盘规范化（键码/配对/字符） | `POC-13-plan.md` | ✅ `POC-13-result.md`（A 阶段） | `poc/poc-13/` | `6dfdb6a` | 9 / 0 / 0 / 1 |
| 14 | 坐标与 DPI | `POC-14-plan.md` | ✅ `POC-14-result.md`（A 阶段） | `poc/poc-14/` | `a6e7c23` | 9 / 0 / 0 / 3 |
| 16 | Bundle/执行单元/IPC/HUD | `POC-16-architecture-and-execution-unit.md` | ✅ `POC-16-result.md` | `poc/poc-16/` | `cdcee59` | 4 / 6 / 1 / 2 |
| 03 | 中文输入与敏感信息 | `POC-03-ime-and-sensitive.md`、`POC-03-plan.md`、`POC-03-result.md`（A 阶段） | ❌ | ❌ | — | A PHASE DONE / B PENDING |
| 05 | 插件共存与外部活动检测 | `POC-05-coexistence.md` | ❌ | ❌ | — | NOT STARTED |
| 06 | UI 控制面 | `POC-06-ui-surface.md` | ❌ | ❌ | — | NOT STARTED |
| 08 | 触发语义/热键过滤/录制草稿 | `POC-08-triggers-and-draft.md` | ❌（子项拆入 W4/W5/W6/W8，最终仍出独立验收报告） | ❌ | — | NOT STARTED（已排期） |
| 10 | 回放授权与基础安全校验 | `POC-10-replay-safety.md` | ❌ | ❌ | — | NOT STARTED |
| 11 | Agent 工具/异步任务/授权隔离 | `POC-11-agent-tools.md` | ❌ | ❌ | — | NOT STARTED |
| 12 | 崩溃恢复/临时文件/安全释放 | `POC-12-crash-recovery.md` | ❌ | ❌ | — | NOT STARTED |
| 15 | 回放引擎时间精度/注入状态 | `POC-15-replay-engine.md` | ❌ | ❌ | — | NOT STARTED |

## 3 已完成 POC 的结论、边界与遗留

### 3.1 POC-02（存储，8 PASS）

结论：KnownFolder 派生路径 + `workflowsDir` 覆盖；不可写目录抛 `EPERM` 不静默切换；ENOSPC 注入写失败即停、已写 JSONL 逐行可解析；schema 高/低/损坏版本明确拒绝且不覆盖；20 轮 × 6 进程并发无覆盖无残留；保留名/非法字符安全落盘。

遗留：`#1b` 中文 Windows 用户名 NOT TESTED（本机 ASCII；中文目录名不等价）；`#3b` 真实磁盘满 BLOCKED（仅注入）；`#2c` 降级目录展示 PARTIAL（UI 层）。

### 3.2 POC-09（采集，3 PASS / 2 PARTIAL / 2 NOT TESTED + 独立 FAIL 1）

结论：100/1000Hz 合成事件流零丢失（20 万事件）；≈230 B/事件内存、空闲 RSS +1.3–6.0MB、CPU 0.14–0.27%；JSONL 115–138 B/事件；10/30 分钟 × 双运行时 × 空闲/负载 8 项长跑无崩溃、无迟到、落盘=采集；Phase B 真实物理输入 2729 事件、0 未配对、0 顺序异常；1000 次 IPC 开销 Node mean 41–62µs / Electron 92–93µs（p99 <1ms，两运行时分别计）。

**独立 FAIL（保留）**：键盘高频注入（>3.2 ev/s）本机不可达——每个键盘事件 `SendInput` 耗时 309–315ms，API 内部占 99.9%（§9.1）；`keybd_event` 同样。Plan B 需用户批准，且不得静默降速。

子项 NOT TESTED（6 项，§6）：重注入时间误差、是否插值、时钟跳变/休眠、Electron 真实 Hook 下的键盘完整性、键鼠混合 1000Hz、以及「未知差异」的跨应用复现。

PARTIAL：`#3` 体积提示阈值、`#7` 真实时钟跳变。

### 3.3 POC-16（架构与执行单元，4 PASS / 6 PARTIAL / 1 BLOCKED / 2 NOT TESTED）

结论（与原始文档逐条对齐）：host 单包双条目可加载；native `uiohook-napi` 在 Electron 主进程 / as-Node / Host Node 三种运行时 `require` 成功（7 / 6–7 / 13ms）；Worker 与 Child 均实现启停/状态/取消/释放；**JS 异常隔离**：Child exit 1、父存活、可重启。

**不得扩大解释的部分**：
- `#11` 崩溃隔离 = **PARTIAL**，仅覆盖 JS 异常；**native AV / abort / 栈溢出 / 句柄泄漏未测**（归 POC-12）。
- `#12` 卸载清理 = **NOT TESTED**：hook 停止、Worker/Child 退出、IPC 监听移除、全局热键注销、托盘销毁、HUD 关闭、无残留进程，本轮均未做；临时文件清理属 POC-02 证据，**不能替代**。
- `#3` 打包分发 PARTIAL：tgz 装入 profile 可解析入口，**asar 内 `.node` 未验证**。
- `#7` HUD PARTIAL：仅独立 Electron 应用；真实 DSH Host 内建窗口、IPC、控制事件过滤、卸载清理未验证。

**后续归属**：真实 Host/Client 装配与 DSH 内 HUD → POC-06（M5/M6）；native 崩溃隔离与强杀恢复 → POC-12（W4）；打包分发/asar → POC-16 后续项（M0 前完成）；卸载生命周期 → POC-12 + POC-06。

### 3.4 POC-13（键盘，A 阶段 9 PASS / 1 NOT TESTED）

结论：uiohook Windows 事件字段仅 `type/time/{alt,ctrl,meta,shift}Key/keycode`，无 rawcode/flags；`keycode` = uiohook 的 `VC_*` 编码（**不是** Windows 扫描码的直读），扩展键编码为 `0xE0xx`；配对按 keycode、不依赖修饰键（39/39）；Shift↓A↓Shift↑A↑ 正确配对；左右修饰键/扩展键/小键盘/功能键/OEM 可区分；`ToUnicodeEx` flags=0 与 flags=4（bit2）在**同一 zh-CN 布局**下 53 键输出逐字节相同、无状态副作用。

**布局覆盖澄清（修正 v1 的「双布局」表述）**：
- 实机存在 HKL：zh-CN `0x08040804`（134481924，前台实际使用）、en-US `67699721`（仅枚举，未用于转换）。
- 实际转换只用**前台线程布局（zh-CN）**；flags bit2 对比也只在 zh-CN 下做。
- 第二键盘布局（切换/模拟）为 **NOT TESTED**（C 阶段未获批；用户不批准安装/切换布局）。凡依赖「多布局」的结论一律不作数。

**keycode ↔ SendInput 扫描码的映射依据与边界（修正 v1 的直接等同表述）**：
- 依据：`uiohook-napi/libuiohook/src/windows/input_helper.c` 的 `keycode_to_scancode()` 取 `VC_*` 表（`include/uiohook.h`）列 0；`keycode` 值即该表编码。
- 一致的部分：实测 45 个键位的 keycode 与注入扫描码一致（含 `0xE0xx` 扩展键），故「去 `E0` 前缀 + `KEYEVENTF_EXTENDEDKEY`」对**已验证键位**成立。
- 不一致的部分：HOME/END/INSERT/DELETE/PGUP/PGDN 的 `VC_*` 为 `0x0Exx`，而 LEFT/UP 等为 `0xE0xx`——**编码不统一**，不能用一个通用公式推导全部键位。
- 边界：验证集外键位、IME 相关键（`VK_PROCESSKEY` 0xE5、`VK_PACKET` 0xE7）、厂商自定义键未验证；回放侧必须按「keycode→扫描码」显式映射表处理，未测键位在 POC-15 前不得默认可用。

### 3.5 POC-14（坐标，A 阶段 9 PASS / 3 NOT TESTED）

结论：uiohook x/y = **物理屏幕像素**（150% 主屏 + 100% 副屏跨屏 12 点 Δ0；五源对比完成）；SendInput 绝对归一化 + `MOUSEEVENTF_VIRTUALDESK` 边界/四角/跨屏可用；受控点误差 Δ0（≤1px）；负坐标 8/8 原样上报；Electron `screen` 返回 **DIP**；混合 DPI 下**不能**用单一全局比例。

**DIP 换算（修正表述）**：必须按**每个显示器各自的原点与缩放**换算，而不是把全局物理坐标除以某个 scaleFactor：

```
dip = (phys - mon.physOrigin) / mon.scale + mon.dipOrigin
```

原点从 `EnumDisplayMonitors` 的 `rcMonitor` 与 Electron `screen.getAllDisplays()` 的 `bounds/workArea` 逐屏对应取得；全局统一比例在混合 DPI 下已证错误。

**显示空洞（invalid target）**：落在虚拟桌面矩形内、但不属于任何显示器 `rcMonitor` 的坐标，OS 会把光标钳到别的显示器（POC-14 §11 实测 2 点被钳位）。**回放前必须检测并拒绝**（报错 `target-outside-displays`），**不允许**静默钳位——已写入 ADR-0012 补充与 POC-15 验收项。

遗留（3 项 NOT TESTED，人工）：鼠标 1000Hz 捕获上限（仅 ToDesk 远程数据）、125%/175% 缩放、以及 B 阶段人工物理输入项。**不阻塞 W3**，但依赖这些环境的结论不得提前认定通过。

## 4 未开始的 8 个 POC 与 POC-08 拆解

| POC | 已有文档 | 缺什么 |
| --- | --- | --- |
| 03 | 验证清单 + 本轮 `POC-03-plan.md` | 实验代码、IME 提交文本矩阵、敏感字段审计 |
| 05 | 验证清单 | pilot 0.7.7 安装态、双插件同时加载 |
| 06 | 验证清单 | client 插件、真实 HUD、六态同步 |
| 08 | 验证清单 | 子项拆入 W4/W5/W6/W8；最终独立出 POC-08 验收报告 |
| 10 | 验证清单 | 窗口等待/权限探测/失败注入 |
| 11 | 验证清单 | 真实会话内 async 任务 |
| 12 | 验证清单 | 崩溃注入、孤儿按键、恢复 |
| 15 | 验证清单 | 回放引擎代码、20 场景 |

**POC-08 子项归属（本轮明确）**：草稿恢复 → W4（POC-12 同批）；全局热键注册与控制事件过滤 → W5（POC-10 同批）；紧急停止响应 → W6（POC-15 同批）；UI 触发一致性 → W8（POC-06 同批）。复用同批实验代码，但**验收项独立**，最终仍提交 POC-08 报告。

## 5 阻塞与发布风险

- **开发阻塞 10 项**：已完成 5（02/16/09/13-A/14-A），未完成 5（03/12/10/15/11）。POC-16 的 PARTIAL/BLOCKED 项按 §3.3 归属后续，不重复计为新阻塞。
- **发布阻塞 3 项（保持开放）**：
  1. **libuiohook 许可证与原生二进制分发**（分三层说明，修正 v1 的笼统表述）：
     - **npm 包 `uiohook-napi@1.5.5`**：MIT（`node_modules/uiohook-napi/LICENSE`，© Alexander Drozdov）——只覆盖 JS 包装与 addon 代码。
     - **内嵌 `libuiohook` 源码**：`libuiohook/include/uiohook.h:6-16` 头注为 **LGPL-3.0-or-later**；npm 包内**未附** LGPL 全文或 COPYING → 需自行补齐。
     - **最终分发**：若随插件分发 `prebuilds/*/*.node`（含 libuiohook 编译产物），须履行 LGPL 义务：随包附许可证文本、提供对应源码或可重链接方式，并在 NOTICE 中声明。**不能**以「npm 包是 MIT」为由跳过。
  2. Electron/asar 内 `.node` 加载与打包（POC-16 #3 后续项）。
  3. POC-11 真实会话异步任务可用性。
- **可降级项**：POC-06/05 UI 与共存、POC-13 中文（若取不到提交文本则降级物理回放）、POC-09 插值、POC-15 高密度 mousemove（不得限速抽样）。

## 6 下一步

1. **W3 = POC-03**：方案见 `docs/poc/POC-03-plan.md`，待批准后执行；执行中不阻塞 POC-13/14 人工项。
2. W4 = POC-12（+ POC-08 草稿恢复）→ W5 = POC-10（+ POC-08 热键/过滤）→ W6 = POC-15（+ POC-08 紧急停止）→ W7 = POC-11 → W8 = POC-06（+ POC-08 UI 触发）→ POC-05。
3. 全部完成后再：最终技术验证总结 → 评审 → `to-spec` → `to-tickets` → 按 M0–M7 开发。
