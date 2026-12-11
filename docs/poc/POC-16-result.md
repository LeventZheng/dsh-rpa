# POC-16 验证记录：环境、Bundle、Host/Client、native 模块与执行单元

- 状态：**PASS 9 / PARTIAL 3 / BLOCKED 1 / FAIL 0**（2026-12-12）
- 方案来源：`docs/poc/POC-PLAN.md` W0
- 实验代码：`poc/poc-16/`（PROTOTYPE，非正式实现；`node_modules`、下载包不入库）
- 证据：`poc/poc-16/evidence/`（`units.json`、`hook-window.json`、`compose.json`、`electron-hud` 标准输出）
- 运行日志：见各节「证据」

## 0. 环境

两个运行时都做了实测，结果不可互相替代：

| 运行时 | 版本 | ABI(modules) | napi | uiohook 加载 |
|---|---|---|---|---|
| Electron 44.7.0 主进程 / Electron-as-Node | Chromium 144, Node 24.21.0 | 149（Electron 主进程） | 10 | 主进程 7ms；as-Node 6–7ms |
| DSH CLI Host（真实 DSH Host 进程） | Node 26.14.0 | 147 | 10 | 13ms |
| 纯 Node（主运行时 node.exe） | 24.21.0 | 137 | 10 | 7–8ms |

- 桌面端 `D:\Software\DeepSeek Harness.exe` 是 Electron 44.7.0；`ELECTRON_RUN_AS_NODE=1` 时运行 Node 24.21.0。
- DSH Web/桌面 app 由 Electron 主进程加载，插件 Host 代码运行在 Electron 主进程的 Node 层（与本表第一行同 ABI）。

## 1. Host 挂载（桌面端 / CLI）— PARTIAL

- **CLI：PASS。** 独立 `DSH_HOME=C:\Users\leo\.dsh-poc16`、独立 profile `poc16`（`dsh --profile poc16 --from-default-profile web` 生成）。把本 POC 打成 tarball 装入该 profile；`dsh --profile poc16 --dump-config` 出现 `# == dsh-rpa-poc16` 条目，`dsh --profile poc16 headless "ok"` 启动后 `apply()` 写出 heartbeat（pid、execPath、versions、config、native 结果）。
- **桌面端：BLOCKED。** 用户授权明确禁止修改真实 DSH desktop profile，而 `dsh --profile desktop` 被拒（`profile "desktop" is managed exclusively by the Electron application`）；桌面 exe 也不接受 `--user-data-dir`（单实例转发给已在运行的实例后立即退出）。Plan B：在 W1 开发期用 CLI profile 迭代，最终挂载在用户批准后由设置页安装。
- 依据：`evidence/` 中 dump-config 输出与 heartbeat.json。

## 2. Electron 主进程与 Node 下 native require — PASS

- Electron 主进程：`HUD_RESULT` 中 `nativeInMain.ok=true, requireMs=7`。
- Electron-as-Node：`requireMs=6–7`，Hook 在 25s 窗口内捕获注入按键 keydown/keyup 各 6（keycode 30/48/46/2 等）、mousemove 103、mousedown 1。
- 真实 DSH Host（Node 26）：heartbeat 中 `native.ok=true, requireMs=13`，`exports=[EventType,WheelDirection,UiohookKey,uIOhook]`。
- 纯 Node：Worker 7ms、Child 8ms。
- 结论：`uiohook-napi@1.5.5` 的 win32-x64 prebuild 在三种 ABI（137/147/149）下均可加载，无源码编译。

## 3. 打包分发 — PARTIAL

- `npm pack` 产出 `dsh-rpa-poc16-0.0.0.tgz`（1255B，含 package.json/index.mjs/cordis.patch.yml），装进隔离 profile 的 pnpm store 成功（1.8s）。
- 装入后 `index.mjs` 能解析到依赖（`uiohook-napi/dist/index.js`），`cordis.patch.yml` 被组合树识别。
- 未验证：asar 打包后的路径解析、被其他 bundle 依赖安装、分发源（市场/安装包）。Plan B：W1 用 `dsh plugin add` 的正式路径再验，asar 用 vite/electron-builder 的 `asarUnpack` 规则兜底。
- 依据：`evidence/units.json` 的 `#3` 条目。

## 4. 核心单元测试 — PASS

覆盖纯函数：名称校验（trim/非法字符/尾点尾空格/超长/保留名按 uuid 身份放行）、uuid 文件身份、路径解析（默认 Documents + 覆盖优先）、窗口标题匹配、schema（v1 ok / v2 too-new / 类型错误 / target 冲突）、状态机（只允许声明边）。
`17/17` 断言通过（`evidence/units.json`）。

## 5. 依赖 lint — PASS

- 对 `poc/poc-16/lib/*.mjs` 扫描 import/require，白名单外 0 违规；正向对照（写入 `import express`）能被捕获。
- 依赖声明为 `dependencies`（非 optionalDependencies），符合「native 模块失败要显式暴露」。
- 未覆盖：真实 Host 代码继承 DSH 依赖树后的完整 lint（W1 接入 `@deepseek-ai/*` 时再跑）。
- 依据：`evidence/units.json` 的 `#5` 条目。

