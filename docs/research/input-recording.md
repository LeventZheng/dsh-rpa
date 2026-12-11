# 桌面端人工键鼠录制技术调研（DSH 插件内落地）

> 调研对象：DSH Desktop `0.2.2-rc.5`（Electron `44.7.0` / Node `24.21.0` / Chrome `152`）+ 本机 profile 插件生态；目标是在**插件内**实现"人工操作 → 事件流 → 可回放脚本"。
> 方法：只读。① 用 `ELECTRON_RUN_AS_NODE` 实测宿主运行时；② 解包 npm `uiohook-napi@1.5.5` 全量读 C 层与 JS 层源码；③ `gh api` 取仓库 README/issues/tags/releases；④ Microsoft Learn 原文取常量与约束原文；⑤ 读本机已装 `@momasiku/dsh-pilot@0.7.7` 作为"纯 PowerShell/Win32 路线"的现成样本。
> 标注约定：**✅ 已确认**（附链接或 `文件:行号`）／**🟡 推测**（有间接证据、未逐行证实）／**🔬 需 POC**。所有链接访问日期均为 **2026-12-11**。

## 结论速览

1. **原生 addon 在本机的安装形态已验证，但"在 Electron 进程内加载"未验证。** profile 里已存在 prebuilt 原生 addon（`node_modules\@img\sharp-win32-x64\lib\sharp-win32-x64-0.35.5.node`，443,904 B），证明"npm 包 + 平台可选包 + `.node`"能进 profile；`uiohook-napi` 是 `prebuildify --napi` 产出的 N-API 二进制（`package.json:25`），本机 `napi 10` / `modules 149`，**理论上不需要编译工具链，也理论上不需要为 Electron 重编译**——但这条是本次调研唯一必须用 POC 拍死的硬前提（Electron 官方只承诺"ABI 不同需重编译，prebuilt 例外"）。✅/🔬
2. **uiohook-napi 能录"键与指针"，不能录"字符"。** `keychar` 在 Windows 上恒为 `CHAR_UNDEFINED`（`input_hook.c:221`、`:263`），`keyboard_event_data` 只有 `keycode/rawcode/keychar` 三个 uint16（`uiohook.h:88-95`），**没有 flags 字段**，拿不到扫描码扩展位、也拿不到注入标记。中文录入必须走第二条路（第 6 节）。
3. **uiohook 的工程细节比"自己写 SetWindowsHookEx"成熟**：钩子线程自带消息泵（`input_hook.c:688`）、线程优先级提到 `TIME_CRITICAL`（`uiohook_worker.c:88`）、前台切换时自动探测 UIPI 并用 `GetAsyncKeyState` 重建修饰键与锁定键状态（`input_hook.c:93-131`、`:614-623`）。代价是 JS 侧经 TSFN 收事件、队列**无界**（`addon.c:197` 的 `max_queue_size=0`）。
4. **`dsh-pilot` 没有录制能力**：全包 grep `SetWindowsHookEx` / `WH_KEYBOARD_LL` / `GetAsyncKeyState` / `WM_INPUT` / `uiohook` **零命中**；它只有截屏、`mouse_event`/`keybd_event` 注入、UIA 枚举。它能复用给录制路线的只有三样：常驻 worker 的 stdin/stdout 行协议、全局热键（Esc）注册样板、`IsPasswordProperty` 密码框判定。
5. **坐标一致性是录-放最大的隐式风险**：宿主主进程是 per-monitor DPI aware（awareness=2），本机两块屏都是 96 dpi、无负坐标（`(0,0)-(3840,1080)`）；一旦换到 150% 缩放或左侧副屏（负坐标），录制坐标、`GetDpiForWindow`、`SendInput` 的 `0..65535 + MOUSEEVENTF_VIRTUALDESK` 归一化必须共用同一个坐标系，否则回放偏 1px～整屏。
6. **推荐混合路线**：A（uiohook-napi）采事件、B（PowerShell/C# 子进程）做密码框识别/窗口语义/回放注入、中文走剪贴板；理由见第 8 节。
7. **三个 POC 必做**：① Electron 主进程 `require` `.node` 成功且事件能进渲染进程；② 中文输入法激活时低级钩子看到的是真 `vkCode` 还是 `VK_PROCESSKEY`；③ 150% 缩放 + 负坐标布局下录放 1px 级一致性。

---

## 1 宿主事实（先核实）

### 1.1 版本与运行时

| 项 | 实测值 | 证据 |
| --- | --- | --- |
| 桌面端版本 | `0.2.2-rc.5`（FileVersion）／`0.2.2.0`（ProductVersion） | `D:\Software\DeepSeek Harness.exe` 文件属性 ✅ |
| node | `24.21.0` | `ELECTRON_RUN_AS_NODE=1` 跑 `process.versions` ✅ |
| electron | `44.7.0` | 同上 ✅ |
| chrome | `152.0.7977.130` | 同上 ✅ |
| v8 | `15.2.124.28-electron.0` | 同上 ✅ |
| ABI（modules） | `149` | 同上 ✅ |
| N-API（napi） | `10` | 同上 ✅ |
| libuv / icu / unicode | `1.52.1` / `78.2` / `17.0` | 同上 ✅ |

取数方式（`D:\Software\DeepSeek Harness.exe` 是 GUI 子系统程序，直接跑 `--version` 无 stdout，必须借 `ELECTRON_RUN_AS_NODE`）：

```powershell
$psi=[System.Diagnostics.ProcessStartInfo]::new($env:DSH_NODE_EXECUTABLE)
$psi.ArgumentList.Add('-e'); $psi.ArgumentList.Add('console.log(JSON.stringify(process.versions))')
$psi.Environment['ELECTRON_RUN_AS_NODE']='1'; $psi.UseShellExecute=$false
$psi.RedirectStandardOutput=$true; $psi.RedirectStandardError=$true
$p=[System.Diagnostics.Process]::Start($psi); $p.StandardOutput.ReadToEnd(); $p.WaitForExit()
```

> 注意：`DSH_NODE_EXECUTABLE` 指向的就是 Electron 主程序本身；`ELECTRON_RUN_AS_NODE=1` 让它退化成纯 Node。上面这套拿到的 `node`/`napi` 就是**插件进程真实能用的 ABI 环境**，比读 `package.json` 的 `engines` 可靠。✅

### 1.2 插件形态（决定"原生 addon 能不能进插件"）

profile 路径 `C:\Users\leo\.dsh\profiles\desktop`：`package.json`（1,424 B，`dsh.profile.bundles` 17 项）、`pnpm-lock.yaml`（97,427 B）、`pnpm-workspace.yaml`（139 B）、`cordis.yml`（223 B）、`cordis.patch.yml`（965 B）、`node_modules`（pnpm 布局，`.pnpm` 存在）。✅

