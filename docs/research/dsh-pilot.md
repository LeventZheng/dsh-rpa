# @momasiku/dsh-pilot 0.7.7 源码调研

> 调研对象：本机已安装的 `C:\Users\leo\.dsh\profiles\desktop\node_modules\@momasiku\dsh-pilot`（0.7.7）。
> 方法：只读分析。逐段读 `lib/index.js`（2,023 行 / 86,782 B，行号以 `read` 工具为准）与 `lib/scripts/*.ps1`（9 个文件 / 113,868 B），并与上游 tag `v0.7.7` 做 git blob 哈希级比对。README.md（68 KB）仅作二手交叉参考，全部结论以代码为准。
> 标注约定：**✅ 已确认**（附 `文件:行号`，行号以 `read` 工具为准）／**🟡 推测**（有间接证据，未逐行证实）／**🔬 需 POC**。

## 结论速览

1. 它是一个**纯 PowerShell 子进程驱动**的 Win32/UIA 桥：Node 侧只做编排、schema、截图落盘与多模态投递；真正的输入注入在 `_dsh-win32.ps1`（`mouse_event` / `keybd_event` / `SetCursorPos` / `SendKeys.SendWait`），**没有一处 `SendInput`**。✅
2. 只注册 3 个工具：`screen_view`、`desktop_control`、`desktop_sequence`；**不存在** `desktop_probe` 工具（`desktop-probe.ps1` 只是截图 fallback 的可执行体）。✅
3. 精确性有明确上限：**没有独立的 mouseDown/mouseUp/keyDown/keyUp 动作**；拖拽固定 24 步 × 18ms，无 `duration` 参数；单动作后默认不等待（`settle=0`），批处理每步默认仅 120ms。✅
4. **无任何键鼠录制能力**（无 `SetWindowsHookEx`、无 `WH_KEYBOARD_LL`/`WH_MOUSE_LL`、无 `GetAsyncKeyState`；`_dsh-capture.ps1` 是截屏，`_dsh-overlay.ps1` 只注册一个 Esc 热键）。✅
5. **复用结论（最关键）**：插件**没有** `ctx.provide('desktop')` 之类的服务，也没 export `runAction`/`runCapture`；`actionWorker` 是模块私有单例。其他插件**不能**通过 `ctx.get()` 拿到它的执行能力。可行的绕过路径只有两条：**直接 spawn 它的 ps1（参数契约完备）**，或 **`import` 本包并给 `apply()` 一个假 ctx 以截获 tool 定义**。✅/🟡

---

## 1 版本与装载方式

| 项 | 事实 | 证据 |
| --- | --- | --- |
| 版本 | `0.7.7` | `package.json:3` ✅ |
| 许可 | MIT，`Copyright (c) 2026 momasiku` | `package.json:5`、`LICENSE:1-3` ✅ |
| 模块形态 | ESM（`"type": "module"`），入口 `lib/index.js` | `package.json:8-10` ✅ |
| bundle 声明 | `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }` | `package.json`（`dsh` 字段）✅ |
| 装载行 | `- insert: - id: pilot / name: '@momasiku/dsh-pilot' / config: {captureRetention: 30, timeoutMs: 20000, settleMs: 750}` | `cordis.patch.yml` 正文 ✅ |
| profile 依赖 | `"@momasiku/dsh-pilot": "0.7.7"` | `C:\Users\leo\.dsh\profiles\desktop\package.json:5` ✅ |
| profile bundle 成员 | `dsh.profile.bundles` 数组末项 `@momasiku/dsh-pilot` | 同文件 `:42` ✅ |
| 上游一致性 | tag `v0.7.7` 的 10 个文件 git blob 哈希与本地**逐个相同**（如 `lib/index.js` 双方均为 `65f9ec5f75…`，`_dsh-action.ps1` 均为 `dd98882cc1…`） | `gh api repos/momasiku/dsh-pilot/git/trees/v0.7.7?recursive=1` + `git hash-object` ✅ |

本机代码即官方 v0.7.7 原样发布物，**无本地补丁**，因此对上游的任何结论可直接用于本机。

插件形态（Cordis plugin 契约）：

- `name = 'pilot'`（`lib/index.js:29`）、`inject = ['tools']`（`:56`）——只注入工具服务，**不注入 llm / attachments**，二者用 `ctx.get()` 软获取。
- `Config` 由 `@deepseek-ai/schemastery` 定义（`:32-53`）：`captureRetention=30`、`timeoutMs=20000`、`settleMs=750`、`stepSettleMs=120`、`maxSequenceSteps=24`、`useWorker=true`、`rulers=true`、`alwaysSaveFile=true`、`takeover=true`、`takeoverLingerMs=8000`。
- `apply(ctx, config)`（`:1523`）注册工具并在 `ctx.effect` 里挂清理（`:2015-2017`）。
- `export { Config, apply, inject, name, pruneAbsent, windowInfoOf }`（`:2023`）——**就这 6 个符号，没有执行函数**。

进程级单例（多会话共享，重要）：`const actionWorker = new ActionWorker()`（`:473`），源码注释写明 "shared by every session in this host process"。同一个 DSH 宿主进程里所有会话共用一个 warm PowerShell worker 进程，串行排队（`this.queue`，`:373-384`）。

---

## 2 模块地图

### 2.1 文件分工

