# POC-16 验证记录：环境、Bundle、Host/Client、native 模块与执行单元

- 状态（**2026-12-12 复审后**）：**PASS 4 / PARTIAL 6 / BLOCKED 1 / NOT TESTED 2 / FAIL 0**
- 方案来源：`docs/poc/POC-PLAN.md` W0
- 实验代码：`poc/poc-16/`（PROTOTYPE，非正式实现；`node_modules`、下载包不入库）
- 证据：`poc/poc-16/evidence/`（`units.json`、`ipc-1000.json`、`hook-window.json`、`compose.json`）、`HUD_RESULT` 标准输出

## 0. 复审修订说明（对应 W0 评审意见）

初版报告把「加载成功」「启停成功」「收到事件」「取消生效」混为一谈，本版按评审意见拆分并重新判定：

1. **三层拆分**：native 加载成功 ≠ Hook 启停成功 ≠ 实际收到键鼠事件。6 秒 Hook 窗口计数为 0（该窗口内没有注入任何输入），**不能作为采集成功证据**；事件接收证据来自另一实验（Electron-as-Node 探针向 Notepad 测试窗口注入预定义按键，收到 keydown/keyup 各 6、mousemove 103、mousedown 1），本报告明确关联该证据并标注「注入输入」。
2. **崩溃隔离范围收窄**：Worker/Child 内 JS 抛错导致 exit 1、父进程存活，只证明**该进程的 JS 异常**可隔离；native Access Violation、进程级 abort、栈溢出等未测（POC-12/POC-15）。
3. **执行单元选型**：Child Process 只是**首选候选**（依据 ADR-0014 第 12 条「性能都达标时优先子进程」），最终由 POC-12（watchdog/恢复）与 POC-15（回放/紧急停止）决定，本报告不下最终结论。
4. **IPC 次数**：初版 200 次是快速探针，未达原验收标准 1000 次；本版补测 1000 次并用 `process.hrtime.bigint()` 以**微秒**记录（初版用 `Date.now()` 毫秒取整，p50=0 是取整假象）。
5. **#10 时间语义**：只测了「发出停止指令 → 自旋循环观测到标志」一个区间；「停止正常注入」「完成安全释放」未发生也未测（无注入实验），完整紧急停止归 POC-15。
6. **HUD 结论范围**：PASS 仅限**独立 Electron 44.7 应用**；在真实 DSH Host 内创建窗口、IPC 通信、控制事件过滤、卸载清理均未验证。
7. **#12 按原标准改判**：POC-16 第 12 项原标准是「插件禁用/重载时 hook 停止、Worker/子进程退出、IPC 监听移除、全局快捷键注销、托盘销毁、HUD 关闭、无残留进程」。本轮的临时文件清理**不属于**该项，故 #12 判 **NOT TESTED**（临时文件清理只作为存储侧补充证据记录在 POC-02）。
8. **#13 相应收窄**：只验证了「移出/加回 bundles 后重启是否挂载」，未验证重复 hook、重复托盘、僵尸执行单元，故 NOT TESTED。
9. 未为关闭剩余项修改真实 desktop profile，也未重跑整个 W0。

## 1. 环境

两个运行时都实测，结果不可互相替代：

| 运行时 | 版本 | ABI(modules) | napi | uiohook 加载 |
|---|---|---|---|---|
| Electron 44.7.0 主进程 | Chromium 144 / Node 24.21.0 | 149 | 10 | 7ms |
| Electron-as-Node（同二进制） | Node 24.21.0 | 149 | 10 | 6–7ms |
| DSH CLI Host（真实 Host 进程） | Node 26.14.0 | 147 | 10 | 13ms |
| 纯 Node（主运行时 node.exe） | 24.21.0 | 137 | 10 | 7–8ms |

## 2. 逐项结论（按原验收标准重判）

