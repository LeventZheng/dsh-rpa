# 架构分层：单 Bundle 三层（core / host / client）+ surfaces，可替换 ExecutionUnit

- **Status**: accepted
- **Date**: 2026-12-12
- **来源**: grill-with-docs 第 14 轮（用户 m01138）
- **关联**: ADR-0002（vendor）、ADR-0005（存储）、ADR-0009（UI 表面）、ADR-0010（工具）、ADR-0013（执行单元）、POC-16

## 形态

1. MVP = **单一 npm 包 + 单一 Cordis Bundle**，含 Host 与 Client 两个插件条目；具体声明方式以真实 DSH 验证为准（POC-16）。
2. 不拆多个 npm 包、不引入 Monorepo、不做通用插件框架、不为想象出的「其他消费者」提前抽象。
3. `core` **零 DSH、零 Cordis、零 Electron、零 UI 框架依赖**，可脱离 DSH 跑核心测试。
4. `core` 按职责划模块（不要求提前建空目录）：`protocol`、`state`、`storage`、`capture`、`replay`、`execution`、`platform/win32`。
5. **`platform/win32` 独立模块**：集中封装 Win32 API、CoordinateMapper、窗口身份、键盘布局等，**采集与回放不得各写一套**。

## 三层 + 表面

```
package.json          cordis bundle 声明
cordis.patch.yml      host 条目 + client 条目
src/
  core/               protocol / state / storage / capture / replay / execution / platform
  host/               Host Service 装配、DSH API 适配、6 个工具注册、授权、全局快捷键、托盘、HUD 窗口、IPC
  client/             Dock（DSH 渲染进程内的 client 插件）
  surfaces/hud/       独立悬浮胶囊页面（最小权限渲染）
  shared/contracts    跨层命令、状态快照、通信类型、DTO（不含业务实现与原始事件流）
```

6. `client` 只负责 Dock 表现层；`surfaces/hud` 只负责悬浮胶囊页面；**二者都不直接访问核心引擎、文件系统或 native API**。
7. `shared/contracts` 只放契约（命令、快照、DTO），**不放敏感原始事件流**。
8. 所有入口（Agent Tool、Dock、HUD、托盘、快捷键）**统一经 Host Service**，不允许绕过授权、任务锁、状态机。
9. 状态机实现放 `core/state`，但**运行实例由 Host Service 独占**；执行单元与 UI 不得各自维护业务状态机。
10. 用 lint / 架构测试**约束依赖方向**：禁止 `core` 反向依赖 `host`/`client`/`surfaces`/DSH/Electron。

## ExecutionUnit

11. 接口只抽象必要能力：启动、命令传递、状态通知、取消、异常处理、资源释放；**不做通用任务调度框架**。
12. Worker Thread 与 Child Process 都是候选；若性能都达标，**优先子进程**（崩溃隔离与 watchdog 更强）。
13. MVP 只实现**一种**经 POC 验证的生产执行单元，不同时维护两套。
14. **不预设录制在主进程**：uiohook 的加载位置、回调线程、生命周期、进程隔离能力由 POC-16 验证；主进程方案若稳定达标即可采用。
15. 执行单元必须验证**紧急停止信号在自旋等待、阻塞、异常下也能及时生效**，不能只依赖可能排不上队的普通异步消息。
16. 测试分层：单元 / 存储集成 / Windows 平台集成 / DSH 集成 / 端到端；核心逻辑用**可替换时钟、注入器、平台适配器**做确定性测试。

## HUD（悬浮胶囊）

17. HUD 用**独立 BrowserWindow**（候选实现，须 POC 验证），遵守 ADR-0009 的焦点保护、置顶、鼠标穿透、控制事件过滤、降级规则。
18. HUD 渲染页面最小权限：`nodeIntegration=false`、`contextIsolation=true`、`sandbox=true`，仅通过**受控 Preload/IPC** 访问 Host Service。
19. Host 对所有跨进程命令做**参数校验、状态校验、必要授权校验**；UI 与执行单元**都不能**替 Agent 批准授权。

## 生命周期与其余