- 插件 = **npm 包**，宿主按 **cordis** 装载（`cordis.yml` + `cordis.patch.yml` 的 patch 由 bundle 自带）。✅
- 插件侧代码是 **ESM**（样本 `@momasiku/dsh-pilot` 的 `package.json` 有 `"type": "module"`，入口 `lib/index.js`）。✅
- **原生 addon 先例存在**：`node_modules\@img\sharp-win32-x64\lib\sharp-win32-x64-0.35.5.node`（443,904 B，pnpm 平台可选包形态，由 profile 内某插件间接引入，本次未逐一溯源依赖链）。这条是"`.node` 能在本 profile 里存在并被 `node-gyp-build` 一类 loader 找到"的直接证据。✅
- 🔬 **但"能在 DSH 的 Electron 进程里 `require` 成功"没有任何本地证据**——`.node` 存在 ≠ 被加载过。这是 POC 第一项。

### 1.3 宿主进程 DPI awareness（决定录制坐标单位）

用 `GetWindowThreadProcessId` + `GetProcessDpiAwareness` 实测 DSH 进程：

| pid | awareness | 含义 |
| --- | --- | --- |
| 350404（主进程） | `2` | `PROCESS_PER_MONITOR_DPI_AWARE` ✅ |
| 52768 | `2` | 同上 ✅ |
| 71152 | `0` | `PROCESS_DPI_UNAWARE` ✅ |

推论：宿主主进程是 per-monitor aware，所以**从宿主侧看到的坐标与 `EnumDisplayMonitors` 返回的屏幕矩形都是物理像素**，`GetDpiForWindow` 会返回该窗口所在显示器的真实 DPI。🔬 但"钩子回调里拿到的 `pt.x/pt.y` 到底走哪套坐标"仍要用 POC 对齐（见 5.1）。

### 1.4 显示器实测（本机基线）

`SetProcessDpiAwarenessContext(-4)` 后 `EnumDisplayMonitors` + `GetDpiForMonitor`：

| 设备 | 位置 | DPI | 备注 |
| --- | --- | --- | --- |
| `\\.\DISPLAY35` | `(0,0)-(1920,1080)` | 96（100%） | primary ✅ |
| `\\.\DISPLAY36` | `(1920,0)-(3840,1080)` | 96（100%） | 右侧副屏 ✅ |

虚拟桌面原点 `(0,0)`、尺寸 `3840x1080`。**本机既无缩放也无负坐标** → 第 5 节两类风险的现场复现条件不具备，必须靠改缩放/换布局或虚拟机来验。🔬

### 1.5 已有样本：`dsh-pilot@0.7.7` 到底有没有录制能力

全包 grep（`lib/**` 与 `lib/scripts/**`）对 `SetWindowsHookEx`、`WH_KEYBOARD_LL`、`WH_MOUSE_LL`、`GetAsyncKeyState`、`WM_INPUT`、`uiohook` **零命中**。✅ 它实际具备的是：

| 能力 | 实现 | 证据 |
| --- | --- | --- |
| 常驻 worker | `desktop-worker.ps1` 读 stdin 一行一个 base64 JSON 请求，回一行 JSON；文件头注释自承"0.9s 冷启动" | `lib/scripts/desktop-worker.ps1:3-5`、`:37` ✅ |
| DPI 设置 | `SetProcessDpiAwarenessContext(-4)` | `lib/scripts/_dsh-win32.ps1:34-36`、`:50-55` ✅ |
| 屏幕枚举 | `EnumDisplayMonitors` + `GetMonitorInfo` | `lib/scripts/_dsh-win32.ps1:245-266` ✅ |
| 全局热键 | `RegisterHotKey` / `UnregisterHotKey` P/Invoke | `lib/scripts/_dsh-overlay.ps1:112-113` ✅ |
| Esc 兜底 | `RegisterHotKey($hwnd, 1, 0, 0x1B)`，`WM_HOTKEY(0x0312)` 里 `Stop-Takeover` | `_dsh-overlay.ps1:429`、`:594-597` ✅ |
| 消息泵样板 | `HwndSource.FromHwnd` + `AddHook`，`Dispatcher::Run()` | `_dsh-overlay.ps1:594-597`、`:651` ✅ |
| 密码框识别 | 缓存 `IsPasswordProperty`，命中即读 `ValuePattern` 取值 | `lib/scripts/_dsh-uia.ps1:44`、`:76`、`:80` ✅ |
| 进程管理 | `spawn` 子进程、`timeoutMs=20000` 超时、异常 `kill` | `lib/index.js:3`、`:36`、`:164` ✅ |

结论：它是**回放侧**样本（注入 + 语义 + 热键），录制侧要从零写。✅

---

## 2 候选方案总表

三条主路线 + 一条混合路线。所有"延迟/丢失"数字除标注外均为 🟡 估算，需实测。

| 维度 | **A. Node 原生 addon（uiohook-napi）** | **B. 独立 PowerShell/C# 子进程（SetWindowsHookEx）** | **C. 独立 Python（pynput）子进程** |
| --- | --- | --- | --- |
| 事件来源 | C 层 `WH_KEYBOARD_LL`/`WH_MOUSE_LL` → TSFN → JS 回调 | 自写 LL 钩子 → `[Console]::Out.WriteLine` JSON | pynput → `Listener` 回调（OS 线程） |
| 启动延迟 | 装载 addon + `hook_enable` 等 cond，估 50–200 ms 🔬 | **~0.9 s 冷启动**（`desktop-worker.ps1:3-5` 注释自承）✅ + `Add-Type` C# 编译（秒级，可预热） | 解释器冷启动 + `pip` 依赖导入，估 300–800 ms 🔬 |
| 事件吞吐上限 | TSFN 队列**无界**（`addon.c:197`），JS 侧不排空 → 内存涨、延迟累积；实测量级未知 🔬 | stdout 一行一 flush + PowerShell 对象/JSON 序列化，估 1–3k evt/s 🟡 | 回调在 OS 线程直接跑，**回调里做重活会冻结全系统输入**（pynput 文档明说）✅ |
| 事件丢失风险 | 低（C 层轻，仅入队）；但系统 `LowLevelHooksTimeout` 到点会**静默摘钩** | 中（PS 管道 + 序列化抖动，LL 钩子超时更容易触发） | 中（回调重则超时；pynput 明确"收不到其他进程注入的虚拟事件"）✅ |
| 权限 | 与宿主同完整性级别；**录不到管理员窗口/安全桌面** | 同左（dsh-pilot 已按普通权限跑） | 同左 |
| 打包 | npm 包 + `prebuilds/`，pnpm 可选平台包；**无需工具链** 🔬 | 随插件发 `.ps1`/`.cs`；需目标机有 Windows PowerShell 5.1 | 需目标机有 Python + `pip install pynput`（**本机未装**，`import pynput` → `ModuleNotFoundError`）✅ |
| 崩溃隔离 | ❌ 与宿主同进程，addon 崩 = 宿主崩（上游有"worker 结束后监听失效"#57、"与 Electron 一起用会崩"#24、"退出报错"#9） | ✅ 独立进程，挂了不影响宿主（dsh-pilot 有 restart/kill 样板） | ✅ 独立进程 |
| 与 Electron 主线程关系 | TSFN 回调在**主线程/JS 线程**执行 → 采集逻辑必须极轻、只入环形缓冲 | 完全无关（stdio 通信） | 完全无关 |
| UI 卡顿影响 | 有（JS 事件循环堵 → 丢/滞后） | 无 | 无 |
| 额外运行时 | 无 | Windows PowerShell（系统自带） | Python 3.x（**额外**） |
| 备注 | 键鼠都已覆盖 | 需要自己处理 UIPI/修饰键重建（约 100 行 C#） | pynput 在 Windows 上限制最多 |