| 文件 | 体量 | 职责 | 关键证据 |
| --- | --- | --- | --- |
| `lib/index.js` | 2,023 行 | 工具注册、JSON Schema、参数归一化、风险闸门、截图落盘/去重/多模态投递、worker 生命周期、覆盖层编排 | `:1523-2021`（apply）、`:256-470`（ActionWorker）✅ |
| `scripts/desktop-worker.ps1` | 69 行 | **常驻** worker：按行读 base64(JSON) 请求，回 JSON，首行 `{ok:true,ready:true,pid}` | `:31`、`:37`、`:54-58` ✅ |
| `scripts/desktop-action.ps1` | 40 行 | 一次性动作入口（worker 不可用时 fallback），`-ParamsPath` 读 JSON | `:17-18`、`:22`、`:31` ✅ |
| `scripts/desktop-probe.ps1` | 43 行 | 一次性截图入口，`Invoke-DshCapture` | `:34` ✅ |
| `scripts/_dsh-action.ps1` | 33,750 B | **动作分发器** `Invoke-DshAction`，逐动作时序 + UIA 控件寻址 + 窗口/控件列表 | `:254-629` ✅ |
| `scripts/_dsh-capture.ps1` | 16,907 B | `Invoke-DshCapture`：屏幕枚举 + `Graphics.CopyFromScreen` + 光标/刻度尺 + PNG | `:44`、`:210` ✅ |
| `scripts/_dsh-win32.ps1` | 15,232 B | C# 内联 P/Invoke 层 `DshInput`（输入/窗口）与 `DshProbe`（枚举/DPI），带 DLL 编译缓存 | `:16`、`:190`、`:165-181` ✅ |
| `scripts/_dsh-uia.ps1` | 8,089 B | UI Automation：`FindAll` 全树 + 文本扁平化 + 索引解析 | `:27-114`、`:143-153` ✅ |
| `scripts/_dsh-overlay.ps1` | 32,346 B | 独立的 WPF 覆盖层进程（每屏边框、halo、Esc 取消热键），**不参与输入注入** | `:2-12`、`:429` ✅ |

### 2.2 调用链

```
tool.execute
  ├─ screen_view ─────────────► capture()            (:797)
  │                              └─ runCapture()      (:708) ── muteOverlayForCapture(:671)
  │                                   ├─ 首选 actionWorker.request({kind:'capture'}) :714
  │                                   └─ 回退 runHelper(desktop-probe.ps1)          :720
  │                                        └─ Invoke-DshCapture  (_dsh-capture.ps1:44)
  └─ desktop_control / desktop_sequence
        └─ runAction()            (:501)
             ├─ beginTakeover()   (:555) ── spawn _dsh-overlay.ps1（stdio ignore, unref）
             ├─ 首选 actionWorker.request({...params, cancelFile}) :512
             │     └─ Invoke-DshAction (_dsh-action.ps1:254) ── DshInput (C#/user32)
             └─ 回退 runHelper(desktop-action.ps1)（仅 transport 级失败才重试）:517-521
```

### 2.3 模块划分（`index.js` 内部）

| 区段 | 内容 |
| --- | --- |
| `:1-59` | imports、`name`、`Config`、`inject` |
| `:67-233` | 路径解析（packageRoot / 三个脚本 / scratchDir / nextToken）+ `runHelper`（一次性 PowerShell 子进程、abort/超时/JSON 解析） |
| `:236-526` | `ActionWorker`、`warmWorker`、`runAction` |
| `:529-864` | 覆盖层 takeover（begin/end/tookEsc）+ 截图链路（mute/runCapture/目录/剪枝/落盘/去重） |
| `:867-1521` | 模型能力闸门、三种渲染（`captureContent`/`controlText`/`sequenceText`）、输出 schema、坐标契约、序列归一化与风险分级、可中断等待 |
| `:1523-2021` | `apply`：3 个工具定义 |

### 2.4 事件注册

- **没有任何 `ctx.on(...)` 事件订阅**（全文 `ctx.` 仅 6 处：`:834` `ctx.get('attachments')`、`:871` `ctx.get('llm')`、`:1529/1596/1783` `ctx.tools.register`、`:2015` `ctx.effect`）。✅ 唯一的进程级钩子是 `process.once('exit')`，用于清理覆盖层状态文件与 pending cancel（`:592-608`）。✅

---

## 3 键鼠模拟实现

### 3.1 底层 API：`mouse_event` / `keybd_event` / `SetCursorPos` / `SendKeys`，**无 `SendInput`**

`DshInput` 的 P/Invoke 清单（`_dsh-win32.ps1:20-37`）只有：`SetCursorPos`、`GetCursorPos`、`mouse_event`、`keybd_event`、`GetForegroundWindow`、`GetWindow`、`SetForegroundWindow`、`ShowWindow`、`IsIconic`、`IsWindowVisible`、`GetWindowRect`、`GetWindowTextW`、`GetClassNameW`、`GetWindowThreadProcessId`、`SetProcessDPIAware`/`SetProcessDpiAwarenessContext`/`SetProcessDpiAwareness`、`GetSystemMetrics`。**`SendInput` 在整个包中不存在**（`grep SendInput` 零命中）。✅

| 能力 | 实现 | 证据 |
| --- | --- | --- |
| 鼠标按键按下/抬起 | `mouse_event(dwFlags=LEFTDOWN/LEFTUP/RIGHTDOWN/RIGHTUP/MIDDLEDOWN/MIDDLEUP, 0,0,0,0)`；封装为 `Button(which, down)` | `_dsh-win32.ps1:84-90`（常量 `:44-48`）✅ |
| 绝对定位 | `SetCursorPos(x, y)`（物理屏幕像素） | `_dsh-win32.ps1:20`；调用点 `_dsh-action.ps1:99,108,308,318,330,340,350,376` ✅ |
| 相对移动 | **不支持**。`MOUSEEVENTF_MOVE=0x0001` 仅在 `:44` 声明，全代码未使用；`Button/Wheel` 的 dx/dy 恒为 0 | `_dsh-win32.ps1:44,84-90` ✅ |
| 滚轮 | `mouse_event(MOUSEEVENTF_WHEEL,0,0,amount*120,0)`（`_dsh-win32.ps1:82-83`）；横向用 `MOUSEEVENTF_HWHEEL`，由 `toX` 或 `toY` 任一非零触发（`_dsh-action.ps1:366-387`） | ✅ |
| 键盘按键 | `SendKeys.SendWait`（即 `System.Windows.Forms.SendKeys` 语法串，**不是虚拟键码、不是 scancode**） | `_dsh-win32.ps1:81`；`_dsh-action.ps1:395-410` ✅ |
| Win 键 | `keybd_event(VK_LWIN=0x5B, 0, down?0:KEYUP, 0)`；`VK_RWIN` 声明未用 | `_dsh-win32.ps1:77-80`（常量 `:46-48`）✅ |
| 文字输入 | **剪贴板粘贴**：先备份剪贴板 → `SetText(text)` → sleep 60 → `SendKeysText('^v')` → sleep 120 → 恢复剪贴板 | `_dsh-action.ps1:165-194`、`:388-394` ✅ |

### 3.2 按键串解析（`Get-KeySequence`，`_dsh-action.ps1:119-163`）