20. 所有资源统一生命周期管理：Hook、Worker/子进程、IPC 监听、全局快捷键、托盘、BrowserWindow；**插件卸载/重载必须正确释放**。
21. `vendor/` 按 ADR-0002 管理复用的 pilot 源码，保留许可证、来源版本、PATCHES；**生产代码不得依赖本机已安装的 pilot**。
22. POC 代码与生产代码分离：`docs/poc/` 存验收标准与结果，`poc/` 存实验代码；POC 通过 ≠ 实验代码可直接生产。

## 验证状态（2026-12-12，POC-16；2026-12-12 复审修订）

实测记录（详见 `docs/poc/POC-16-result.md`，证据 `poc/poc-16/evidence/`）。复审后区分「加载成功 / 启停成功 / 收到事件 / 取消生效」四件事，不再合并表述：

- **第 1 条（单包单 Bundle）**：`package.json` 只放 `dsh.bundle.patch: ./cordis.patch.yml`，包装入独立 profile 后 `dsh --dump-config` 出现 `# == dsh-rpa-poc16` 且 `apply()` 执行、host 条目生效。**client 条目、插件列表显示、禁用后消失均未验证**（无 client 构建链、不得改真实 desktop profile）→ 留 POC-06/POC-12 在获得桌面 profile 授权后验证。
- **第 11–13 条（ExecutionUnit）**：Worker 与 Child 的最小五接口均可用（起停/命令/取消/释放）；1000 次 IPC 往返（`hrtime` 微秒）：Worker p50 33.8 / p95 85.3 µs，Child p50 82.5 / p95 174.8 µs，>20ms 0 次。**Child Process 只是首选候选**——最终选型待 POC-12（watchdog/恢复）与 POC-15（回放/紧急停止）后决定，届时再回写本条。
- **第 14 条（录制位置）**：`uiohook-napi@1.5.5` 在 Electron 主进程（ABI 149）7ms、Electron-as-Node 6–7ms、真实 DSH Host（Node 26，ABI 147）13ms 加载成功——**加载**可行；**收事件**只有注入输入证据（Notepad 探针，keydown/keyup 各 6），**真实物理输入未测**（POC-09）；主进程常驻录制的 CPU/吞吐与 UI 竞争未测。
- **第 15 条（停止信号）**：只测到 T0（发出指令）→ T1（自旋循环观测标志）= 0ms；T2（停止注入）/T3（安全释放）未测，完整紧急停止归 POC-15。强杀路径 9–11ms 可作兜底。
- **第 17–18 条（HUD）**：**独立 Electron 44.7 应用内**成立：`alwaysOnTop(screen-saver)`、失焦仍置顶、`focusable:false`、`skipTaskbar`、150% 缩放 bounds 1px 一致；`sandbox+contextIsolation+nodeIntegration:false` 下渲染层 `require`/`process` 不可见。**在真实 DSH Host 内创建、IPC 通信、控制事件过滤、卸载清理均未验证**。
- **第 20 条（生命周期）**：Hook `start/stop` 成对可用、6s 窗口 stop 6ms；进程退出即释放。**插件卸载/重载的资源释放（hook、IPC 监听、Worker/Child、快捷键、托盘、HUD 窗口、残留进程）未测**（POC-16 #12 NOT TESTED），临时文件清理不等同于卸载清理。
- **第 11 条（崩溃隔离）范围**：只证明 JS 异常（exit 1）时可隔离、父进程存活、可重启；native AV/abort/句柄泄漏未测（POC-12）。

## 后果

- `core` 的「零 Electron」约束意味着 Host 要把 Electron 能力（托盘、窗口、快捷键注册）挡在适配层，core 只认接口。
- `ExecutionUnit` 提前抽象会在 POC 前多写一点胶水，但避免把架构焊死在 Worker Thread 上。
- HUD 用独立 BrowserWindow 后，跨进程 IPC 成为安全边界：`shared/contracts` 的每个 DTO 都要能被 Host 侧校验。
- lint 依赖规则要现在加，否则 `core` 一旦 import 了 DSH 类型，后面拆包就晚了。