补充第 4 条路线 **D（混合，推荐）**：A 采事件 → 宿主侧持久化；密码框/窗口语义/最终回放走 B（复用 dsh-pilot 的 UIA + 注入通道）。优点：采集零额外运行时、语义层零 addon 风险；缺点：两套坐标系与两套生命周期要打通。

---

## 3 uiohook-napi 深挖

### 3.1 包与发布形态

| 项 | 事实 | 证据 |
| --- | --- | --- |
| 版本 | `1.5.5`（npm 发布时间 `2026-03-21T18:30:40.043Z`） | `package.json:3`、npm registry `time` ✅ |
| 许可 | 包 MIT；内嵌 `libuiohook` 为 **LGPLv3** | `package.json:11`、`input_helper.c:395` 注释 ✅ |
| 安装脚本 | `"install": "node-gyp-build"`（**纯查找 prebuild，不编译**） | `package.json:24` ✅ |
| prebuild 生成方式 | `"prebuild": "prebuildify --napi"` → **N-API（ABI 稳定）单二进制** | `package.json:25` ✅ |
| 依赖 | 仅 `node-gyp-build ^4.8.4` | `package.json:46` ✅ |
| 入口 | `main: dist/index.js`，`types: dist/index.d.ts` | `package.json:21-22` ✅ |
| engines | `node >= 16` | `package.json:52` ✅ |
| 解包体积 | 1,193,621 B | npm registry `dist.unpackedSize` ✅ |
| GitHub Releases | **无**（`gh api repos/SnosMe/uiohook-napi/releases` 返回 `[]`，`latestRelease=null`） | gh api ✅ |

**prebuild 平台清单（决定"要不要工具链"）**：

| 平台目录 | 二进制 | 大小 |
| --- | --- | --- |
| `prebuilds/win32-x64` | `uiohook-napi.node` | 173,056 B ✅ |
| `prebuilds/win32-arm64` | `uiohook-napi.node` | 172,032 B ✅ |
| `prebuilds/darwin-x64` / `darwin-arm64` | 各一 | ✅ |
| `prebuilds/linux-x64` / `linux-arm64` / `linux-loong64` | 各一 | ✅ |

→ Windows x64 有官方 prebuild，**目标机不需要 VS C++ 工具链**。三个易混的 issue 要分清：#59「uiohook-napi@1.5.5 build failure on Windows (1.5.4 works)」是**自建/发布侧**编译失败，不影响用 1.5.5 的 prebuild 消费；#11/#25/#30 报的是 `win32-ia32`（**32 位无 prebuild**）；#33/#34/#43/#55 是"打包后找不到 `.node`"。🟡 消费侧结论仍需 POC 加载验证兜底。

### 3.2 JS 层：事件与 API

`dist/index.js`：

- `:6` `require('node-gyp-build')(path.join(__dirname, '..'))` —— 由 loader 选平台二进制。✅
- `:15-21` `EventType`：`KEY_PRESSED=4`、`KEY_RELEASED=5`、`CLICKED=6`、`PRESSED=7`、`RELEASED=8`、`MOVED=9`、`WHEEL=11`。**注意没有 `KEY_TYPED(=3)`**，尽管 `uiohook.h:66-78` 定义了它——上游把该事件的分发注掉了（🟡 机制未逐行确认，但 JS 侧枚举确实从 4 开始 ✅）。→ **"字符事件"在这条链路上不存在。**
- `:154` `class UiohookNapi extends EventEmitter`；`:156` 统一 `emit('input', e)`，另有 `keydown/keyup/click/mousemove/mousedown/mouseup/wheel`（`:159`–`:177`）；`:181-185` `start()` → `lib.start(handler)`、`stop()` → `lib.stop()`；`:187` `keyTap(key, modifiers)`。
- 直接 `require` prebuild 二进制得到的 exports 是 `["start","stop","keyTap"]`（native 层），说明 `dist/index.js` 只是薄包装。✅

事件字段（`addon.c`，JS 侧看到的名字）：

| 事件 | 字段 | 证据 |
| --- | --- | --- |
| keyboard | `type,time,altKey,ctrlKey,metaKey,shiftKey,keycode` | `addon.c:60-74`（`:65-73` 描述符，`:74` `napi_define_properties`）✅ |
| mouse | `type,time,altKey,ctrlKey,metaKey,shiftKey,x,y,button,clicks` | `addon.c:78-108`，`:107` `napi_define_properties` ✅ |
| wheel | `type,time,altKey,ctrlKey,metaKey,shiftKey,x,y,clicks,amount,direction,rotation` | `addon.c:111-151`，`:150` `napi_define_properties` ✅ |

**关键缺口**：JS 侧拿不到 `rawcode`、拿不到有效 `keychar`（恒 `CHAR_UNDEFINED`），也没有 `keyboard_event_data.flags`。JS 的 `keycode` 是 `keycode_to_scancode(kbhook->vkCode, kbhook->flags)` 的返回值（`input_hook.c:219`、`:261`）——它是**扫描码爱好者会认得的 `VC_*` 编码**，扩展键在 `input_helper.c:301-329` 里被加 `0xEE00` 前缀（`:317`），**不是原始 `vkCode`**。后果：① 事件里没有"物理键位"的干净标识；② 回放若用 `KEYEVENTF_SCANCODE` 回灌这个值，`0xEE00` 是 libuiohook 自定义标记、不是 Win32 扫描码，**必须自己剥掉前缀再补 `KEYEVENTF_EXTENDEDKEY`**；③ 键盘布局差异被抹平（`#29` 报的就是"只认 US 布局"）。🔬 建议 POC 打一张 VK→keycode→回放结果 的三列对照表。

### 3.3 C 层：坐标、线程、UIPI、生命周期