- 按 `+` 拆分；修饰键前缀：`ctrl|control→'^'`、`alt→'%'`、`shift→'+'`、`win|windows|cmd|meta→WIN` 标记。
- 非修饰键**只允许一个**；`WIN` 不能与其他修饰键混用（`:157-161`）。
- 命名键映射：`enter/return→ENTER`、`tab→TAB`、`esc/escape→ESC`、`space→' '`、`backspace/back→BACKSPACE`、`delete/del→DELETE`、`home/end/pageup|pgup/pagedown|pgdn`、`up/down/left/right`、`insert/ins→INS`、`f1..f16`（超过 F16 报错）。其余单字符直接透传，多字符包 `{...}`。
- ✅ 结论：能表达 `ctrl+shift+s`、`alt+f4`、`win+r`，但**受 SendKeys 语义限制**（`+`/`^`/`%`/`~`/`()`/`{}` 等字符需转义，组合键顺序不完全可控），不适合需要精确 keydown/keyup 时间戳的场景。

### 3.3 按下/释放能否分离？

- 内部：能。`Button(which, down)` 与 `WinKey(bool)` 都是布尔参数（`_dsh-win32.ps1:77-90`）。
- 对外：**不能**。`SEQUENCE_ACTIONS = ['click','doubleClick','rightClick','middleClick','move','drag','scroll','type','key','focus','wait']`（`index.js:1274`），`desktop_control` 的 `action` 枚举同集合（`:1606-1665`）。**没有 mouseDown/mouseUp/keyDown/keyUp 这样的原子动作**，长按/组合按住（如"按住 Shift 点选"）无法表达。✅

### 3.4 拖拽实现（`Invoke-Drag`，`_dsh-action.ps1:98-117`）

```
SetCursorPos(from) → sleep 90ms → Button(down)
→ 24 次线性插值：SetCursorPos(插值点) + Start-Sleep 18ms（每 4 步 Assert-Alive）
→ finally Button(up)（注释：Never leave the left button latched down, even on abort）
→ sleep 90ms
```

- 总时长约 `90 + 24×18 + 90 ≈ 612ms`（加上每次 SetCursorPos 的 RPC 开销），**无 `duration` 参数、无速率控制、无曲线**。✅
- `from/to` 通过 `x,y` + `toX,toY` 表达（`:360-365`）。✅

### 3.5 单动作时序（逐条，`_dsh-action.ps1:305-595`）

| action | 时序（✅ 全部实读） | 行号 |
| --- | --- | --- |
| `click` | SetCursorPos → 80ms → `Assert-Alive` → `Assert-TargetFocus` → down → **45ms** → up | `:306-315` |
| `doubleClick` | 定位 → 80ms → down/40ms/up → **间隔 70ms** → down/40ms/up | `:316-327` |
| `rightClick` / `middleClick` | 80ms → 45ms 保持 | `:328-347` |
| `move` | SetCursorPos 后**轮询最多 200ms**（每 10ms 比对 `Cursor()`）直到坐标一致 | `:348-359` |
| `scroll` | `amount` 默认 3、0 报错；有 x&y 则定位 + 60ms；`delta=amount*120` | `:366-387` |
| `type` | 非空 → `Assert-TargetFocus` → `Invoke-TextPaste` → note 说明"整段粘贴，目标没看到逐字符输入" | `:388-394` |
| `key` | 解析串 → `SendKeysText`；`win` 组合则 `WinKey(true)` → 60ms → SendKeys → finally `WinKey(false)` | `:395-410` |
| `focus` | 见 §4 | `:470-527` |
| `controls` / `windows` | 只读枚举，**提前 return**（不付 settle/capture 成本） | `:411-469`、`:528-591` |
| 末尾 settle | `settleMs` 默认 750、负数归零，**按 120ms 分片 sleep，每片前 `Assert-Alive`**（Esc 可打断等待） | `:598-612` |

---

## 4 窗口管理与截图

### 4.1 窗口（Win32 API 名，全部来自 `_dsh-win32.ps1` / `_dsh-action.ps1`）

| 能力 | 实现 | 证据 |
| --- | --- | --- |
| 枚举顶层窗口 | `EnumWindows` 回调收集全部 hwnd（注释解释：`Process.MainWindowHandle` 对隐藏/托盘窗口返回 0） | `_dsh-win32.ps1:158-162` ✅ |
| 枚举显示器 | `EnumDisplayMonitors` + `GetMonitorInfoW` + `MONITORINFOEX` | `_dsh-win32.ps1:236-266` ✅ |
| 读标题/类名/PID | `GetWindowTextW(512)` / `GetClassNameW(256)` / `GetWindowThreadProcessId` | `_dsh-win32.ps1:56-75` ✅ |
| 矩形 | `GetWindowRect` | `_dsh-win32.ps1:56-75` ✅ |
| 前台窗口 | `GetForegroundWindow` + `IsForeground` | `_dsh-win32.ps1:126` ✅ |
| 存在性 | `IsAlive` = `IsWindow` | `_dsh-win32.ps1:148` ✅ |
| 激活 | `Activate(h)`：沿 owner 向上最多 8 层取 root（`GetWindow(h,4)`）→ `IsIconic` 则 `ShowWindow(9)`(SW_RESTORE) → `SetForegroundWindow` → 失败则 `AttachThreadInput` 再试再解除 | `_dsh-win32.ps1:94-118` ✅ |
| 强制前置 | `ForceForeground`：`ShowWindow(9)` / `(5)`、`AttachThreadInput` 双向、`SetForegroundWindow`+`BringWindowToTop`，**返回 `IsForeground` 实测值** | `_dsh-win32.ps1:127-147` ✅ |
| 移动/改尺寸窗口 | **不支持**。全部 P/Invoke 里没有 `SetWindowPos`、没有 `MoveWindow` | `_dsh-win32.ps1:20-37` ✅ |
| 最小化/隐藏 | 只能 `ShowWindow(9)` 恢复；无主动 minimize | `:127-147` 内 `IsIconic` 分支 ✅ |

`windows` 动作的输出：`{handle:'0x%X',title,process,pid,bounds:'l,t,w,h',minimized,visible,foreground}`，并过滤空标题与（`includeSystem:false` 时）`Default IME`/`MSCTFIME UI`/`GDI+ Window`/`IME` 类、以及宽或高 ≤4px 的窗口（GDI+ 的 1×1 隐形窗）（`_dsh-action.ps1:528-591`）。✅

