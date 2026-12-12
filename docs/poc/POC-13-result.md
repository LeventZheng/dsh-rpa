# POC-13 结果：键盘语义与 Foreground 布局转换（A 阶段）

> 剧本：`docs/poc/POC-PLAN.md` 的 POC-13。本文件只记录 **A 阶段**（纯逻辑/映射/单键实验），B（人工物理输入）/C（第二键盘布局）未执行。
> 实验代码（eXPERIMENT，不进入正式模块）：`poc/poc-13/`（capture.mjs、kinject.exe、kbdprobe.cs/exe、map-evidence.mjs）。
> 环境：Windows 11 25H2，Node 26.14.0；显示器基线 2×1920×1080 @100%（与计划假设的 150% 不同，见 POC-14）。

## 1. 逐项状态

| # | 验收项 | 状态 | 证据 |
|---|---|---|---|
| 1 | Hook 事件字段清单（`uiohook-napi` 1.5.5，Windows） | **PASS** | `evidence/20261212T1409-8b246e.json`（事件原样 JSON）|
| 2 | KeyCode 语义与来源（VC_* / scan / VK） | **PASS** | 源码 `uiohook-napi/libuiohook/src/windows/input_helper.c:293-340`、`include/uiohook.h:236-293` + `evidence/map-20261212T1413-e32945.json` |
| 3 | Down/Up 配对不依赖修饰键（Shift↓A↓Shift↑A↑） | **PASS** | `evidence/20261212T1407-7cb2e5.jsonl` 第 8-11 条；`capture-...-8b246e.json` 配对 keyPairs=39/39、0 未配对 |
| 4 | 长按自动重复 vs 真正未配对 | **PARTIAL** | 未执行长按 2s 场景（B 阶段人工按键时采集）|
| 5 | 左右修饰键 / 扩展键 / 小键盘 / 功能键 / OEM 身份区分 | **PASS** | 映射表：RCTRL=0x0E1D、RALT=0xE038、RWIN=0xE05C、APPS=0xE05D、NUMPAD0=0x52、NUMPAD5=0x4C、OEM_102=0x56、MEDIA_PLAY=0xE022、VOLUME_UP=0xE030、BROWSER_BACK=0xE06A |
| 6 | ToUnicodeEx 用前台线程键盘布局转换 | **PASS** | `kbdprobe map`：布局 zh-CN `0x08040804`=134481924（HKL 134481924 / 67699721=en-US），'a'→'a'、Shift+'a'→'A'、Caps+… 正确 |
| 7 | ToUnicodeEx `wFlags bit2`（0x4）状态副作用 | **PASS** | 53 个键 × flags=0 / flags=4 两次输出**逐字节相同**，stateChanged=0，deadState 全 0（`kbdprobe matrix`，`evidence/20261212T1407-7cb2e5.jsonl`）|
| 8 | IME 中文提交文本 | **NOT TESTED** | 按 ADR-0005 推迟 W3（本 POC 不把 ToUnicodeEx 当 IME 方案）|
| 9 | 性能口径（p99 范围/样本/运行时） | **PASS** | 纯映射函数 10000 次：p50 0.7–0.8µs、p95 0.9–1.0µs、p99 3.8–16.9µs、max 1.2–3.6ms；与完整采集链路（POC-09 的 42.9µs/事件）**分开记录** |
| 10 | 不持久化真实键盘输入 | **PASS** | 仅记录预定义测试 token 派生的事件；测试期间 DSH 输入框内容未落盘（见 §5 事件）|

## 2. 关键结论（字段与语义）

- `uiohook-napi` 的 Windows keydown/keyup 事件对象**只有 7 个字段**：`type`、`time`、`altKey`、`ctrlKey`、`metaKey`、`shiftKey`、`keycode`。
  **没有** `rawcode`、`scanCode`、`mask`、`button` 等字段（`addon.c:61-72` 只导出 keycode）。TS 声明（`dist/index.d.ts`）同样没有 rawcode → 在 JS 层**无法获得 VK**。