| 主题 | 事实 | 证据 |
| --- | --- | --- |
| 坐标类型 | 鼠标/滚轮 `x,y` 均为 **`int16_t`** | `uiohook.h:82-83`、`:100-101`、`:109-110` ✅ |
| 坐标赋值 | `(int16_t)mshook->pt.x/pt.y`（截断，不饱和） | `input_hook.c:340-341`、`:362-363`、`:384-385`、`:431-432` ✅ |
| 键盘数据 | `uint16_t keycode/rawcode/keychar`，**无 flags** | `uiohook.h:88-95` ✅ |
| 扩展键位 | JS 的 `keycode` 由 `keycode_to_scancode()` 产出，`LLKHF_EXTENDED` 决定加 `0xEE00` 前缀；未使用 `LLKHF_INJECTED` | `input_helper.c:293-333`（`:301`、`:317`）✅ |
| 注入标记 | 无（既不读 `LLKHF_INJECTED`，也不读 `LLMHF_INJECTED`） | 全 `windows/*.c` grep 仅命中 `LLKHF_EXTENDED` ✅ |
| keychar | Windows 上 `CHAR_UNDEFINED`（`0x0000`） | `input_hook.c:221`、`:263` ✅ |
| 屏幕尺寸 | 只取 `GetSystemMetrics(SM_CXSCREEN/SM_CYSCREEN)`（**主屏**，不含虚拟桌面） | `system_properties.c:100-101` ✅ |
| 钩子注册 | `SetWindowsHookEx(WH_KEYBOARD_LL, …)` / `(WH_MOUSE_LL, …)`，`hInst` 来自 `GetModuleHandle(NULL)` | `input_hook.c:645`、`:653-654` ✅ |
| 消息泵 | 钩子线程自己 `while (GetMessage(...)) { TranslateMessage; DispatchMessage; }` | `input_hook.c:688` ✅ |
| 前台变化探测 | `SetWinEventHook`（前台最小化/切换）+ `SetTimer(83 ms)` | `input_hook.c:656`、`:659`、`:662` ✅ |
| UIPI 初值 | `is_blocked_by_uipi = true`（保守），发现能 `PostMessage` 后才降级 | `input_hook.c:37`、`:125-131` ✅ |
| 修饰键重建 | `GetAsyncKeyState` 读 Shift/Ctrl/Alt/Meta + 鼠标键 + Num/Caps/Scroll | `input_hook.c:105-122` ✅ |
| 线程优先级 | `SetThreadPriority(THREAD_PRIORITY_TIME_CRITICAL)` | `uiohook_worker.c:88` ✅ |
| 线程模型 | `uv_thread_create` → `hook_run`；`start` 等 cond 确认 enabled 才返回 | `uiohook_worker.c:16`、`:106`、`:114-155` ✅ |
| 回调上下文 | 注释明说回调在 `hook_run` 线程执行 | `uiohook_worker.c:40-45` ✅ |
| TSFN 队列 | `max_queue_size = 0` → **无界** | `addon.c:197` ✅ |

### 3.4 上游 issue 证据（标题原文取 `gh issue list -R SnosMe/uiohook-napi --state all`）

**Electron / Windows 实测类**

- **#14**（open）"With Electron, title bar menu is not responsive when clicked" → Electron 主进程装钩子后**菜单点击失去响应**，说明钩子线程与 Electron UI 线程确有互动面。🟡
- **#54**（open）"Win10/Electron - UiohookKeyboardEvent Hook failing to call." → Electron 下键盘钩子**根本不触发**的直接报告；我们必须在 Electron 44 上重测。🔬
- **#62**（open）"Win11/Electron - Uiohook on mousemove Hook failing to call when windows taskmanager has focus" → 任务管理器获焦点时 mousemove 钩子失效 = **UIPI/高完整性窗口**的现场证据（对应 4.1）。✅
- **#24**（closed）"Crash when used together with Electron"、**#9**（closed）"An error is reported when exiting the electron application" → 退出路径崩过；`stop()` + 进程退出顺序要写对。✅
- **#67**（closed）"start() can report success after hook thread exits during startup" → **假成功**：`start()` 返回了但钩子线程已死 → 必须靠"事件计数器看门狗"发现（7.4）。✅
- **#68**（open）"Deadlock in hook_enable(): single uv_cond_wait without a predicate…(macOS)" → 非本平台，但说明 `hook_enable` 的同步逻辑脆弱（`uiohook_worker.c:114-155`）。🟡
- **#57**（open）"Listeners stop working after worker termination" → **停一次后再也收不到事件**（对应 `uiohook_worker.c` 的 stop/重启路径）→ "录一段 → 停 → 再录一段"必须 POC。🔬

**打包 / 安装类**

- **#33 / #34 / #43 / #55**（找不到 `.node` / 打包后失效）与 **#11 / #25 / #30**（`win32-ia32` 无 prebuild）→ 打包与 32 位问题；本次是 `node_modules` 直装（非 asar 内），风险较低但要真机验证，且**插件必须声明 x64/arm64**。🟡
- **#59**（1.5.5 自建失败，1.5.4 可）与 **#58**（杀软误报）→ 只影响自建与分发，不影响 prebuild 消费。✅

**行为类（直接影响录制质量）**

- **#23**（open）"Freezes after one key, mouse Input"、**#16**（closed）"Missing keypress"、**#18**（closed）"`mousemove` event not triggered when mouse is dragging" → 丢事件/拖动期间丢移动，**拖拽录制必须专门验**。✅
- **#21**（closed）"Prevents other applications from listening for captured events" → 钩子与其它监听者的冲突。✅
- **#29**（open）"Keyboard layout ? - current US"、**#45**（closed）"The Enter key is getting reported incorrectly on Windows" → **键盘布局/键位映射不可靠**，再次说明"录键位"不能当"录字符"用。✅
- **#61**（open）"Published package declares `license: MIT` but ships statically-linked LGPL-3.0 libuiohook with no LGPL notice" → **LGPL 合规问题已被上游确认存在**（源码 `input_helper.c:395` 自述 LGPLv3）。✅

> **注意**：截至 2026-12-11，上游**没有任何中文输入法/IME 专项 issue，也没有任何 IME 测试**。第 6 节的所有 IME 结论都只能算工程推断，必须 POC。🔬

---

## 4 Win32 全局钩子与替代方案

### 4.1 `SetWindowsHookEx(WH_KEYBOARD_LL/WH_MOUSE_LL)` 的硬约束