### 4.2 控件寻址（UIA）

- 取树：`AutomationElement::FromHandle` + `CacheRequest`（缓存 ControlType/Name/BoundingRectangle/IsEnabled/IsOffscreen/IsPassword 六个属性）+ **一次 `FindAll(TreeScope::Descendants, TrueCondition)`**（`_dsh-uia.ps1:41-45`）。注释给出实测对比：`TreeWalker` 674 节点约 2.7s，`FindAll` 约 270ms；代价是扁平列表只能用**索引**寻址，没有父子路径。
- 节点上限 2000（`MaxNodes`），超限置 `truncated` 并输出 "… truncated at the node cap (N elements in total)"（`_dsh-uia.ps1:27-114`、`:117-140`）。✅
- 索引安全：`Resolve-DshUiaIndex` 会**重新 FindAll 同一棵树**再按索引取元素（`:143-153`）；点击前若 `$script:UiListing`（上次列表）同 handle 且含该索引，则比对 `role+name`，不一致直接报 "the control at index N is not the one that was listed"（`_dsh-action.ps1:222-252`）。✅ 这是对"UI 变了导致点错控件"的一道防护。
- 密码字段值固定为 `'<password field>'`（`_dsh-uia.ps1:27-114` 内 `IsPassword` 分支）。✅

### 4.3 截图

| 项 | 事实 | 证据 |
| --- | --- | --- |
| 抓取方式 | `System.Drawing.Bitmap` + `Graphics.CopyFromScreen(dipX, dipY, 0, 0, size)` —— **屏幕 DC 复制，不是 BitBlt、不是 PrintWindow** | `_dsh-capture.ps1:206-210` ✅ |
| 保存 | `$bitmap.Save($outPath, [ImageFormat]::Png)` | `:269` ✅ |
| 光标 / 刻度尺 | 光标为红十字符号（±14px 两条线）手绘，**不是真实光标位图**（`:211-225`）；刻度尺每 200px（目标宽 <800 时 100px）、`Segoe UI 11 Bold`，标签值为**屏幕坐标**（`:226-264`） | `_dsh-capture.ps1:211-264` ✅ |
| DPI | `SetProcessDpiAwarenessContext(-4)`（PER_MONITOR_AWARE_V2）→ `SetProcessDpiAwareness(2)` → `SetProcessDPIAware()` 三级降级 | `_dsh-win32.ps1:50-55`、`:279` ✅ |
| 物理/逻辑换算 | `scale = round(imageWidth / dipWidth, 4)`，`originX/Y = round(dip.X*scale)` | `_dsh-capture.ps1:279-283` ✅ |
| 多屏 | 每帧**重新** `EnumDisplayMonitors`；`all` 用 `GetSystemMetrics(76/77/78/79)`（虚拟桌面 X/Y/W/H，live 调用）；`screen` 可取 `primary`/`all`/数字索引 | `_dsh-capture.ps1:68-105`、`:183-188` ✅ |
| 单窗口截图 | **只裁矩形，不抓窗口内容**：`window`/`hwnd` 只是算出 `GetWindowRect` 作为裁剪区 | `:107-201` ✅ |
| 拒绝的 hwnd | `Progman`/`WorkerW` 直接报错（"is the shell desktop, not a window worth framing"） | `:107-201` ✅ |
| 返回契约 | `{ok,path,kind,imageWidth,imageHeight,originX,originY,scale,dpiAware:true,dipBounds,screens,cursor,foregroundWindow,rulers,capturedAt}` | `:303-319` ✅ |

🟡 **推论（未实测）**：因为抓的是屏幕 DC，**被遮挡的窗口内容截不到**，最小化窗口也截不到；"截某个窗口"实质是"截它当前占据的那块屏幕"。这也解释了为什么插件没有 `PrintWindow`。

---

## 5 工具接口：精确 schema 与执行流程

### 5.1 工具清单（`index.js:1523-2021`，仅 3 个）

| 工具 | `register` 行 | 并发安全 | 产出 |
| --- | --- | --- | --- |
| `screen_view` | `:1529`（name 在 `:1530`） | `() => true` | 截图 + 屏幕/窗口/光标/前台元数据 |
| `desktop_control` | `:1596`（name 在 `:1597`） | `() => false` | 动作结果 + 窗口/控件列表 + 可选截图 |
| `desktop_sequence` | `:1783`（name 在 `:1784`） | `() => false` | 多步结果 + 末帧截图 |

不存在 `desktop_probe` / `desktop_record` / `desktop_wait` 等工具（✅ 全文 `ctx.tools.register` 只有 3 处）。

### 5.2 `screen_view`（`:1538-1571`）

```jsonc
{
  screen: string,        // "primary" | "all" | 索引
  window: string,        // 标题或进程子串
  hwnd: string,          // "0x..." 或十进制
  foreground: boolean,   // 截当前前台窗口
  region: string,        // "x,y,width,height"
  includeCursor: boolean,
  rulers: boolean,
  forceImage: boolean
}   // 无必填项
```

执行：`warmWorker` → `assertImageCapableRoute`（读 `exec.agent.session.requestHeader().config` 的 provider/model，经 `ctx.get('llm').resolveModelInfo` 校验 `inputModalities` 含 `image`，否则抛错，`:867-879`）→ `capture(...)`（`:797`）。截图去重（**容易踩坑**）：`frameHashOf`（sha256 前 16 hex）存 `lastFrameHashes`（key = `sessionId ?? '__global__'`），同会话内**像素完全一致则 `unchanged=true` + `imageSkipped` 且不附图片**（`:821-832`）；`forceImage:true` 可强制重发。✅

### 5.3 `desktop_control`（`:1606-1703`）