## 6. Dock↔Host 往返 — BLOCKED

- 需要 client 侧（composer dock/设置页）编译产物，当前工作区没有 DSH client 构建链；按授权也不能装进真实 desktop profile。
- Plan B：W1 先做 Host 侧 `ctx.remote.commands.execute()` 注册与 tool/service 双入口单测（纯 Node 可跑），UI 往返在 P2 用 DSH client 构建验证；contract 已在 ADR-0008 固定为 request/ack/event 五类。

## 7. HUD 窗口 — PASS（Electron 主进程实测）

`poc/poc-16/electron/main.cjs` 用独立 electron.exe 44.7.0 启动：

- `alwaysOnTop=true`（level `screen-saver`），窗口失焦 400ms 后仍 `visible=true, alwaysOnTop=true`；
- `focusable=false`、`skipTaskbar=true`、`setPosition` 生效（bounds `{x:1640,y:922,w:260,h:90}`，150% 缩放下 1px 一致）；
- 渲染进程 `sandbox:true, contextIsolation:true, nodeIntegration:false`：页面内 `typeof require === "undefined"`、`typeof process === "undefined"`、`require('fs')` 抛 `ReferenceError` → 渲染层被完全隔离，HUD 只走 IPC。
- 残留风险：进程级「快速点 X / 是否挡住任务栏」与真实的 DSH 窗口层级同屏竞争未测（需在真实 profile 做，属 W1 体验验收）。

## 8. Worker/Child Process — PASS

- Worker Thread 与 Child Process 两种执行单元：native 加载、`start/stop`、`terminate/kill` 后重新拉起均成功（重启可用即视为资源释放到可复用）。
- 崩溃隔离：Child 内 `throw` → 子进程 exit code 1，父进程存活并继续。
- 取消信号：Worker `terminate()` 6ms；Child `SIGKILL` 9–11ms。
- 打包后依赖解析：装入 profile 的包能解析 `uiohook-napi`（见 #3，asar 未测）。
- 依据：`evidence/units.json` 的 `#8/#11` 条目。

## 9. IPC 延迟 — PASS

200 次 ping/pong 往返：Worker p50 0ms / p95 0ms / max 1ms；Child p50 0ms / p95 1ms / max 1ms（均 < 20ms 验收线）。
注意：本机单机空载；高负载/大消息体积未测，W1 加 64KB payload 场景。

## 10. 自旋时 stop ≤ 100ms — PASS

同步自旋循环（`Atomics.load` 轮询、不交还事件循环）中，主线程置位停止标志后循环 0ms 内观测到（spin 134ms 后退出）。说明「Recording 停止标志」可以覆盖非协作式自旋；Child 路径的强杀兜底见 #11。

## 11. 强杀与进程回收 — PASS

- 自己启动的 heartbeat 子进程 `SIGKILL`：9–11ms 退出，heartbeat 计数不再增长。
- 父进程存活，可再次拉起（见 #8 重启断言）。
- 未覆盖：Windows Job Object 级的整树回收（W1 用 `taskkill /T` 或 Job Object 兜底）。

## 12. 临时文件清理 — PASS

原子写留下的 `.tmp-*` 与 0 字节孤立文件被清理（3 个），有效文件保留；POC-02 已验证崩溃后残留可被下次启动的清理逻辑删除。

## 13. 快速禁用/启用 — PARTIAL

- 组合层：从 profile `bundles` 移除本 bundle 后重启 → 无 heartbeat；加回 → heartbeat 出现（`evidence/compose.json`，disabledExit=1/disabledHeartbeat=false，enabledExit=1/enabledHeartbeat=true）。说明禁用/启用只需改 profile 组合并在下次启动生效。
- UI 层（设置页开关、运行中热停）：未测（依赖 client，#6 同因）。

## 结论与 Plan B

- **能成立**：Electron 主进程项目里加载 native Hook、Host service 常驻、HUD 窗口、Worker/Child 执行单元、IPC 性能、强杀/清理、独立 profile 的挂载与禁用。
- **仍待验证**：真实 desktop profile 的安装与 UI 开关（#1 桌面半、#6、#13 UI 层）、asar 分发（#3 剩余半）。
- **建议**：W1 以 CLI profile 为宿主闭环 Host/工具/存储；P2 再拿用户批准在桌面端做安装与 dock 往返验收。上述三项不构成方案否决，但它们是 W1 结束前必须关闭的验收项。

## 证据清单

| 文件 | 内容 |
|---|---|
| `poc/poc-16/evidence/units.json` | 17 条断言详情（#3/#4/#5/#8/#9/#10/#11/#12） |
| `poc/poc-16/evidence/hook-window.json` | 6s 全局 Hook 窗口、stop 6ms、事件计数 |
| `poc/poc-16/evidence/compose.json` | 禁用/启用组合效果 |
| 终端输出 | `HUD_RESULT`（#7）、`HOOK_RESULT`、`UNITS_RESULT` |