| 约束 | 原文/事实 | 来源 |
| --- | --- | --- |
| 全局 LL 钩子**必须**有消息循环 | "the hooking application must continue to pump messages"（`LowLevelKeyboardProc` 文档 remarks） | [LowLevelKeyboardProc](https://learn.microsoft.com/en-us/windows/win32/winmsg/lowlevelkeyboardproc) ✅ |
| 钩子线程超时会被**静默摘除** | `LowLevelHooksTimeout`（`HKCU\Control Panel\Desktop`，默认值随版本，Win10 1709+ 上限 1000 ms）；超时后系统跳过该钩子，**应用无法感知** | [LowLevelMouseProc](https://learn.microsoft.com/en-us/windows/win32/winmsg/lowlevelmouseproc) ✅ |
| 不能跨会话 | 只覆盖注册线程所在 desktop/session；UAC 安全桌面（Winlogon）收不到 | [SetWindowsHookExW](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowshookexw) ✅ / 🟡（安全桌面未实测） |
| 32/64 与 UIPI | 低权限进程收不到高完整性进程的输入（UIPI）；钩子本身不受 UIPI 拦截，但**注入**受 | [UIPI](https://learn.microsoft.com/en-us/windows/win32/winmsg/window-features) ✅ |
| 卸载 | 必须 `UnhookWindowsHookEx`；进程退出时由系统回收 | [UnhookWindowsHookEx](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-unhookwindowshookex) ✅ |
| 无法区分注入事件 | LL 钩子里判别注入需读 `KBDLLHOOKSTRUCT.flags & LLKHF_INJECTED`；**uiohook 没暴露 flags** | [KBDLLHOOKSTRUCT](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-kbdllhookstruct) ✅ |

→ 录制/回放互斥、以及"过滤掉自己注入的事件"，在 uiohook 路线上**做不到**，只能用状态机（录制时禁止回放 + 时间窗过滤）绕开。🔬

### 4.2 替代/补充机制

| 机制 | 能力 | 关键约束 | 来源 |
| --- | --- | --- | --- |
| `Raw Input`（`WM_INPUT`，`RIDEV_INPUTSINK`） | 拿设备句柄、原始扫描码、`RAWMOUSE` 的 `lLastX/lLastY`（相对）+ 绝对设备；不受 LL 钩子超时影响 | **必须有窗口与消息循环**；`RIDEV_INPUTSINK` 才能在非前台拿到输入；拿不到"字符"，也拿不到 IME 结果 | [Raw Input](https://learn.microsoft.com/en-us/windows/win32/inputdev/raw-input) ✅ |
| `GetAsyncKeyState` 轮询 | 极简，可做"按键当前是否按下"兜底 | 轮询间隔决定丢键（快按/和弦必丢）；无法还原顺序与时间精度；`uiohook` 自己只拿它修修饰键 | [GetAsyncKeyState](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getasynckeystate) ✅ |
| `RegisterHotKey` | 系统级热键，天然"启停/紧急停止"按钮 | `hWnd=NULL` 时 `WM_HOTKEY` 投到线程队列，需消息泵；`MOD_NOREPEAT`(0x4000) Vista 不支持；**F12 永远留给调试器**；id ∈ `0x0000–0xBFFF` | [RegisterHotKey](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-registerhotkey) ✅ |
| `GetLastInputInfo` | 全局 last-input tick，适合**看门狗/空闲检测** | 只反映**调用线程所在 session**；tick 不保证单调；`SendInput` 会更新该 tick（会把自己注入算成"用户活动"） | [GetLastInputInfo](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getlastinputinfo) ✅ |
| `SendInput` 注入 | 回放主力 | 受 UIPI（只能注入同级或更低完整性，**失败不报 UIPI，返回值/`GetLastError` 都不给**）；不重置键盘状态；触摸键盘代理需解码 | [SendInput](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput) ✅ |

**取舍**：本任务只要"人怎么操作的"，不需要设备级精度 → LL 钩子（A/B/C）足够；`WM_INPUT` 只在"需要区分物理设备/游戏级时序"时才值得引入额外窗口与消息泵成本。🟡

---

## 5 坐标 / DPI / 多屏

### 5.1 物理像素 vs 逻辑像素

- 同一台机器上，`PROCESS_DPI_UNAWARE` 进程看到的坐标是**逻辑像素**（被系统按缩放比虚拟化），`PER_MONITOR_AWARE` 看到的是**物理像素**。宿主主进程实测 awareness=2（1.3 节）→ 宿主侧是物理像素。✅
- 钩子回调里的 `pt.x/pt.y` 来自 `MSLLHOOKSTRUCT`，属于**物理屏幕坐标**（钩子在系统输入线程侧，不受进程 DPI 虚拟化影响）。🟡（依据机制推断，POC 用 150% 缩放对齐验证 → 见 5.5）
- 结论：**录制坐标 = 物理像素（虚拟桌面坐标系）**，不要在任何环节做 `/scale` 反算；缩放信息只用于"还原窗口布局"和"人类可读标注"。✅/🟡

### 5.2 Per-Monitor DPI Awareness

| 常量/API | 值/行为 | 来源 |
| --- | --- | --- |
| `DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2` | `-4`（Win10 1703+ 才有；`UNAWARE=-1`、`SYSTEM_AWARE=-2`、`PER_MONITOR_AWARE=-3`、`UNAWARE_GDISCALED=-5`） | [DPI_AWARENESS_CONTEXT](https://learn.microsoft.com/en-us/windows/win32/hidpi/dpi-awareness-context) ✅ |
| `SetProcessDpiAwarenessContext` | 必须在**任何依赖 DPI 的 API 之前**调用；成功后再调一次会 `ERROR_ACCESS_DENIED`；官方推荐 manifest 而非 API；未设置时进程默认 UNAWARE | 同上 ✅ |
| `GetDpiForWindow` | UNAWARE → `96`；SYSTEM_AWARE → 系统 DPI；PER_MONITOR → 窗口所在显示器 DPI；无效 hwnd → `0` | [GetDpiForWindow](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getdpiforwindow) ✅ |
| `GetDpiForMonitor` | `MDT_EFFECTIVE_DPI` 取实际生效 DPI（本机两屏均 96） | 实测 ✅ |

对插件的含义：**不要去调 `SetProcessDpiAwarenessContext`**——进程级、一次性、且宿主已经 aware；子进程（B/C 路线）则必须自己调（dsh-pilot 就是每进程调 `-4`，`_dsh-win32.ps1:34-36`）。✅

### 5.3 多显示器与负坐标

- 虚拟桌面原点可以**任意**（左侧/上方副屏 → 负坐标）。本机原点 `(0,0)`、`3840x1080`，**没有负坐标样本**。🔬
- `EnumDisplayMonitors` + `GetMonitorInfo` 拿每个显示器物理矩形（dsh-pilot 已这样做，`_dsh-win32.ps1:245-266`）；虚拟桌面包围盒 = 所有矩形并集。✅
- uiohook 的 `int16_t` 坐标（3.3 节）：虚拟桌面横跨超过 `±32767` 才会回绕；本机 3840 宽远未到界。**但 4×4K 横排 + 负偏移的组合会踩线**，需按 `int16` 约束做布局校验。🟡

### 5.4 `SendInput` 绝对坐标归一化（回放侧）

```
MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_MOVE | MOUSEEVENTF_VIRTUALDESK
x_norm = round((x - vleft)   * 65535 / (vwidth  - 1))
y_norm = round((y - vtop)    * 65535 / (vheight - 1))
```

- `dx/dy` 在绝对模式下是 `0..65535`，`(0,0)` = 左上、`(65535,65535)` = 右下；**默认映射到主屏**，要覆盖整个虚拟桌面必须加 `MOUSEEVENTF_VIRTUALDESK (0x4000)`。✅ [MOUSEINPUT](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-mouseinput)
- 分母用 `width-1`（65535 对应最后一个像素）；实测有 ±1px 舍入偏差的可能 → 回放校验用"落点像素 != 目标像素才报错"的容忍度 1px。🔬
- 相对模式（不带 `ABSOLUTE`）会受 **Pointer Speed / 两档阈值**放大（最多 ×4）→ **回放鼠标移动一律用绝对模式**；需要逐点轨迹时加 `MOUSEEVENTF_MOVE_NOCOALESCE (0x2000)` 防止系统合并 `WM_MOUSEMOVE`。✅ 同上
- 滚轮：一格 = `WHEEL_DELTA` = 120，正值 = 向前。✅ 同上

### 5.5 录放一致性怎么保证（建议做法）

1. **单一坐标系**：录制、存储、回放全部用"物理像素 + 虚拟桌面原点偏移"，事件里不带任何缩放比。✅
2. **录制时落布局快照**：每屏 `(left,top,right,bottom,dpi,primary)` + 虚拟桌面包围盒，写进录制文件头。回放前比对，不一致就拒绝执行或按布局重映射（本机双屏 96dpi → 快照是 `(0,0,1920,1080,96)`/`(1920,0,3840,1080,96)`）。✅
3. **相对动作存"锚点 + 偏移"**：点击存绝对坐标；拖拽存起终点绝对坐标 + 中间采样点，避免分辨率变化后整段漂移。🟡
4. **POC 判定标准**：150% 缩放 + 左侧副屏（负坐标）下，录 20 个点击点、回放后用 `GetCursorPos` 比对，要求 **100% 落点误差 ≤ 1px**。🔬

---

## 6 输入法与中文

### 6.1 消息层次

| 消息 | 含义 | 谁产生 | 来源 |
| --- | --- | --- | --- |
| `WM_KEYDOWN`(0x0100) | 物理键按下，`wParam` = VK | 键盘驱动 → 线程队列 | [WM_KEYDOWN](https://learn.microsoft.com/en-us/windows/win32/inputdev/wm-keydown) ✅ |
| `WM_CHAR`(0x0102) | 字符，`wParam` = UTF-16 code unit（Unicode 窗口，Vista 起可含代理对） | `TranslateMessage` 从 `WM_KEYDOWN` 翻译 | [WM_CHAR](https://learn.microsoft.com/en-us/windows/win32/inputdev/wm-char) ✅ |
| `WM_UNICHAR` | 同 `WM_CHAR` 但 UTF-32 | 应用主动发送 | 同上 ✅ |
| `WM_IME_CHAR` | IME **转换结果**字符；Unicode 窗口下与 `WM_CHAR` 相同，非 Unicode 窗口可能是双字节 | IME | [WM_IME_CHAR](https://learn.microsoft.com/en-us/windows/win32/intl/wm-ime-char) ✅ |
| `VK_PROCESSKEY`(0xE5) | "把这次按键交给 IME 处理"的占位 VK | IME 激活时 | [Virtual-Key Codes](https://learn.microsoft.com/en-us/windows/win32/inputdev/virtual-key-codes) ✅ |

原文关键句（`WM_CHAR`）："There is not necessarily a one-to-one correspondence between keys pressed and character messages generated." → **按键序列 ≠ 字符序列**，这是"录键"与"录字符"必须分成两条路的规范级依据。✅

### 6.2 低级钩子能拿到什么、拿不到什么

- LL 钩子只在 `WM_KEYDOWN/WM_SYSKEYDOWN/WM_KEYUP/WM_SYSKEYUP` 层被调用（uiohook 的实现就是这四类，`input_hook.c:272` 的 `keyboard_hook_event_proc`，分支在 `:275-281`），**处在 `TranslateMessage` 之前** → 天然拿不到 `WM_CHAR`/`WM_IME_CHAR`。✅
- 所以用 uiohook **录不到"你输入了「你好」"**，只能录到"I 键、M 键、E 键…"或（IME 激活时）一串拼音字母 + 候选选择键。这是本调研最重要的产品级约束。✅
- `keychar` 恒 `CHAR_UNDEFINED`（`input_hook.c:221`、`:263`）与上述结论一致。✅

### 6.3 `VK_PROCESSKEY` 的不确定性（必须 POC）

IME 激活时，前台窗口的 `WM_KEYDOWN.wParam` 可能是 `0xE5`；但 LL 钩子看到的是 **`KBDLLHOOKSTRUCT.vkCode`**，一般应仍是真实 VK（钩子在 `TranslateMessage`/IME 之前）。🟡 **上游没有任何 IME 相关 issue 或测试**（3.4 末尾），所以这一条完全没有外部证据，只能测。🔬 **POC 项**：微软拼音激活状态敲 `a`，三处对照——① 钩子里的 `vkCode`（需临时打日志）与 uiohook 的 `keycode`；② 目标编辑框实际收到的 `WM_CHAR`；③ 是否还能看到后续拼音字母流。判定是 `0x41` 还是 `0xE5`，以及"拼音是否被一起录进来"。

### 6.4 回放中文的四条路

| 方案 | 机制 | 优点 | 缺点 |
| --- | --- | --- | --- |
| **① 剪贴板 + `Ctrl+V`** | 写入 `CF_UNICODETEXT` → 注入粘贴 | 最稳，IME 无关，速度快，支持超长文本 | 污染用户剪贴板（需保存/恢复）；目标框可能禁用粘贴；某些安全框拦截 |
| **② `SendInput` + `KEYEVENTF_UNICODE`** | `wVk=0`、`wScan=字符`，系统合成 `VK_PACKET` → `WM_CHAR` | 不碰剪贴板，逐字符可控 | 目标程序若是"按 VK 处理"的（游戏/远程桌面/部分 Java 应用）无效；`wVk` 必须为 `0`，写错静默失败 |
| **③ 直接注入 `VK_PACKET`(0xE7)** | 与 ② 同机制的低层写法 | 同上 | 同上，且更容易被安全软件拦 |
| **④ 逐键 + 候选选择** | 敲拼音 + 数字选词 | 看起来"像人" | 极度脆弱（候选顺序、词库、IME 版本、云候选都会变）；不推荐 |

证据：②③ 的机制见 [KEYBDINPUT](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-keybdinput)（"If `KEYEVENTF_UNICODE` is specified, `wVk` must be 0" 与 "The `VK_PACKET` key is a low-level keyboard input..."）+ [Virtual-Key Codes](https://learn.microsoft.com/en-us/windows/win32/inputdev/virtual-key-codes) 的 `VK_PACKET` 条目。✅

**建议**：录制侧存"按键流 + 可选的语义文本"；回放侧默认走 ①（文本来自录制时**额外的**取文本通道），纯按键场景走 ②。①的可行性取决于插件能否读写剪贴板（Electron `clipboard` 模块即可，无需 addon）。🟡

### 6.5 录制期 IME 的两个坑

1. **拼音字母会被录进去**：如果只录按键，回放时会把输入法里的拼音一起敲出来 → 必须在录制时标记"这段处于 IME 组合态"，或干脆在 IME 激活时暂停按键录制、只记语义文本。🔬
2. **切输入法的组合键不一定录得到/回放得出**（对应 3.4 的 #29/#45：键位映射在非 US 布局下本就不稳）→ 录制会话可能在中途改变 IME 状态；回放前应显式统一 IME 状态（记录并恢复），而不是靠录制里的按键去切。🟡

---

## 7 启停 / 脱敏 / 紧急停止 / 资源释放

### 7.1 录制启停

| 手段 | 做法 | 证据/依据 |
| --- | --- | --- |
| 全局热键启停 | `RegisterHotKey` + 消息泵；**热键事件本身会被录进去**，需按"热键 VK + 时间窗"过滤 | dsh-pilot 样板 `_dsh-overlay.ps1:112-113`、`:429`、`:594-597` ✅ |
| Esc 兜底 | 同 dsh-pilot：`id=1, mods=0, VK=0x1B`，`WM_HOTKEY(0x0312)` → 停止 | `_dsh-overlay.ps1:429`、`:597` ✅ |
| 宿主内按钮 | 插件 UI 触发 `recording.stop()`，最可靠（不经系统） | 需插件 UI 能力 🟡 |
| 看门狗 | 子进程心跳（B/C 路线）+ 宿主 `child.on('exit')`；uiohook 路线用"每 N 秒自检事件计数是否停滞" | dsh-pilot `lib/index.js:164` kill 样板 ✅ / 自检逻辑需新写 🟡 |
| 上限 | 单次录制时长上限（如 30 min）、事件数上限、空闲自动停（`GetLastInputInfo`） | `GetLastInputInfo` 语义见 4.2 ✅ |
| **必须验的点** | uiohook `stop()` 后还能否再次 `start()`（上游 #57；#67 还报过 `start()` 假成功） | 🔬 |

### 7.2 敏感信息保护

- **密码框识别**：UIA `IsPasswordProperty`（dsh-pilot `_dsh-uia.ps1:44`、`:76`）→ 命中即"暂停录制 + 该段替换为 `{PASSWORD}` 占位"。这是 Windows 上最可靠的前台判定手段（且不需要读控件值）。✅
- **黑/白名单窗口**：按进程名 + 窗口标题正则；黑名单优先（如密码管理器、银行客户端、远程桌面）。🟡
- **按键脱敏**：录制文件里对"密码框期间的按键"只存 `count` 与时长，不存 VK 序列。🟡
- **暂停开关**：用户可随时暂停（热键 + UI），暂停期间不落任何事件但保留时间轴（回放时可选择跳过）。🟡
- **落盘加密**（可选）：录制文件含敏感上下文，建议至少提供"不落盘/临时内存 + 一次性回放"模式。🟡

### 7.3 紧急停止（尤其是回放中）

- 回放是"注入事件循环"，**不能让回放子进程自己判断中止**（它正忙于 `SendInput`）→ 用**跨进程共享标志**：命名事件/命名互斥量（`CreateEvent` + `SetEvent`）或命名管道；回放循环每步前检查。🟡
- 或让回放进程注册 `RegisterHotKey(Esc)` 并在消息泵里检查（dsh-pilot 的 overlay 就是消息泵 + `WM_HOTKEY`，可直接照抄其形态）。✅（样板）/ 🔬（与 SendInput 循环共存）
- 兜底：`Ctrl+Alt+Del`（安全桌面）永远能打断；进程被 `taskkill` 时残留的注入不会继续（`SendInput` 是一次性调用，不像钩子常驻）。✅
- **注意**：回放中途被杀 → 可能停在"按下未抬起"状态（如左键按住）。所以回放结束/异常时必须发"全键抬起"清理序列（`KEYUP` for 所有修饰键 + 鼠标 `LEFTUP`）。🟡 这是 RPA 的经典坑。

### 7.4 资源释放

| 资源 | 释放方式 | 后果（不释放时） |
| --- | --- | --- |
| LL 钩子 | `UnhookWindowsHookEx`（uiohook `stop()` → `hook_stop`） | 进程内残留钩子会在每次输入时被调用 → 卡顿；进程退出时系统回收（🟡） |
| 钩子线程 | `uv_thread_join`（`uiohook_worker.c:189` `hook_stop`） | 线程泄漏；宿主退出时可能崩 |
| TSFN | 必须 `napi_release_threadsafe_function`（addon 的 `stop` 路径） | 回调打到已销毁的 JS 环境 → 崩溃 |
| 子进程 | `child.kill()` + `taskkill /T /F`（B/C 路线） | 僵尸 worker 继续吃输入（B 路线的钩子会一直录） |
| 热键 | `UnregisterHotKey` | 热键被占，用户重启插件也注册不上 |
| 临时文件 | 录制落盘失败时的半成品 | 磁盘堆积 |

**最危险的场景**：录制进程被强杀但钩子已注册 → Windows 会随进程销毁自动清钩子（🟡 系统行为，需实测确认）；**更危险的是钩子超时被系统摘除但进程还活着** → 界面显示"正在录制"，实际一个事件都不来。→ 必须有"事件计数器停滞 3 秒即报警"的看门狗。🔬

### 7.5 录制文件格式与体积

- 格式：**NDJSON（一行一事件）+ 首行元数据**（DSH 版本、屏幕布局快照、DPI、时间基准、插件版本）。便于流式写、崩溃后可截断恢复。✅ 设计建议
- 时间戳：用 `process.hrtime.bigint()` / `performance.timeOrigin + performance.now()`（微秒级），**不要用 `Date.now()`**（毫秒且可跳变）。🟡
- 体积（🟡 估算）：1000 Hz 游戏鼠标满速 ≈ 1000 evt/s × ~90 B ≈ **90 KB/s ≈ 5.4 MB/min**；降采样到 ~60 evt/s（距离阈值 ≥2px 且间隔 ≥16ms）≈ **0.3 MB/min**。
- 降采样策略：鼠标移动合并（保留方向变化点 + 每 16ms 一个采样）；**点击/滚轮/键盘绝不降采样**（它们承载语义）。🟡
- 压缩：`zstd`/`gzip` 流式压；或直接存数组化列式（时间戳 delta + 事件类型枚举）——先不上，POC 后再优化。🟡

---

## 8 推荐与风险

### 8.1 推荐架构（A 采 + B 语义/回放）

```
插件(ESM) ──┬─ uiohook-napi（prebuilt .node）── 键鼠事件 → 环形缓冲 → NDJSON
            ├─ PowerShell/C# 子进程（dsh-pilot 风格）── UIA 密码框/窗口标题/SendInput 回放
            └─ Electron clipboard ── 中文文本注入（Ctrl+V）
```

理由：

1. **采集零额外运行时**：uiohook 自带 C 层 + prebuild，用户不需要装 Python（C 路线否决的首要原因，本机 `pynput` 甚至未安装）。✅
2. **语义与回放已有成熟样本**：dsh-pilot 的 UIA 判定与注入通道经过生产验证，直接复用形态（不是复用代码）。✅
3. **崩溃隔离折中**：采集在宿主进程内（风险：addon 崩 = 宿主崩），但采集逻辑可以做到极轻（只入队），主要风险转移到"回放/语义"子进程，而那部分本来就在独立进程。🟡
4. **中文走剪贴板**：绕开 IME 与 `VK_PACKET` 的所有坑，且不需要任何 addon 能力。✅

### 8.2 风险清单（按严重度）

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| **Electron 内加载 `.node` 失败**（`NODE_MODULE_VERSION` 不匹配 / 找不到二进制） | 整条 A 路线不可用 | POC 第一项；失败则退 B 路线（纯 PS 钩子） |
| **钩子被系统静默摘除**（`LowLevelHooksTimeout`） | 录制"假运行"，数据为空 | 事件计数器看门狗 + 重启钩子 |
| **TSFN 队列无界**（`addon.c:197`） | JS 慢 → 内存涨、延迟累积 | 回调只入环形缓冲；JS 侧定期排空；必要时改成子进程（B） |
| **UIPI**：管理员窗口录不到/注入不进 | 部分目标任务失败 | 文档明示限制；可选"以管理员身份运行 DSH"指引 |
| **`stop()` 后无法再 `start()`**（#57；#67 报过 `start()` 假成功） | 只能录一次 / 假录制 | POC 验证；不可行则每次录制重启 addon/子进程 + 事件计数器看门狗 |
| **DPI/负坐标** | 回放偏移 | 布局快照 + 绝对归一化 + 1px 容差 POC |
| **中文/IME** | 录到拼音、回放乱码 | 只录按键 + 剪贴板回放；IME 激活时暂停按键录制 |
| **杀软误报**（#58） | 安装即被拦 | 代码签名 + 白名单说明 |
| **LGPLv3**（内嵌 libuiohook） | 法务风险：包声明 MIT、实际静态链接 LGPL-3.0 | 上游 **#61** 已指出"无 LGPL notice"；分发时随包附许可与源码可获取声明，必要时改用自建动态链接版本。需法务确认 ✅（问题存在）/🟡（处置） |

### 8.3 结论一句话

在 DSH 插件里做键鼠录制，**技术上唯一需要"赌"的是 `uiohook-napi` 的 prebuilt N-API 二进制能否在 Electron 44 进程里加载**；其余所有难点（中文、脱敏、DPI、紧急停止）都有不依赖 addon 的确定解，属于工程量而非风险。

---

## 9 参考链接（访问日期 2026-12-11）

**uiohook-napi / libuiohook**

- 仓库：<https://github.com/SnosMe/uiohook-napi>
- npm：<https://www.npmjs.com/package/uiohook-napi>（1.5.5，2026-03-21 发布）
- 关键 issue（标题原文见第 3.4 节，取自 `gh issue list -R SnosMe/uiohook-napi --state all`）：#9、#11、#14、#16、#18、#21、#23、#24、#25、#29、#30、#33、#34、#43、#45、#54、#55、#57、#58、#59、#61、#62、#67、#68
- 本地解包源码：`C:\Users\leo\AppData\Local\Temp\uiohook-probe\package\`（`package.json`、`dist/index.js`、`src/addon.c`、`src/uiohook_worker.c`、`src/input_hook.c`、`src/system_properties.c`、`libuiohook/include/uiohook.h`）

**Microsoft Learn**

- 钩子与输入注入：SetWindowsHookExW <https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowshookexw>、LowLevelKeyboardProc <https://learn.microsoft.com/en-us/windows/win32/winmsg/lowlevelkeyboardproc>、LowLevelMouseProc <https://learn.microsoft.com/en-us/windows/win32/winmsg/lowlevelmouseproc>、UnhookWindowsHookEx <https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-unhookwindowshookex>、KBDLLHOOKSTRUCT <https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-kbdllhookstruct>
- 替代机制：Raw Input <https://learn.microsoft.com/en-us/windows/win32/inputdev/raw-input>、GetAsyncKeyState <https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getasynckeystate>、RegisterHotKey <https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-registerhotkey>、GetLastInputInfo <https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getlastinputinfo>、SendInput <https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput>
- 结构与常量：MOUSEINPUT <https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-mouseinput>、KEYBDINPUT <https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-keybdinput>、Virtual-Key Codes <https://learn.microsoft.com/en-us/windows/win32/inputdev/virtual-key-codes>、UI Automation 属性 <https://learn.microsoft.com/en-us/windows/win32/winauto/uiauto-automation-element-propids>
- DPI：DPI_AWARENESS_CONTEXT <https://learn.microsoft.com/en-us/windows/win32/hidpi/dpi-awareness-context>、SetProcessDpiAwarenessContext <https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setprocessdpiawarenesscontext>、GetDpiForWindow <https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getdpiforwindow>
- 消息与 IME：WM_KEYDOWN <https://learn.microsoft.com/en-us/windows/win32/inputdev/wm-keydown>、WM_CHAR <https://learn.microsoft.com/en-us/windows/win32/inputdev/wm-char>、WM_IME_CHAR <https://learn.microsoft.com/en-us/windows/win32/intl/wm-ime-char>

**Electron / 其他**

- Using Native Node Modules：<https://www.electronjs.org/docs/latest/tutorial/using-native-node-modules>
- 剪贴板（Electron `clipboard`）：<https://www.electronjs.org/docs/latest/api/clipboard>
- pynput 文档（Listener / limitations）：<https://pynput.readthedocs.io/en/latest/keyboard.html>、<https://pynput.readthedocs.io/en/latest/limitations.html>、<https://pynput.readthedocs.io/en/latest/mouse.html>

**本机文件**

- 宿主：`D:\Software\DeepSeek Harness.exe`（0.2.2-rc.5）、`D:\Software\resources\app.asar`
- profile：`C:\Users\leo\.dsh\profiles\desktop\`（`package.json`、`cordis.yml`、`cordis.patch.yml`、`node_modules`）
- 已装 prebuilt addon：`C:\Users\leo\.dsh\profiles\desktop\node_modules\@img\sharp-win32-x64\lib\sharp-win32-x64-0.35.5.node`
- dsh-pilot：`C:\Users\leo\.dsh\profiles\desktop\node_modules\@momasiku\dsh-pilot\lib\`（`index.js`、`scripts\desktop-worker.ps1`、`_dsh-win32.ps1`、`_dsh-overlay.ps1`、`_dsh-uia.ps1`、`_dsh-capture.ps1`）