```jsonc
{
  action: "click|doubleClick|rightClick|middleClick|move|drag|scroll|type|key|focus|windows|controls",  // 必填
  x, y: integer,          // 指针动作必需；绝对物理屏幕像素
  toX, toY: integer,      // drag 终点；scroll 时任一带非零 → 横向
  text: string,           // type
  key: string,            // key，SendKeys 语法 "ctrl+shift+s"
  amount: integer,        // 滚轮格数，正=向上，默认 3
  button: "left|right|middle",  // 默认 left
  title: string, hwnd: string,
  tolerant: boolean,      // 仅 focus：Windows 拒绝交前台时继续而不报错
  target: integer,        // controls 列表里的索引 → 点该控件矩形中心
  includeValues: boolean, meaningfulOnly: boolean,  // controls 过滤
  capture: boolean,       // ⚠ 实现是 opt-in：args.capture === true
  settleMs: integer,      // 默认 750（仅在本次要截图时生效）
  forceImage: boolean
}
```

执行流程（`:1713-1773`）：`warmWorker` → `wantsCapture = args.capture === true` → 若截图则先过 `assertImageCapableRoute` → `settle = 显式 settleMs ?? (wantsCapture ? config.settleMs : 0)`（`:1727-1728`）→ 白名单字段组装 params（`:1730-1732`：`x,y,toX,toY,amount,text,key,title,hwnd,button,tolerant,target,includeValues,meaningfulOnly,includeSystem`）→ `runAction` → 只回填声明过的字段（`pruneAbsent`）→ 若 `wantsCapture` 再 `capture({includeCursor:true, forceImage, hwnd?})`，**截图失败只写 `captureError` 不抛**（`:1768-1770`）。

**注意**：工具描述容易让人以为 `capture` 默认 true，但代码是 `=== true` 严格判定（`:1719`），不传就没有截图。✅

### 5.4 `desktop_sequence`（`:1793-1841`）

```jsonc
{
  steps: [                // 必填，非空，≤ maxSequenceSteps(24)
    { action, x, y, toX, toY, text, key, title, hwnd,
      amount, button, tolerant, settleMs,
      risk: "low|medium|high", riskNote: string },
    { action: "wait", ms: integer }
  ],
  risk: "low|medium|high",
  confirm: boolean,       // 高风险批必须 true，否则拒绝
  dryRun: boolean,        // 只回 plan，不碰桌面
  capture: "end|none",    // 默认 end
  target: "window|screen|all",  // 默认 window
  window: string,
  region: string,
  forceImage: boolean,
  stopOnError: boolean,   // 默认 true
  settleMs: integer
}
```

流程（`:1853-2000`）：`normalizeSequence`（`:1338-1372`）→ `sequenceRisk`（`:1384-1403`，`RISK_ORDER>0 && confirm!==true` 直接抛 "desktop_sequence refused before touching the desktop"）→ `dryRun` 只回 plan → **单一 batchCancel token + `beginTakeover`**（整批只开一次覆盖层）→ 每步前检查 `exec.signal.aborted` 与 `stopRequested(batchCancel)` → `runSequenceStep`（`:1461-1476`，`wait` 走 `abortableWait`，其余 `settleMs = step.settleMs ?? config.stepSettleMs`=120）→ 失败记 note（`error.cancelled` 则 break）→ finally `tookEsc` 判定 → `endTakeover` → 末帧候选链 `hwnd → window(title) → foreground → screen primary`（`:1956-1971`，失败写 `captureFallback`）。

**批内动作集合与 `desktop_control` 不同**：`SEQUENCE_ACTIONS` 不含 `controls`/`windows`（`:1274`），所以批处理里**无法先列控件再按 `target` 点**。✅

### 5.5 结果渲染

- `controlText`（`:1058-1093`）输出 `<desktop_action>` 块，字段有序：`<action>/<cursor>/<foreground>/<note>/<controls_window>/<control_count>/<control_total>/<filtered_out>/<controls>/<controls_truncated>/<windows>/<window_count>/<capture_file>/<capture_error>`，末尾附"坐标契约"。
- `captureContent`（`:882-928`）输出 `<screen_capture>`：`<image_size>`（含 delivered/captured 属性）、`<physical_origin>`、`<scale>`、`<screens>`、`<cursor>`、`<foreground_window>`、`<file>`、`<delivered_scale>`、`<rulers>`、`<image_error>`、`<image_skipped>`，再 push `{type:'image', attachment}`。
- `sequenceText`（`:1491-1516`）输出 `<desktop_sequence><risk>…` 与每步 `<step n action ok ms>`。
- 坐标契约（`:984-1012`）明确声明**不预测**模型的图像缩放：`imageLimits.maxImagePixels` 实测 64,000,000 与实际投影 ~1,640,000 不符，因此要求以消息里 "request preview WxH" 为准做 `width / preview_width` 换算。🟡 这是"模型看图报坐标"时最容易出错的一环，需 POC 验证。

---

## 6 精确控制能力矩阵

| 能力 | 结论 | 证据 |
| --- | --- | --- |
| ms 级动作间隔 | 部分有：click 保持 45ms、双击间隔 70ms、定位后 80ms、松开后 90ms、drag 每步 18ms；**全部硬编码，不可配** | `_dsh-action.ps1:306-365`、`:98-117` ✅ |
| 显式等待 | `settleMs`（默认 750，仅截图时自动生效）、`stepSettleMs`（批处理默认 120）、`desktop_sequence` 的 `{action:"wait", ms}` | `index.js:36`、`:1727-1728`、`:1461-1476` ✅ |
| 等待可被中断 | 是：settle 按 120ms 分片，每片前 `Assert-Alive`；`abortableWait` 按 100ms 分片轮询 signal 与 cancel 文件 | `_dsh-action.ps1:598-612`、`index.js:1420-1458` ✅ |
| 严格顺序/原子性 | 单动作内是串行同步的；批处理逐步串行（`for` + await） | `index.js:1853-2000` ✅ |
| 按键按下/释放独立动作 | **不支持**（无 mouseDown/Up、keyDown/Up 动作） | `index.js:1274` ✅ |
| 长按 / 组合键按住 | 只能靠 `key` 的 SendKeys 串（如 `ctrl+a`），无法"按住 Ctrl 再 click" | `_dsh-action.ps1:119-163`、`:306-315` ✅ |
| 拖拽 from/to | 支持（`x,y` → `toX,toY`） | `:360-365` ✅ |
| 拖拽时长/速度 | **不支持**，固定 24 步 × 18ms | `:98-117` ✅ |
| 相对坐标移动 | **不支持** | `_dsh-win32.ps1:44` 常量声明未用 ✅ |
| 精确坐标 | 支持，`SetCursorPos` 物理像素绝对值；`move` 后回读校验最多 200ms | `:348-359` ✅ |
| 控件级定位 | 支持 `target`（索引，仅 `desktop_control`），但索引跨调用不稳定（有 role+name 复核） | `index.js:1606-1665`、`_dsh-action.ps1:222-252` ✅ |
| 中途停止 | **支持，四层机制**：① Esc 热键（覆盖层 `RegisterHotKey` 0x1B）→ 写 cancel 文件 → 各检查点抛 `cancelled`；② 工具 `exec.signal` abort；③ `timeoutMs`(20s) 超时 kill；④ `stopOnError` 逐批中断 | 见下 ✅ |
| 停止的即时性 | **不是即时的**：只在检查点生效（`Assert-Alive`、每 4 个拖拽步、settle 每 120ms 片、每步序列前），动作内部（如 45ms 保持、SendKeys）不可打断 | `_dsh-action.ps1:38-43`、`:104` ✅ |
| 取消后的副作用 | 已知：darg 的 finally 仍会 `Button(up)`；剪贴板恢复到 finally；`type` 已粘贴的内容不会回滚 | `:98-117`、`:165-194` ✅ |