| # | 场景 | 状态 | 依据 |
|---|---|---|---|
| 1 | Bundle 装配 | **PARTIAL** | host 条目：tgz 装入独立 profile、`--dump-config` 出现 `# == dsh-rpa-poc16`、headless 启动后 `apply()` 执行；**client 条目、插件列表显示、禁用后完全消失**未验证（无 client 构建链、不得改真实 profile） |
| 2 | native 加载 | **PARTIAL** | `require` 成功：Electron 主进程 7ms / as-Node 6–7ms / Host Node 26 13ms；**事件接收仅注入输入**有证据（Notepad 探针：keydown/keyup 各 6、mousemove 103、mousedown 1）；**真实物理用户输入未测**（归 POC-09） |
| 3 | 打包分发 | **PARTIAL** | tgz 1255B 装入 profile，`index.mjs` 可解析 `uiohook-napi/dist/index.js`，`cordis.patch.yml` 被组合树识别；asar/干净机器安装/分发源未验（发布阻塞项，按评审不纳入 W1） |
| 4 | core 可测 | **PASS** | 17/17 断言：名称校验、uuid 身份、路径解析、标题匹配、schema 判定、状态机边 |
| 5 | 依赖方向 | **PASS** | lib 白名单 lint 零违规；正向对照 `import express` 被抓 |
| 6 | Host↔Client 通信 | **BLOCKED** | 无 client 构建链；Plan B 见下 |
| 7 | HUD 独立窗口 | **PARTIAL** | 独立 Electron 内：置顶 `screen-saver`、失焦仍置顶、`focusable:false`、`skipTaskbar`、150% 缩放 bounds 1px 一致、`sandbox/contextIsolation` 下 `require`/`process` 不可见；**DSH 内创建/通信/控制事件过滤/卸载**未验 |
| 8 | 执行单元候选 | **PASS** | Worker 与 Child 均实现启动/命令/状态/取消/释放（本 POC 的最小接口）：native 加载、起停、terminate/kill 后重启可用；JS 崩溃隔离（Child exit 1，父存活） |
| 9 | 通信延迟 | **PASS** | 1000 次往返（hrtime 微秒）：Worker mean 42.9 / p50 33.8 / p95 85.3 / p99 168.8 / max 505 µs；Child mean 93.4 / p50 82.5 / p95 174.8 / p99 255.2 / max 533 µs；>20ms 0 次。原「取消命令在延迟下生效」只验到 terminate/kill（6–11ms），注入级取消归 POC-15 |
| 10 | 紧急停止 | **PARTIAL** | 同步自旋中停止标志 T0→T1 观测 0ms（spin 134ms 退出）；**T2 停止注入、T3 安全释放未测**（无注入），完整紧急停止归 POC-15 |
| 11 | 崩溃隔离 | **PARTIAL** | JS 异常：Child exit 1、父存活、可重启；**native AV / abort / 栈溢出 / 句柄泄漏**未测 |
| 12 | 卸载清理 | **NOT TESTED** | 原标准要求 hook 停止、Worker/Child 退出、IPC 监听移除、全局快捷键注销、托盘销毁、HUD 关闭、无残留进程；本轮未做插件卸载/重载。临时文件清理属 POC-02 存储证据，**不能替代**本项 |
| 13 | 并发启动 | **NOT TESTED** | 仅验「从 bundles 移除后重启无 heartbeat、加回后出现」（组合层）；重复 hook/托盘/僵尸单元未验 |

## 3. 关键实测数据

- IPC（1000 次，`run-ipc.mjs`，`evidence/ipc-1000.json`）：见第 2 节 #9。
- 全局 Hook 有界窗口（`run-hook-window.mjs`）：`liveMs=6009`、`stop` 调用返回 6ms、计数全 0（窗口内无输入）。
- 注入输入接收（Electron-as-Node 探针，Notepad hwnd 25439184）：keydown/keyup 各 6、mousemove 103、mousedown 1；`keychar` 恒 `CHAR_UNDEFINED`（与 ADR-0012 已知事实一致）。
- HUD（`electron/main.cjs`，独立 electron.exe 44.7.0）：`alwaysOnTop=true`（失焦 400ms 后仍成立）、`focusable=false`、`skipTaskbar=true`、bounds `{1640,922,260,90}`；渲染层 `typeof require === "undefined"`、`require('fs')` 抛 `ReferenceError`。
- 组合层禁用/启用：`evidence/compose.json`（disabledHeartbeat=false / enabledHeartbeat=true）。

## 4. 四个时间点在 #10 中的位置

| 时间点 | 定义 | 本轮是否测到 |
|---|---|---|
| T0 发出停止指令 | 主线程写入停止标志（`Atomics.store`） | 是（作为起点） |
| T1 检测到停止信号 | 自旋循环读到标志并退出 | 是：0ms |
| T2 停止正常注入 | 注入器收到取消、不再产生输入 | 未测（无注入实验） |
| T3 完成安全释放 | Hook 停止、执行单元退出、资源回收 | 未测 |

结论：本轮只证明**取消信号机制**在非协作自旋下有效，不证明完整紧急停止能力。

## 5. Plan B / 移交

- #1 client 半、#6、#7 的 DSH 内部分、#12、#13：统一归 POC-06（UI 表面）与 POC-12（崩溃恢复/卸载），在**用户批准桌面 profile 修改**后执行。
- #2 真实物理输入：POC-09（W1）。
- #9 注入级取消、#10 T2/T3：POC-15（回放与紧急停止）。
- #11 native 崩溃：POC-12（watchdog/强杀/恢复）。
- #3 asar/分发：发布阻塞项，按评审不纳入 W1，若影响执行单元/native 加载再提前验证。

## 证据清单

| 文件 | 内容 |
|---|---|
| `evidence/units.json` | #3/#4/#5/#8/#11/#12 断言详情（含 200 次 IPC 初测） |
| `evidence/ipc-1000.json` | 1000 次 IPC（微秒） |
| `evidence/hook-window.json` | 6s Hook 窗口与 stop 计时 |
| `evidence/compose.json` | 组合层禁用/启用 |
| `poc/poc-16/run-units.mjs`、`run-ipc.mjs`、`run-hook-window.mjs`、`electron/main.cjs` | 可重跑实验代码 |