- `keycode` **不是 Windows 扫描码**，而是 libuiohook 自己的 `VC_*` 常量：`keycode_to_scancode()`（`input_helper.c:293`）实际取 `keycode_scancode_table[vk_code][0]`，第一列是 `VC_*`（`uiohook.h:236-293`）。`rawcode = kbhook->vkCode` 只存在于 C 侧（`input_hook.c:219-220`），未暴露。
- **VC_* 编码不自洽**（上游库问题，必须记录）：`VC_HOME=0x0E47`、`VC_END=0x0E4F`、`VC_INSERT=0x0E52`、`VC_DELETE=0x0E53`、`VC_PAGE_UP=0x0E49`、`VC_CONTROL_R=0x0E1D`，但 `VC_LEFT=0xE04B`、`VC_UP=0xE048`、`VC_RIGHT=0xE04D`、`VC_DOWN=0xE050`。同一批扩展键出现 `0x0Exx` 与 `0xE0xx` 两种编码 → 任何"去 E0 前缀"的规范化都必须两种都处理。
- 注入侧（`kinject.exe`，SendInput）用 `vk:scan` token，`scan ≥ 0xE000` 时去 `0xE0` 前缀并置 `KEYEVENTF_EXTENDEDKEY`：实测 A=0x1E、Q=0x10、Z=0x2C、;=0x27、F1=0x3B、F12=0x58 与捕获 keycode 完全一致（对非扩展键 keycode==scan）。
- 字符转换：`ToUnicodeEx(vk, scan, keyState[256], out, 8, wFlags=0, HKL=前台线程布局)` 在本机 zh-CN 布局下对字母/数字/OEM 键转换正确；`VK_DIVIDE` 必须去 `E0` 前缀（scan 0x35 → `/`，0xE035 → 无字符）；`VK_PACKET(0xE7)`、`VK_PROCESSKEY(0xE5)` 无字符（符合预期，IME 键）。
- 修饰键状态：`shiftKey` 只在按住期间为 true（Shift↓ 后 A↓/1↓/;↓ 均 true），Down/Up 配对用 keycode 配对不受影响（39/39）。

## 3. 时间与投递

- `time` 是**单调毫秒**（≈系统 uptime ms，如 1940535828），非 epoch。
- 异步发送（`spawn` 不阻塞）下投递延迟实测 ≈4.3ms（99µs–8.6ms）；`spawnSync` 会让 libuv 阻塞主线程，事件全部堆到子进程退出后才回调 → **必须异步**。
- 78 个事件跨 28.5s ≈ 360ms/事件，根因同 POC-09：**单次 SendInput ≈309ms**（键盘事件经 `OpenInputDesktop` 同步，见 POC-09 §11.1）；hook 自身采集能力不受影响。

## 4. 风险与 Plan B

- 风险 1：VC_* 编码不自洽 → 正常化层需同时接受 `0x0Exx`/`0xE0xx`，且**不能**从 keycode 反推 VK；映射表必须显式、可测试（W1 设计已要求）。Plan B：自建 keycode→(name, scan, extended) 表，覆盖矩阵中 53 键 + 媒体/OEM 扩展键。
- 风险 2：`rawcode/VK` 不可得 → 若未来需要按 VK 匹配（快捷键），只能由正常化表反推；W1 设计已按"keycode 为主"落定。
- 风险 3：注入 `LWIN` 会弹出开始菜单抢走前台（本次实测：55/78 个事件发送时前台已非测试窗口）。**结论：实验/回放不得注入 Win/系统键，除非有专门的"系统键白名单+前台守卫"策略**；采集脚本已改为每次发送前重校焦点、丢失即 abort。

## 5. 安全事件记录

- 本次实验期间注入的 `LWIN` 触发开始菜单，随后落在 DSH 窗口的前台。测试 token 仅 `d/u:65:30、d/u:81:16、…、d/u:91:5B`（无文本含义），未执行任何快捷键组合，未造成操作。事后 EditableState 无法确认，按"失焦即风险"记录。
- 已加固：`capture.mjs` 发送前校验前台窗口（`find-window.ps1 -FocusId <hwnd>`），每次发送前重校，不匹配立即 abort（本次 0 abort，因为重新聚焦成功）——但仍不改变"不要注入系统键"的结论。

## 6. 待人工（B 阶段）

- 长按 2s：重复 KeyDown 与最终 KeyUp 的配对/重复判定。
- 真实物理按键（专用测试窗口，预定义按键）：与注入路径的字段对比。
- C 阶段（第二键盘布局）未获批 → 保持 NOT TESTED。