取消链条的实现细节：

- 覆盖层注册 `RegisterHotKey(hwnd, 1, 0, 0x1B)`（`_dsh-overlay.ps1:112`、`:429`），按下后写宿主发布的 cancel token。
- `beginTakeover(cancelPath, config)` 写 `show.txt`（内容即 cancelPath）并 spawn 覆盖层（`index.js:555-589`）。
- `tookEsc(dir, sinceMs)` 用 `esc.txt` 的 `mtimeMs >= sinceMs` 判定"是本次操作期间按的"（`:647-654`）。
- Node 侧 abort 不只 kill：`abort()` 先把 `'stop'` 写进 cancelPath 再 `child.kill()`（`:157-169`），因为"杀进程会让目标处于未知状态"。
- worker 模式下超时**会 kill 整个 worker**并 reject "unknown fate: kill the worker"（`:387-442`），随后下一次请求重新启动 worker。

---

## 7 录制能力现状：**没有**

全文搜索（`lib/scripts/` 与 `lib/index.js`）：`Hook|SetWindowsHookEx|WH_KEYBOARD|WH_MOUSE|GetAsyncKeyState|RegisterHotKey|GetKeyState|record|录音|录制` 仅 **3 处命中，且都在 `_dsh-overlay.ps1`**：

| 命中 | 内容 | 性质 |
| --- | --- | --- |
| `_dsh-overlay.ps1:112` | `[DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr h, int id, uint mod, uint vk)` | 仅声明 |
| `_dsh-overlay.ps1:429` | `RegisterHotKey($global:DshOvHwnd, 1, 0, 0x1B)` | **只注册 Esc 一个热键**，用于取消 |
| `_dsh-overlay.ps1:595` | `$source.AddHook([System.Windows.Interop.HwndSourceHook]{...})` | WPF 窗口消息钩子（本窗口消息），**不是全局输入钩子** |

结论（✅）：

- **没有**低层键鼠钩子（`WH_KEYBOARD_LL`/`WH_MOUSE_LL`）、**没有** `GetAsyncKeyState` 轮询、**没有**录制回放/事件时间戳记录、**没有**"录制会话"数据结构。
- `_dsh-capture.ps1` 是**截屏**（`CopyFromScreen`），名字里的 capture 指画面捕获，与键鼠录制无关。
- `_dsh-overlay.ps1` 头注释明确写："The halo is DRAWING, not the pointer itself: this process never calls SetCursorPos and never installs an input hook"（`:2-12`）——作者刻意不装输入钩子以避免给用户鼠标加延迟。✅
- 唯一"类录制"能力是 `windows`/`controls` 的**状态快照**，以及截图文件（`.dsh-pilot/screen-*.png`，保留 `captureRetention=30` 张，`index.js:747-772`）。✅

---

## 8 其他插件能否直接复用其执行能力（**最关键**）

### 8.1 结论

| 复用设想 | 结论 | 依据 |
| --- | --- | --- |
| `ctx.get('pilot')` / `ctx.get('desktop')` 拿到服务 | **不可行** | 全文**无** `ctx.provide(...)`；`inject` 只有 `['tools']`（`index.js:56`）✅ |
| `import { runAction } from '@momasiku/dsh-pilot'` | **不可行** | `export` 只有 `Config, apply, inject, name, pruneAbsent, windowInfoOf`（`:2023`）✅ |
| 复用 warm worker（`actionWorker`） | **不可行** | `const actionWorker = new ActionWorker()` 是模块私有（`:473`），未导出、未挂 ctx ✅ |
| 复用 `runAction` / `runCapture` / `runSequenceStep` / `capture` | **不可行（直接）** | 这四个都是模块内部 `function`，未 export（`:501`、`:708`、`:1461`、`:797`）✅ |
| 通过宿主工具注册表反查已注册工具的 `execute` | 🔬 需 POC | 依赖 `@deepseek-ai/dsh-tools` 是否暴露 `get`/注册表；本包只用了 `register`，代码里没有先例 |
| **直接 spawn 它的 ps1** | **可行（最稳）** | 参数契约完备且稳定，见 8.2 ✅ |
| **`import` 本包 + 假 ctx 调 `apply()` 截获 tool 定义** | **可行但脆弱** | `apply` 只用到 `ctx.tools.register`/`ctx.get`/`ctx.effect`，见 8.3 🟡 |
| 让 LLM 转调 | 不属于"不经 LLM" | — |

### 8.2 可行路径 A：直接调用 ps1（推荐）

不需要 DSH 插件运行时，只需 Node + Windows。三条入口：

1. **一次性动作**：`powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File lib\scripts\desktop-action.ps1 -ParamsPath <json文件>`
   输入字段（`desktop-action.ps1:9-11` 头注释 + `_dsh-action.ps1:257-305` 读取）：`{action, x, y, toX, toY, amount, text, key, title, button, hwnd, cancelFile, settleMs}`，输出单行 JSON，exit 0/2。✅
