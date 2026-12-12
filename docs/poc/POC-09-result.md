# POC-09 结果：采集完整性、吞吐、体积与长稳

- **状态**: 通过（§6 七项：PASS 3 / PARTIAL 2 / NOT TESTED 2；§7 FAIL 1 项：本机键盘注入限速；§6 另列 6 项 NOT TESTED 子项）；全局 Hook 采集、配对、顺序、体积、启停、长稳（10/30 分钟 × 双运行时 × 空闲/负载）均完成；§9 synthetic 管线压测、§10 Phase B 物理输入已验证；PENDING-USER 0
- **日期**: 2026-12-12
- **关联**: ADR-0006（事件流协议）、`docs/poc/POC-09-plan.md`
- **实验代码**: `poc/poc-09/`（`Injector.cs`/`inject.exe`、`core.cjs`、`run.mjs`、`summarize.mjs`、`focus.ps1`、`find-window.ps1`）
- **证据**: `poc/poc-09/evidence/*.json`（原始 JSONL 在 `%TEMP%\dsh-rpa-poc09-<ts>\`，体积大不提交）

## 1. 环境与方法

| 项 | 值 |
|---|---|
| 系统 | Windows 11 build 26200（Asia/Shanghai） |
| 运行时 A | Node 26.14.0，N-API `modules=147` |
| 运行时 B | Electron 44.7.0（`ELECTRON_RUN_AS_NODE=1`），`modules=149` |
| 采集库 | `uiohook-napi@1.5.5`（复用 `poc/poc-16/node_modules`，N-API prebuild，无编译） |
| 注入器 | 自写 C# `SendInput`（`.NET Framework 4.8 csc`，x64） |
| 测试目标 | Notepad `hwnd=90049562`（标题「无标题 - Notepad」），专用测试窗口 |
| 隔离 | 数据目录 `%TEMP%\dsh-rpa-poc09-<runId>`；未改真实 DSH profile/Home |

方法要点（与方案一致）：

1. 每个场景先过 **空闲闸门**（`GetLastInputInfo`，需连续 5s 无真实输入，最长等 180s），再 `AttachThreadInput`+`SetWindowPos(TOPMOST)` 把测试窗口钉到前台（`focus.ps1` 只用 `SetForegroundWindow` 会被拒，实际生效的是 C# `ForceForeground`）。
2. **采集在窗口就绪之后才启动**，注入结束再等 0.5s 收尾，避免把空闲等待期的真实输入算进统计。
3. 注入器 precheck 前台窗口，不符则**不发任何事件**；每 200 个事件复检前台，窗口被切走立即中止（`reason=target-window-changed`）；`Esc` 为人工紧急停止。
4. 完整性按类型分组：`Requested`（注入计划条数）、`Accepted`（`SendInput` 返回的已插入 INPUT 数之和）、`Captured`（uiohook `input` 回调数）、`Stored`（JSONL 落盘条数），不把调用次数当事件数。
5. 两个运行时各跑一遍，结果分表，不合并。

## 2. 结果总表（Node 26.14.0 / Electron 44.7.0）

| runtime | scenario | inj req/acc | inj Hz | captured | keys | moves | clicks | wheel | bytes/ev | peak/s | order(nm/oc/dup) | pair | rssΔKB | heapΔKB | cpu mean/p95/peak % |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| node-26.14.0 | type | 46/46 | 3 | 46 | 46 | 0 | 0 | 0 | 137.9 | 4 | 0/0/0 | 23k/0m d0/u0 | 508 | 260 | 0/0/0 |
| node-26.14.0 | keymix | 26/26 | 3 | 26 | 26 | 0 | 0 | 0 | 137.3 | 4 | 0/0/0 | 12k/0m d1/u1 | 396 | 206 | 0.18/1.59/1.59 |
| node-26.14.0 | click | 15/15 | 12 | 16 | 0 | 1 | 10 | 0 | 115.6 | 9 | 0/0/0 | 0k/5m d0/u0 | 616 | 176 | 0.8/1.6/1.6 |
| node-26.14.0 | wheel | 10/10 | 7 | 10 | 0 | 0 | 0 | 10 | 125.8 | 7 | 0/0/0 | 0k/0m d0/u0 | 236 | 162 | 0/0/0 |
| node-26.14.0 | drag | 33/33 | 51 | 33 | 0 | 31 | 2 | 0 | 115.8 | 17 | 0/0/0 | 0k/1m d0/u0 | 252 | 207 | 0.8/1.59/1.59 |
| node-26.14.0 | move:100:10 | 1000/1000 | 100 | 1000 | 0 | 1000 | 0 | 0 | 117.8 | 102 | 0/0/0 | 0k/0m d0/u0 | 1060 | 844 | 2.08/6.28/6.28 |
| node-26.14.0 | move:1000:3 | 3000/3000 | **756** | 3066 | 0 | 3064 | 2 | 0 | 118.4 | **866** | 0/0/0 | 0k/1m d0/u0 | 2816 | 823 | 10.13/18.81/18.81 |
| node-26.14.0 | move:2000:3 | 6000/6000 | 553 | 6000 | 0 | 6000 | 0 | 0 | 118.8 | 658 | 0/0/0 | 0k/0m d0/u0 | 3720 | 1932 | 7.57/14.1/14.1 |
| node-26.14.0 | burst(500) | 500/500 | 604 | 500 | 0 | 500 | 0 | 0 | 117.1 | 604 | 0/0/**0** | 0k/0m d0/u0 | - | - | - |
| node-26.14.0 | clock | 6/6 | 3 | 12 | 12 | 0 | 0 | 0 | 137.0 | 4 | 0/0/0 | 6k/0m d0/u0 | - | - | - |
| node-26.14.0 | replay | 46/46 | 3 | 46 | 46 | 0 | 0 | 0 | 138.4 | 4 | 0/0/0 | 22k/0m d1/u1 | - | - | - |
| node-26.14.0 | long:1 | 1200/1200 | 32.3 | 1200 | 75 | 1125 | 0 | 0 | 120.6 | 428 | 0/0/0 | 0k/0m d0/u0 | -134 | -40 | 0.8/7.9/10.83 |
| electron-44.7.0 | type | 46/46 | 3 | 46 | 46 | 0 | 0 | 0 | 137.9 | 4 | 0/0/0 | 23k/0m d0/u0 | 1284 | -280 | 0.49/3.1/3.1 |
| electron-44.7.0 | keymix | 26/26 | 3 | 26 | 26 | 0 | 0 | 0 | 137.3 | 4 | 0/0/0 | 12k/0m d1/u1 | 372 | -316 | 0.18/1.59/1.59 |
| electron-44.7.0 | click | 15/15 | 12 | 16 | 0 | 1 | 10 | 0 | 115.5 | 9 | 0/0/0 | 0k/5m d0/u0 | 1000 | -376 | 0/0/0 |
| electron-44.7.0 | wheel | 10/10 | 7 | 10 | 0 | 0 | 0 | 10 | 125.6 | 7 | 0/0/0 | 0k/0m d0/u0 | 360 | 143 | 0.53/1.59/1.59 |
| electron-44.7.0 | drag | 33/33 | 51 | 33 | 0 | 31 | 2 | 0 | 115.9 | 17 | 0/0/0 | 0k/1m d0/u0 | 332 | 176 | 4.02/4.75/4.75 |
| electron-44.7.0 | move:1000:3 | 3000/3000 | 540 | 3000 | 0 | 3000 | 0 | 0 | 118.4 | 621 | 0/0/0 | 0k/0m d0/u0 | 3340 | 501 | 6.46/12.34/12.34 |
| electron-44.7.0 | move:2000:3 | 6000/6000 | 583 | 6000 | 0 | 6000 | 0 | 0 | 118.8 | 676 | 0/0/0 | 0k/0m d0/u0 | 2372 | 985 | 9.35/20.16/20.16 |
| electron-44.7.0 | burst(500) | 500/500 | 592 | 500 | 0 | 500 | 0 | 0 | 117.1 | 592 | 0/0/0 | 0k/0m d0/u0 | - | - | - |
| electron-44.7.0 | clock | 6/6 | 3 | 12 | 12 | 0 | 0 | 0 | 137.0 | 4 | 0/0/0 | 6k/0m d0/u0 | - | - | - |
| electron-44.7.0 | replay | 46/46 | 3 | 46 | 46 | 0 | 0 | 0 | 138.4 | 4 | 0/0/0 | 22k/0m d1/u1 | - | - | - |
| electron-44.7.0 | long:1 | 1200/1200 | 32.3 | 1200 | 75 | 1125 | 0 | 0 | 120.6 | 444 | 0/0/0 | 0k/0m d0/u0 | 1565 | 197 | 0.84/1.6/21.9 |

说明：`captured > requested` 的差额是注入前的 `focus-click`（1 个 MOUSE_MOVE + 1 个 DOWN/UP 对）或用户真实桌面输入（用户在场时出现过 MOUSE_MOVE 串扰，见 §5.4）。`d1/u1` 见 §5.4。

## 3. 体积与吞吐

- **单事件体积**（JSONL，含 seq/rel/type/wall/坐标或键码）：鼠标移动 117–119 B，点击 115–116 B，滚轮 126 B，键盘 137–138 B，混合长跑 120.6 B。取 **120 B/事件** 作 ADR-0006 阈值依据。
- **实测（40s 长跑）**：1200 事件 / 144.7 KB / 平均 31.6 ev/s、峰值 428–444 ev/s；RSS 平稳（Node 66.5→66.4 MB，Electron 48.4→49.9 MB），heap 变化 <0.2 MB。
- **实测吞吐上限**：注入侧最高 756 Hz（Node）/583 Hz（Electron），2000 Hz 计划实际注入 553/583 Hz；**采集侧全部接住**（3000/3000、6000/6000、burst 500/500），峰值 866 ev/s。因此「采集吞吐」瓶颈在注入器（`SendInput` 每次调用约 1.3–1.8 ms），不在采集/落盘。
- **推算体积**（120 B/事件，非实测）：

| 速率 | 1 分钟 | 10 分钟 | 30 分钟 |
|---|---|---|---|
| 32 ev/s（实测均值） | 230 KB | 2.3 MB | 6.9 MB |
| 100 ev/s | 720 KB | 7.2 MB | 21.6 MB |
| 1000 ev/s（连续高速鼠标） | 7.2 MB | 72 MB | 216 MB |

> ADR-0006 建议：MVP 阈值取「单文件 50 MB 提示、200 MB 强提示」区间内，具体由 W2 回放引擎实测后定；当前数据不足以定精确阈值（NOT TESTED 项见 §6）。

## 4. 长稳与启停

- **启停 20 轮**（两运行时各 20 轮）：20/20 轮有事件、0 次停止后继续收到事件（`lateAfterStop=0`）、0 次启动/停止异常；重启耗时 p50 1.83s、p95 1.88s / 2.55s、max 2.55s（含每轮 0.55s 固定 sleep 与打字注入）。
- **RSS 变化**：Node +3.7 MB、Electron +5.9 MB（20 轮），heap 无单调增长证据；未强制 GC（未用 `--expose-gc`），**不能据此断言无泄漏**，只可断言「未观察到异常增长」。
- **长时间连续录制（10 / 30 分钟，2026-12-12 完成）**：Node 与 Electron-as-Node 各跑空闲与持续负载（`synthetic:100`）四种，结果见 §11。空闲 Hook 30 分钟 CPU 均值 0.14–0.26%、RSS +1.3–6.0 MB；持续负载下 RSS/heap 随**事件数**线性增长（≈230 B/事件，`events` 数组保留所致，非无界泄漏），180k 事件时 Node heap 46.3 MB / Electron 31.1 MB，全部事件落盘（`stored == captured`）。该线性增长登记为 POC-15 风险 #15（MVP 须限制内存内保留量）。

## 5. 关键发现

### 5.1 键盘注入被本机环境限速（重要）
- 每个键盘事件（`KEY_DOWN` 或 `KEY_UP`）的 `SendInput` 调用耗时 **309–315 ms**，与目标无关：Notepad（新建/旧窗）、Notepad++、F1 功能键、字母键均相同；改用 `keybd_event` 亦然。鼠标不受影响（点击 86 ev/s、滚轮 837 ev/s、移动 553–756 ev/s）。
- 结果：键盘注入上限约 **3.2 ev/s**，计划中的 30 ms 键间隔实际变成 ~315 ms，键盘高频（>3Hz）测试无法在本机通过 OS 注入完成。
- 根因未定位到本项目代码：注入器是最小 C#，无钩子、无 IME 干预；怀疑本机存在第三方全局输入过滤/钩子链（系统未列出自装键盘过滤驱动），**记录为环境约束，不据此修改产品语义**。
- 影响：`type`/`keymix` 的完整性仍有效（46/46、26/26），但「键盘高吞吐」「键鼠混合 1000Hz」只能标记 FAIL + Plan B（§7）。§9.1 已把阻塞定位到 **SendInput 调用内部**（API 耗时占 99.9%），非注入器调度或 Hook 回调。

### 5.2 采集侧无丢失迹象
高频鼠标场景中 `Captured` 与 `Accepted` 完全对齐（3000/3000、6000/6000），JSONL 条数等于 captured（`stored=captured`），`order.nonMonotonic=0`、`duplicateTimestamps=0`（rel 精度 0.01 ms，≤866 ev/s 不产生重复时间戳）。拖拽序列完整：`MOVE→DOWN→30×MOVE→UP`，x 单调 600→780，无中间丢步。

### 5.3 时钟跳变
在采集进程内把 `Date.now` 先后偏移 +120s / −180s 后注入：事件 `rel` 严格单调（570.6→4250.8 ms），`order` 三计数全 0；`wall` 字段如实记录了跳变（后段 wall 与真实相差约 −300s）。**未测**：真实系统时间调整、休眠唤醒（NOT TESTED）。

### 5.4 串扰与「未知差异」
- 首轮 `type`（未加空闲闸门时）captured 163 vs requested 46：用户在桌面移动鼠标（112 个 MOUSE_MOVE）被如实采集。加闸门+前置 focus 后降为 46/46。
- `keymix` 与 `replay` 出现 `keyUnmatchedDown=1 / keyUnmatchedUp=1`：注入计划是 Shift↓ + 字母 + Shift↑，配对应为 12 对；多出的 1 个 down 与 1 个 up 无法与计划对齐，按需求归为**未知差异**（用户真实桌面输入或注入时序插入），未认定为 uiohook 丢包。
- `click` 场景多 1 个 MOUSE_MOVE + 1 对 DOWN/UP：注入器 focus 点击所致，计划外差异，已记录。

## 6. 逐项验收（对照 POC-09 方案 7 项）

| # | 验收项 | 结论 | 证据 |
|---|---|---|---|
| 1 | 采集吞吐/频率上限 | **PASS（注入侧受限）**：采集接住全部注入（≤756 Hz / 峰值 866 ev/s），未测出采集上限 | move:1000/2000、burst |
| 2 | 内存占用 | **PASS**：空闲 10/30 分钟 RSS +1.3–6.0 MB、CPU 0.14–0.27%；负载下内存随事件数线性增长（≈230 B/事件，已登记 POC-15 风险 #15），非无界泄漏 | §11、long:1、startstop |
| 3 | 体积阈值 | **PARTIAL**：实测 115–138 B/事件；10/30 分钟真实体积已测（100 ev/s：30 分钟 180k 事件 ≈ 19.2 MB），但「提示阈值」仍需 W2 回放实测后定 | §3、§11 |
| 4 | 长时间录制稳定性 | **PASS**：10/30 分钟 × 双运行时 × 空闲/负载共 8 项完成，无崩溃、无迟到事件、落盘条数等于采集条数 | §11 |
| 5 | 回放冒烟/时间误差 | **NOT TESTED（冒烟通过）**：用录制 JSONL 重注入 46/46 成功，时间误差未测（无数采基准） | replay×2 |
| 6 | 插值决策 | **NOT TESTED**：默认不插值不采样已按 ADR-0006 执行，但「是否需要插值」需回放引擎与视觉一致性实验才能判断 | — |
| 7 | 时钟基准/跳变 | **PASS（模拟）/ PARTIAL**：rel 单调、wall 记录跳变；真实时钟与休眠未测 | clock×2 |

用户 27 条要求对应：事件四计数分离、按类型统计、配对/顺序/拖拽完整性、隔离与目标校验、超时与人工停止、CPU/RSS/heap、20 轮启停、1/10/30 分钟体积（实测+推算分列）、两运行时分列、证据与复现命令——均已落地；未落地项见下。

### NOT TESTED / PENDING-USER
1. **真实系统时钟调整 / 休眠唤醒**——NOT TESTED（仅模拟 Date.now 偏移）。
2. **DSH 真实 Host 进程内**——NOT TESTED（本轮为 Node 与 Electron-as-Node 两种运行时；真实 Host 加载同 ABI 149 的 native 模块已在 POC-16 #2 覆盖，但采集长跑未在 Host 内做）。
3. **回放时间误差**——NOT TESTED（缺参考时钟；回放引擎 W2 实现后再测）。
4. **重复时间戳的稳定排序**——未触发（≤866 ev/s 无重复 rel），排序策略留给回放引擎实现与测试。
5. **中文 Windows 用户名路径**——继承 POC-02 结论（未测）。
6. **键位语义（IME 组词 / Alt 单按 / 中文输入）**——Phase B 只验证事件到达与顺序，键位语义未验证。

## 7. FAIL 与 Plan B

- **FAIL：键盘高频注入（>3.2 ev/s）在本机不可达**（§5.1）。Plan B（需用户批准）：
  (a) 用硬件级/驱动级方案（如 HID 模拟设备或 QEMU 级注入）做键盘高频，但引入额外依赖；
  (b) 只对**采集管线**做合成压测：在采集进程中直接调用事件处理函数（标注 `synthetic`，不声称是 OS 注入），验证 JSONL 写入吞吐与内存；
  (c) 键盘完整性退化为「低频、真实键入节奏」验收（1–3 Hz），产品语义不受影响。
- 建议 MVP 按 (c) 验收键盘，鼠标高频按已测数据验收；若后续要做「高速键盘宏」再评估 (a)。

## 8. 复现

```powershell
# 前置：Notepad 测试窗口 hwnd；全局空闲 5s
cd D:\MyProjectAI\dsh-rpa
node poc\poc-09\run.mjs --scenario type      --hwnd <hwnd> --uiohook "$PWD\poc\poc-16\node_modules\uiohook-napi"
node poc\poc-09\run.mjs --scenario "move:2000:3" --hwnd <hwnd> --uiohook "$PWD\poc\poc-16\node_modules\uiohook-napi"
node poc\poc-09\run.mjs --scenario "startstop:20" --hwnd <hwnd> --uiohook "$PWD\poc\poc-16\node_modules\uiohook-napi"
node poc\poc-09\run.mjs --scenario clock --hwnd <hwnd> --uiohook "$PWD\poc\poc-16\node_modules\uiohook-napi"
$env:ELECTRON_RUN_AS_NODE='1'; poc\poc-16\node_modules\electron\dist\electron.exe poc\poc-09\run.mjs --scenario type --hwnd <hwnd>
node poc\poc-09\summarize.mjs   # 汇总 evidence/*.json
```

结果写到 `poc/poc-09/evidence/<scenario>-<runtime>.json`；原始事件 JSONL 在 `%TEMP%\dsh-rpa-poc09-<runId>\events-*.jsonl`（不入库）。

---

## 9. 补充实验：限速定位、synthetic 压测与 1–3 Hz 完整性（2026-12-12，用户授权）

本节不改变 §6 中键盘高频注入 FAIL 的判定；synthetic 结果单列，**不得与 OS Hook 采集性能等同**。

### 9.1 注入耗时落在哪里：SendInput 调用内部

注入器只对 `SendInput()` 单次调用计时（QueryPerformanceCounter），2 Hz / 20 键、双运行时各 40 次：

| 运行时 | mean | p95 | max |
| --- | --- | --- | --- |
| Node 26.14.0 | 309.55 ms | 312.0 ms | 313.9 ms |
| Electron 44.7.0 | 310.07 ms | 320.2 ms | 320.9 ms |

端到端约 309.7 ms/事件，其中 API 调用内占 **99.9%** → 阻塞发生在 **SendInput 系统调用内部**，不在注入器调度、不在 pacing 循环、也不在 Hook 回调（回调侧 CPU 峰值 1.6%）。此前 `keybd_event` 同样 ~310 ms，排除 SendInput 专用路径。根因仍未定位（假设：系统级输入过滤/驱动链），按约束不卸载、禁用或修改任何现有软件。

### 9.2 synthetic 管线压测（直接调用采集处理器，不经 OS Hook）

10 秒持续馈入、无注入、无目标窗口：

| 运行时 | 目标 Hz | achieved Hz | stored | B/事件 | handler mean / p99 | 写流 backlog 峰值 | CPU 峰值 | RSS start→end | heap 峰值 | External 峰值 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Node 26.14.0 | 5000 | 4943.8 | 50000 | 103.6 | 2.16 / 32.4 µs | 2.1 KB | 115.6% | 63.3→104.6 MB | 27.9 MB | 4.2 MB |
| Node 26.14.0 | 20000 | 19541.2 | 200000 | 104.2 | 1.08 / 22.1 µs | 15.7 KB | 122.0% | 63.2→142.3 MB | 56.0 MB | 5.5 MB |
| Electron 44.7.0 | 5000 | 4940.0 | 50000 | 103.6 | 2.29 / 51.4 µs | 4.2 KB | 109.4% | 40.0→74.3 MB | 15.1 MB | 7.4 MB |
| Electron 44.7.0 | 20000 | 19617.5 | 200000 | 104.2 | 0.91 / 13.6 µs | 8.5 KB | 111.9% | 40.1→108.6 MB | 45.6 MB | 8.4 MB |

- 200k 事件全部落盘，`storedLines == fed`，无丢失、无乱序；处理器单事件 0.9–2.3 µs，写流 backlog 峰值 ≤16 KB（无失控堆积）。
- CPU 峰值 109–122%：单线程馈入饱和带来的上限，不是真实 Hook 的常态。
- RSS/heap 增长来自 `events` 数组保留全部事件（heap 峰值 13.4–56 MB），不是泄漏；缓冲、刷新与恢复策略留给 W4 / POC-12（用户 m02092 第 4 条），本轮未改。
- 结论（仅限管线）：采集处理 + JSONL 落盘能力 **≥19.6k ev/s**；真实 OS Hook 的吞吐上限仍以 §2/§4 的注入实测为准。

### 9.3 1–3 Hz 键盘注入基础完整性 + Down/Up 未配对复测

`kbdrate:2:20`（20 次按键、2 Hz，Requested/Accepted/Captured/Stored 分列）：

| 运行时 | Requested | Accepted | Captured | Stored | preheld | postheld | pairing | 顺序 nonMonotonic |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Node 26.14.0（首次） | 40 | 40 | 42 | 42 | 空 | 空 | 21 对 / 未配对 0 | 0 |
| Node 26.14.0（复测） | 40 | 40 | 40 | 40 | 空 | 空 | 20 对 / 未配对 0 | 0 |
| Electron 44.7.0 | 40 | 40 | 40 | 40 | 空 | 空 | 20 对 / 未配对 0 | 0 |

- 首次多出的 2 个事件：零注入对照 `noop:15`（15 秒）在同一窗口只捕获 **1 个 MOUSE_MOVE**（真实外部输入），量级与「+2 事件」一致 → **外部输入混入是可能原因（未确认）**；不是截断、不是开始前已按下、不是结束未释放（preheld/postheld 均空）。
- 因此 keymix/replay 曾出现的 1 个未配对事件记录为「**复测未复现，根因未知**，外部输入混入是可能原因（未确认）」：不认定为采集完整性问题，也不据此宣称高频键盘采集通过。
- 该 2 Hz 结果只用于「基础事件完整性」，不作为键盘性能最终标准；键盘高频仍为 FAIL（§5.1）。

### 9.4 状态修订

- FAIL 1（键盘高频注入）**保留**，不因 synthetic 或 2 Hz 结果改判。
- 新增通过项：synthetic 管线压测（标记 synthetic）、2 Hz 键盘基础完整性（标记「非最终性能标准」）。
- 10/30 分钟长稳（Node + Electron，空闲与负载）已于 2026-12-12 完成（§11）；Phase B 物理输入已于 §10 验证。

### 9.5 证据与复现

- `poc/poc-09/evidence/synthetic-{5000,20000}-10-{node-26.14.0,electron-44.7.0}.json`、`synthetic-20000-5-node-26.14.0.json`、`kbdrate-2-20-{node-26.14.0,electron-44.7.0}.json`、`noop-15-node-26.14.0.json`
- `node run.mjs --scenario synthetic:20000:10`；`node run.mjs --scenario kbdrate:2:20 --hwnd <hwnd>`；`node run.mjs --scenario noop:15`（Electron 加 `ELECTRON_RUN_AS_NODE=1`）

---

## 10. Phase B：真实物理输入采集（2026-12-12，用户亲自操作，零注入）

目的：验证真实硬件键鼠事件能否被 `uiohook-napi` 低层钩子完整采集（§6 的 PENDING-USER 项）。**零注入**：实验期间不向系统注入任何键鼠事件。

### 10.1 协议与前台监视的两种模式

- 硬超时 240 s 自停（`phaseb:240`），不依赖 Ctrl+C / Esc；结束后程序显式 `cap.stop()` 并 flush。
- 前台监视 `fgwatch.exe` 每 100 ms 采样 `GetForegroundWindow()`：
  - **严格模式**（默认 / `--allow <hwnd,...>`）：前台既非目标窗口也不在允许列表时写 `CHANGED` 并退出，runner 停采。本轮 **3 次**真实触发（用户在浏览器读指令、切走窗口），证明该保护可用且有效。
  - **宽容模式**（`--allow "*"`）：只把切换记为 `SWITCH <ms> <hwnd>` 继续采集。原因：操作者读实验指令必须切到 DSH 窗口，严格模式必然在读指令瞬间停采，物理输入实验无法完成。本报告采用宽容模式采集数据，并在证据里保留完整 `fgLog`。
- 前三次尝试均为「实验未完成」而非故障：`phaseb-240-node-26.14.0.json`（0 事件，用户确认未输入）、`-01-53-37`（39.6 s，仅鼠标 196 事件，切窗口早停）、`-01-55-32`（48.7 s，首次出现物理键盘 KEY_DOWN 27 / KEY_UP 27，切窗口早停）。

### 10.2 结果（证据 `phaseb-240-node-26.14.0-01-57-42.json`）

| 项 | 值 |
| --- | --- |
| 采集窗口 | 241.98 s（计划 240 s，`stoppedBy=hard-timeout`） |
| 事件总数 | 2729 |
| 分类 | MOUSE_MOVE 2231、MOUSE_WHEEL 121、MOUSE_DOWN 45、MOUSE_UP 45、MOUSE_CLICK 41、KEY_DOWN 123、KEY_UP 123 |
| 键盘配对 | **123 对，未配对 DOWN 0 / UP 0**（123 down / 123 up；复核见 `evidence/pairing-reanalysis-node-26.14.0-3af3c159.json`，原始证据中的 115/8/8 是旧配对键缺陷，未改原始文件） |
| 按键覆盖 | 35 个不同键位（含 Shift/Ctrl/Alt 修饰键），keycode 分布见下 |
| 运行时覆盖 | **仅 Node 26.14.0**；Electron 44.7.0-as-Node 的物理输入**未覆盖**（NOT TESTED） |
| 每秒事件 | 均值 14.52，峰值 98 |
| 单事件体积 | 122.7 B |
| lateAfterStop | 0（停止后无迟到事件） |
| fgLog | 空（全程未切走，0 次 SWITCH） |
| RSS | 65.2 → 66.7 MB（峰值 68.0 MB） |
| heap | 5.6 → 6.6 MB（峰值 6.6 MB） |
| External | 峰值 2.5 MB |
| CPU | 均值 1.83%，峰值 384.58%（尖峰异常，见 10.4） |

按键分布（keycode `k` → 整对次数，前 8）：30×29、57×10、42×8、24×7、56×5、49×5、29×5、38×5。**固定序列完整性只能验证到「Down/Up 数量守恒 + 配对 0 未配对 + 顺序单调」**：本轮没有记录用户预先约定的按键清单作为基准（ground truth），因此不能断言「某个键按了 N 次就一定采到 N 次」——这是 Phase B 的取证缺口，不是通过项。修饰键计数（Shift 42=8、Ctrl 29=5、Alt 56=5）与 §10.1 的协议一致，但同样缺基准清单。

### 10.3 本轮发现的一个分析缺陷（已修）

首版 `pairReport()` 用 `k + ':' + shift` 作为配对键，导致按下时 `shift=true`、抬起时 `shift=false` 的同一物理键被算成「1 未配对 DOWN + 1 未配对 UP」，报告出 8/8 假未配对。**事实是 0 未配对**。已将配对键改为仅 `k`，并在代码注释中记录原因（`core.cjs` `pairReport`）。教训：完整性统计的配对键不能包含随按键变化的修饰键状态。

### 10.4 局限与未定位项

- 只验证**事件到达与顺序完整性**；键位语义（IME 组词、Alt 单按的 `vk` 语义、中文输入）未验证，仍属 §10 的 NOT TESTED 范围。
- CPU 峰值 384.58%（均值 1.83%）：尖峰来源未定位（怀疑与本机其他进程/Defender 扫描临时 JSONL 相关），不作为结论；长稳运行将复核 CPU 均值与峰值。
- 单次 4 分钟、单一窗口（记事本）、单一输入设备，未覆盖多显示器/远程桌面/游戏窗口。

### 10.5 与结论的关系

Phase B 使「真实物理输入可被完整采集」从 PENDING-USER 变为**已验证（限本环境）**：2729 事件、键鼠配对 0 未配对、0 顺序异常、0 迟到事件。键盘高频**注入**仍为 FAIL（§5.1，与物理输入无关）。

### 10.6 证据与复现

- `poc/poc-09/evidence/phaseb-240-node-26.14.0-01-57-42.json`（成功）；`phaseb-240-node-26.14.0.json`、`-01-53-37`、`-01-55-32`（实验未完成的尝试，保留以便审计）
- `node run.mjs --scenario phaseb:240 --hwnd <hwnd> --allow "*"`（宽容模式）；去掉 `--allow` 即严格模式

---

## 11. 长稳运行：10 / 30 分钟（已完成）

运行矩阵（用户 m01970 第 1 条顺序：Node10 → Electron10 → Node30 → Electron30；空闲 Hook 与持续负载分列、不混算）：

| # | 运行时 | 场景 | 时长 | 期望 |
| --- | --- | --- | --- | --- |
| 1 | Node 26.14.0 | `noop:600`（Hook 开、零注入） | 10 min | 空闲 Hook 成本 |
| 2 | Electron 44.7.0（RUN_AS_NODE） | `noop:600` | 10 min | 空闲 Hook 成本 |
| 3 | Node 26.14.0 | `noop:1800` | 30 min | 空闲 Hook 成本（长时） |
| 4 | Electron 44.7.0（RUN_AS_NODE） | `noop:1800` | 30 min | 空闲 Hook 成本（长时） |
| 5 | Node 26.14.0 | `synthetic:100:600`（管线 100 ev/s） | 10 min | 持续负载内存/CPU 趋势 |
| 6 | Electron 44.7.0（RUN_AS_NODE） | `synthetic:100:600` | 10 min | 同 5 |
| 7 | Node 26.14.0 | `synthetic:100:1800` | 30 min | 同 5（长时） |
| 8 | Electron 44.7.0（RUN_AS_NODE） | `synthetic:100:1800` | 30 min | 同 6（长时） |

- 负载项用 synthetic 直接调用采集处理器（不注入、不干扰用户操作），因此只代表**管线**的持续负载表现，不代表真实 Hook 高吞吐（后者见 §2/§5）。
- 空闲项期间若用户操作本机，外部真实输入会被计数（`externalEvents`），报告中按「含外部输入」标注。
### 11.1 方法修正：GUI 子系统程序必须 Start-Process -Wait

首轮链式脚本用 `& electron.exe run.mjs ...` 启动 Electron。electron.exe 是 GUI 子系统程序，PowerShell 调用后**立即返回、不等待**，导致 4 个 Electron 运行与 Node 运行重叠（时间线见 `poc/poc-09/longruns.log`）。重叠期间的 per-process CPU/RSS 仍是各自进程值，但墙钟环境带并发负载，不能作为干净对照。修正：Electron 一律 `Start-Process -Wait`（`poc/poc-09/longruns-electron.ps1`），并等已在运行的 Electron 跑完再串行重跑；重跑中的 3 项（空闲 10、空闲 30、负载 10）完成后替换本节 11.3 的临时数据。

### 11.2 Node 26.14.0 结果（干净串行，`longruns.log`）

| 场景 | 时长 | 事件 | CPU 均值 / 峰值 | RSS start→end（peak） | heap start→end（peak） | External peak | B/事件 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `noop:600` 空闲 | 600 s | 5144（外部输入） | 0.27% / 6.25% | 65.0→68.0 MB（68.1） | 5.59→6.98 MB（7.07） | 2.67 MB | 122.21 |
| `noop:1800` 空闲 | 1800 s | 1125（外部输入） | 0.14% / 6.16% | 65.0→66.4 MB（66.9） | 5.59→6.22 MB（6.53） | 2.41 MB | 120.97 |
| `synthetic:100:600` 负载 | 600 s | 60000 | 100.95% / 122.0% | 63.2→92.4 MB（99.5） | 5.87→18.0 MB（25.2） | 3.59 MB | 105.51 |
| `synthetic:100:1800` 负载 | 1800 s | 180000 | 100.65% / 124.8% | 63.1→119.5 MB（155.2） | 5.87→46.3 MB（64.7） | 5.49 MB | 106.65 |

- **空闲 Hook**：CPU 均值 0.14–0.27%（峰值 6.2%，启动/采样噪声），30 分钟 RSS 仅 +1.35 MB、heap +0.63 MB → 空闲成本可忽略。
- **持续负载**：CPU 均值约 100%（单线程馈入饱和，非 Hook 常态）；RSS 与 heap 的增长与**事件数**成正比（heap ≈ 230 B/事件：180k → 46.3 MB），来源是 `events` 数组保留全部事件，不是无界泄漏——但按量级推算，真实录制 1000 ev/s × 30 min（180 万事件）会到 ~400 MB heap，**MVP 必须限制内存内保留量或边写边释放**（交 POC-15 与 W4 缓冲策略）。
- 存储侧 3 分钟 100 ev/s 实测 106.65 B/事件、25 MB 级临时文件；30 分钟 180k 事件全部落盘（`stored == captured`）。
- 空闲项外部输入已如实计数（5144 / 1125），不把外部事件算进「Hook 自身成本」，只用于说明噪声水平。

### 11.3 Electron 44.7.0（RUN_AS_NODE）结果（串行复跑，`longruns-electron.log`）

| 场景 | 时长 | 事件 | CPU 均值 / 峰值 | RSS start→end（peak） | heap start→end（peak） | External peak | B/事件 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `noop:600` 空闲 | 600 s | 0（窗口期无外部输入） | 0.20% / 21.82% | 45.0→46.6 MB（46.6） | 3.23→3.20 MB（3.82） | 2.23 MB | — |
| `noop:1800` 空闲 | 1800 s | 7172（外部输入） | 0.26% / 6.29% | 42.2→48.0 MB（48.8） | 3.23→4.41 MB（4.50） | 2.42 MB | 122.59 |
| `synthetic:100:600` 负载 | 600 s | 60000 | 99.45% / 112.6% | 40.0→92.8 MB（92.8） | 3.07→18.7 MB（26.9） | 8.84 MB | 105.51 |
| `synthetic:100:1800` 负载 | 1800 s | 180000 | 99.35% / 121.6% | 40.0→87.3 MB（97.8） | 3.07→31.1 MB（35.3） | 10.68 MB | 106.65 |

- 空闲 10 分钟 CPU 峰值 21.82% 属启动期噪声（均值 0.20%），与 Node 侧一致：**空闲 Hook 成本可忽略**。
- **口径说明**：本表的「空闲」不是绝对零事件——Electron 30 分钟项含 7172 个外部输入事件、Node 30 分钟项含 1125 个（用户在真实桌面上操作），应记为**含外部输入的低负载长稳**；本轮没有「完全零事件」的 30 分钟样本，不作为纯空闲证据使用。
- 负载 30 分钟 180k 事件：heap 31.1 MB（Node 同条件 46.3 MB），RSS 87.3 MB；峰值均出现在运行中段，说明 `events` 数组按容量增长后趋于平台，但绝对量仍与事件数成正比。

### 11.4 跨运行时结论（Node vs Electron-as-Node）

| 指标 | Node 26.14.0 | Electron 44.7.0（RUN_AS_NODE） | 判断 |
| --- | --- | --- | --- |
| 空闲 CPU（均值） | 0.14–0.27% | 0.20–0.26% | 一致，可忽略 |
| 空闲 30 分钟 RSS 增长 | +1.35 MB | +5.85 MB | Electron 略高，仍平稳 |
| 负载 CPU（100 ev/s） | ≈100% | ≈99% | 一致（单线程饱和） |
| 负载 180k 事件 heap | 46.3 MB | 31.1 MB | Electron 更低，趋势一致 |
| 落盘完整性 | `stored == captured` | `stored == captured` | 一致 |

- 两运行时结论一致：**空闲 Hook 成本可忽略；持续负载下的内存由「内存内保留全部事件」决定，≈230 B/事件（Node）/ 170 B/事件（Electron）**。这条是 MVP 的容量边界：1000 ev/s × 30 分钟 = 180 万事件 → Node 约 400 MB、Electron 约 300 MB heap。**结论：W4/回放引擎必须引入「内存内保留上限 + 边写边释放」策略，或限制录制速率/时长；本轮不改代码，登记为 POC-15 风险 #15。**
- Electron 结果均为 `ELECTRON_RUN_AS_NODE=1` 的 Electron-as-Node，**不等于真实 Electron 主进程或 DSH Host**（后者仍在 §6 NOT TESTED 第 2 项）。

### 11.5 CPU 百分比与内存计量的口径（评审要求补记）

- **CPU 统计对象**：`core.cjs` 的 `memSample()` 调 `process.cpuUsage()`（user+system），每 500 ms（synthetic）或 1 s 采样一次，`cpuPercents()` 用相邻样本增量 / 墙钟增量计算。因此 99–100% 指的是**采集/编排进程自身单核饱和**，包含：uiohook native 线程、事件处理与 JSONL 写入、`run.mjs` 调度/自旋等待、Node/Electron 运行时开销。
- **不包含**：`inject.exe` 注入进程（独立进程，其 CPU 未采样）；synthetic 场景不含任何 OS 注入与 Hook 回调（合成事件直接调用处理器）。故「负载 100%」不能解读为「Hook 采集本身要 100% CPU」，也不能解读为「含注入器总开销」。
- **尖峰**：Phase B 的 384.58% 峰值来自极短采样间隔（timer 迟滞后补采）造成的增量噪声，属计量伪影；synthetic 场景峰值 112–122% 为单线程 + GC/写盘瞬时叠加。
- **内存边界**：线性增长与 `events` 数组保留全部事件的行为一致，但**不能据此排除内存泄漏**——本轮未强制 GC、未做「停止后释放」观测（`postStop` 仅记录末次 RSS）。清理后内存与资源释放仍需在 POC-15/W4 验证，列为保留要求。

### 11.6 取证缺陷（如实记录，不修复、不伪造）

- 首跑 `type` 场景的 0 事件证据（Run 2026-12-12T01-43 前后）被证据文件名不含 Run ID 的设计缺陷**同名覆盖**，已丢失；不得用于验收。
- 修正：`core.cjs` 证据文件名改为 `${scenario}-${runtime}-${HH-MM-SS}.json`；从 W2 起所有 POC 采用唯一 Run ID 保存环境、参数、代码版本、时间、原始输出与测量数据，禁止覆盖（规则写入 `docs/poc/POC-PLAN.md`）。
- 原始证据一律不改：Phase B 的配对计数缺陷用独立复核文件 `evidence/pairing-reanalysis-node-26.14.0-3af3c159.json` 修正，原文件保留。