2. **一次性截图**：`desktop-probe.ps1 -ParamsPath <json>`，输入 `{out, screen, window, region, includeCursor, rulers?}`（`desktop-probe.ps1:34`、`_dsh-capture.ps1:44-65`）✅
3. **常驻 worker（低延迟，~毫秒级）**：`desktop-worker.ps1`，协议在 `desktop-worker.ps1:7-16`：首行回 `{ok:true,ready:true,pid}`；之后每行一个 **base64(UTF-8 JSON)** 请求，字段 `{id?, kind?: 'action'|'capture', quit?, ...}`，回包带 `id`；`{quit:true}` 退出。✅ 这正是 `index.js:295-333` 的做法，一个 warm 进程省掉每次约 0.9s 的 PowerShell 启动（注释 `:43`）。

代价与注意：需要自己管理子进程生命周期、超时（kill 会让目标状态未知，见 §10）、`%TEMP%` 里的 C# DLL 缓存（`_dsh-win32.ps1:165-181`）。🟡 但这是唯一**完全不依赖 DSH 内部 API** 的路径。

### 8.3 可行路径 B：`apply()` 假 ctx 截获工具

`apply` 对外部环境的全部依赖只有三处（`:1523-2021`）：`ctx.tools.register(tool)`、`ctx.get('attachments')`、`ctx.get('llm')`、`ctx.effect(fn)`。因此可以：

```js
const mod = await import('@momasiku/dsh-pilot');   // 0.7.7 的 exports 里有 apply
const tools = {};
const fakeCtx = {
  tools: { register: (t) => { tools[t.name] = t; } },
  get: (id) => undefined,          // attachments/llm 缺席 → 截图路径会抛错，动作路径不受影响
  effect: () => () => {},
};
mod.apply(fakeCtx, {});            // 得到 tools.screen_view / desktop_control / desktop_sequence
await tools.desktop_control.execute({ action: 'click', x: 10, y: 10 }, { signal, agent: { session: { header: { cwd }, requestHeader: () => ({}) } } });
```

🟡 可行，但需注意：

- `exec` 形状是内部契约（`exec.signal`、`exec.agent.session.header.cwd`、`exec.agent.session.requestHeader()`），升级即可能变（`index.js:732-738`、`:867-879`）。
- 截图路径依赖 `ctx.get('llm')` 做图像能力校验、`ctx.get('attachments')` 做投递，假 ctx 里拿不到就会抛错或只回文件——**动作路径不依赖这两者**。
- 绕过宿主的工具审批/权限链路（本插件自身没有风险闸门以外的钩子），安全责任转移到调用方。🔬
- 模块顶层有 `actionWorker` 单例（`:473`），假 ctx 下也能正常 warm，但会与真插件争同一份 `%TEMP%` scratch 与覆盖层 mutex（`_dsh-overlay.ps1:18-31` 有命名互斥，不会双开）。🟡

### 8.4 为什么"服务化"没做（事实陈述，不做价值判断）

`inject: ['tools']`（`:56`）+ 无 `provide` ⇒ 设计上是**面向 LLM 的终端工具**，不是面向其他插件的能力提供方。所有编排逻辑（序列归一化、风险分级、取消、截图去重）都绑定在 tool 的 `execute` 里，没有抽出可复用的 API 层。✅

---

## 9 依赖与许可

| 项 | 事实 | 证据 |
| --- | --- | --- |
| license | MIT（允许商用、修改、再发布、再许可，需保留版权与许可声明） | `package.json:5`、`LICENSE` ✅ |
| 运行时依赖 | 仅 `@deepseek-ai/schemastery ^3.18.2`（纯 JS，无 native） | `package.json` `dependencies` ✅ |
| peerDependencies | `@deepseek-ai/cordis ^4.0.2`、`@deepseek-ai/dsh-attachment`、`@deepseek-ai/dsh-llm`、`@deepseek-ai/dsh-tools`（后三者允许 0.1.5-rc.2 ~ 0.2.x） | `package.json` ✅ |
| native 模块 | **无**（无 node-gyp、无 .node、无 install 脚本） | `package.json`、`files` 仅 lib 与两个配置文件 ✅ |
| 平台约束 / 守卫 | **`package.json` 未声明 `os` 限制**，但实现强绑 Windows（`spawn('powershell.exe')`、`user32.dll`、`SendKeys`），且**无 `process.platform` 检查**（`grep win32\|platform` 只命中注释与 spawn 行）→ 非 Windows 上会以 "could not start PowerShell" 失败 | `index.js:130`、`:195`、`:295`；`_dsh-win32.ps1:20-37` ✅ |
| Node 引擎 | `^22.19.0 || >=24.0.0` | `package.json` `engines` ✅ |

合规判断（只陈述事实）：MIT 允许 fork、内嵌、闭源分发与商业化，义务是"在软件的所有副本或实质部分中保留上述版权声明与许可声明"。若在 dsh-rpa 内**直接复用其 ps1 脚本**，属复制有实质功能的代码，需保留 `LICENSE` 与版权头；若只是**调用**其已安装包（spawn 子进程），属正常使用，不产生再分发义务。上游仓库为 `github.com/momasiku/dsh-pilot`（`package.json` `repository`）。具体条款请法务复核。🟡

---

## 10 稳定性风险清单

| # | 风险 | 证据 | 影响 |
| --- | --- | --- | --- |
| 1 | **强依赖 PowerShell 可执行**：所有能力都是 `powershell.exe` 子进程；启动失败只回 `could not start PowerShell (...)` | `index.js:130`、`:195`、`:295`、`:574` | ExecutionPolicy / 被 AV 拦截 / PowerShell 缺失 → 全功能失效 |
| 2 | **动态编译 C# 并落 DLL 到 `%TEMP%`**（`Add-Type -OutputAssembly dsh-pilot-DshInput-<sha>.dll`） | `_dsh-win32.ps1:165-181`、`:269-278` | 典型 EDR 关注行为；企业终端可能直接阻断或隔离 |
| 3 | **依赖 UI 焦点**：点击前 `Assert-TargetFocus` 校验前台；不匹配直接**拒绝执行**而不是盲发 | `_dsh-action.ps1:74-83` | 安全副作用：无目标窗口时 `click` 会打到"当前前台"任意窗口 |
| 4 | **`focus` 可能失败**：Windows 前台锁（`SetForegroundWindow` 限制）下即便 `AttachThreadInput` 也失败，非 `tolerant` 即抛错 | `_dsh-win32.ps1:127-147`、`_dsh-action.ps1:470-527` | 批处理中途中断；返回的是实测 `IsForeground`，不会假报成功 |
| 5 | **UIA 兼容性**：`FindAll` 扁平列表 + 2000 节点上限；Chromium/Electron 需要惰性建树（代码里对 `total<8` 首次读取 sleep 300ms 重读一次） | `_dsh-uia.ps1:27-114`、`_dsh-action.ps1:411-469` | 控件列表可能为空或截断；索引跨调用失效 |
| 6 | **UIA 索引漂移**：索引不是稳定 ID，只能靠 role+name 复核 | `_dsh-uia.ps1:143-153`、`_dsh-action.ps1:222-252` | UI 动态变化时点错控件（有防护但不是强保证） |
| 7 | **DPI**：三级降级设置，靠 `imageWidth/dipWidth` 反算 scale；宿主 manifest 已声明 DPI 意识时设置是 no-op | `_dsh-win32.ps1:50-55`、`_dsh-capture.ps1:279-283`、`_dsh-overlay.ps1:35-101` | 混合 DPI 多屏下 `originX/Y`/`scale` 可能偏差 → 看图报坐标系统性偏移 |
| 8 | **多屏**：`Screen.AllScreens` 在无消息泵的 warm worker 里**永不刷新**（注释记录实测：13 小时后仍报 1600×900，实际 1024×768），故每帧重新 `EnumDisplayMonitors` | `_dsh-capture.ps1:68-105` | 显示器热插拔/分辨率变更时，若不重枚举会截错区域（本实现已规避） |
| 9 | **截图是屏幕 DC 复制**：被遮挡/最小化窗口截不到；没有 `PrintWindow` | `_dsh-capture.ps1:210` | 后台窗口自动化必须先把窗口抬到前台（无 `SetWindowPos`，只能 `Activate`） |
| 10 | **worker 超时 kill → 未知命运**：请求已送达但超时，代码选择 kill 而非重试 | `index.js:387-442`（"unknown fate: kill the worker"） | 目标可能已被点击一半；只能由上层重查状态 |
| 11 | **Esc 取消靠文件轮询**，非事件；判定用 mtime | `index.js:647-654`、`_dsh-action.ps1:58` | 取消有延迟；系统时钟/mtime 精度敏感 |
| 12 | **剪贴板污染**：`type` 用剪贴板粘贴，异常强杀时剪贴板内容不恢复 | `_dsh-action.ps1:165-194` | 用户剪贴板被覆盖；含敏感数据时是隐私问题 |
| 13 | **截图去重会"看不见"**：同会话像素一致则 `imageSkipped` 不附图 | `index.js:821-832` | 模型误判"没变化"，需 `forceImage` |
| 14 | **覆盖层进程**：WPF 全屏置顶窗 + 命名互斥 + 8s linger；被强杀会残留 mutex/状态文件 | `_dsh-overlay.ps1:18-31`、`index.js:592-608`、`:620-644` | 残留时 `WaitOne(0)` 失败 → 直接 exit，后续按压 Esc 无反应 |
| 15 | **无窗口移动能力**：无 `SetWindowPos`/`MoveWindow` | `_dsh-win32.ps1:20-37` | 多窗口布局类任务无法完成，遮挡问题只能靠 `focus` |
| 16 | **单例串行**：一个宿主进程一个 worker，所有会话排队 | `index.js:473`、`:373-384` | 多会话并发时互相阻塞；20s `timeoutMs` 可能不够长序列 |
| 17 | **`capture` 默认关闭**与描述观感不一致 | `index.js:1719` `=== true` | 调用方以为有图实际没有 |

---

## 11 参考

### 11.1 一手资料（本机，✅ 全部实读）

- `C:\Users\leo\.dsh\profiles\desktop\node_modules\@momasiku\dsh-pilot\lib\index.js`（2,023 行 / 86,782 B，行号以 `read` 工具为准）
- `…\lib\scripts\desktop-action.ps1`（40 行 / 1,928 B）、`desktop-probe.ps1`（43 行 / 1,900 B）、`desktop-worker.ps1`（69 行 / 3,716 B）
- `…\lib\scripts\_dsh-win32.ps1`（280 行 / 15,232 B）、`_dsh-uia.ps1`（168 行 / 8,089 B）
- `…\lib\scripts\_dsh-action.ps1`（629 行 / 33,750 B）、`_dsh-capture.ps1`（321 行 / 16,907 B）、`_dsh-overlay.ps1`（651 行 / 32,346 B）
- `…\package.json`、`…\cordis.patch.yml`、`…\LICENSE`
- `C:\Users\leo\.dsh\profiles\desktop\package.json`（版本与 bundle 成员）

### 11.2 二手资料

- 上游仓库：https://github.com/momasiku/dsh-pilot（tag `v0.7.7` 与本机逐字节一致）；`README.md`（68,680 B）为宣传性文档，与代码不冲突，但**不作为论据**——其中"可以做人能做的任何事"之类表述应与 §6、§10 的能力上限/风险清单对照阅读。

### 11.3 未验证点（需 POC 才能下定论）

1. 🔬 宿主工具注册表能否反查并调用已注册工具的 `execute`（`@deepseek-ai/dsh-tools` 的 API 面未查）。
2. 🔬 把 `apply()` 挂在假 ctx 上的可行性——本文只做了静态推断（`ctx` 依赖仅 4 处），未实际跑通；`exec.agent.session.requestHeader()` 的真实形状未验证。
3. 🔬 混合 DPI 多屏下 `scale`/`originX` 的实测精度（代码有反算，但只在注释里给了单屏例子）。
4. 🔬 `SendKeys` 对中文/IME 输入法、Unicode 组合字符的实际表现（`type` 走剪贴板应无碍，`key` 走 SendKeys 可能有偏）。
5. 🔬 worker 模式下 20s `timeoutMs` 对 `desktop_sequence`(24 步) 是否够用——未见按步数放大的逻辑。
6. 🔬 在无管理员权限 / 目标进程以管理员运行时，`AttachThreadInput` + `SetForegroundWindow` 的成功率与 UIPI 影响。
7. 🟡 `_dsh-overlay.ps1:595` 的 `HwndSourceHook` 具体拦截了哪些消息（只读到回调注册点，未读完整 651 行）。
