# POC-16：Bundle 装配、native 加载、ExecutionUnit 与资源生命周期

- **归属**: ADR-0014（架构分层）
- **目的**: 证明这套分层能真的装进 DSH：单 bundle 双条目、native 模块在 Electron 44 里加载、HUD 独立窗口、Worker/子进程回放、卸载时资源全释放。
- **共享**: 场景 2/9 与 POC-01 类环境项、POC-11（工具注册）、POC-12（watchdog）、POC-15（紧急停止）。

## 验证项与验收标准

| # | 场景 | 通过标准 |
| --- | --- | --- |
| 1 | Bundle 装配 | 单 package + `cordis.patch.yml` 双条目（host + client）在真实 DSH 中加载成功，插件列表出现；禁用后完全消失 |
| 2 | native 加载 | `uiohook-napi` 在 Electron 44（Node 24 ABI）主进程中 `require` 成功并收到真实键鼠事件（不是仅编译通过） |
| 3 | 打包分发 | 按插件方式打包安装到干净 profile：native `.node` 被正确携带/解析；不依赖本机全局 node_modules |
| 4 | core 可测 | `core` 在不 import 任何 DSH/Electron 的情况下跑通协议/状态机/存储单测（CI 里即可执行） |
| 5 | 依赖方向 | lint/架构测试能拦住 `core → host` 或 `core → electron` 的 import（故意违规一次验证会失败） |
| 6 | Host↔Client 通信 | Dock 读取 Host Service 状态快照、下发命令：延迟 p95 < 50ms；状态与服务端一致（无各自状态机） |
| 7 | HUD 独立窗口 | HUD 作为独立 BrowserWindow：置顶、不抢焦点、可拖动、鼠标穿透可选；DSH 最小化后仍可见；`nodeIntegration=false`/`contextIsolation=true`/`sandbox=true` 生效（渲染进程无法直接 require fs） |
| 8 | 执行单元候选 | Worker Thread 与 Child Process 各实现最小 `ExecutionUnit`：启动/命令/状态/取消/释放五项接口可用 |
| 9 | 通信延迟 | 主进程 → 执行单元命令往返 p95 < 20ms；取消命令在上报延迟下仍能生效 |
| 10 | 紧急停止 | 执行单元处于自旋等待时发停止：≤ 100ms 内生效（与 POC-15 场景 11 同测） |
| 11 | 崩溃隔离 | 执行单元被强制杀死：Host 仍存活、状态机进入 terminal、安全释放被执行/上报、可重新启动任务 |
| 12 | 卸载清理 | 插件禁用/重载：hook 停止、Worker/子进程退出、IPC 监听移除、全局快捷键注销、托盘销毁、HUD 窗口关闭；无残留进程（任务管理器核对） |
| 13 | 并发启动 | 快速禁用→启用→再禁用：不产生重复 hook、重复托盘图标、僵尸执行单元 |

## 失败标准

- 只能在开发环境 `node_modules` 下跑，打包安装即坏。
- 卸载后仍留着 hook 或子进程（用户键鼠被持续监听）。
- HUD 窗口能用 `require('fs')` 读写文件（沙箱失效）。
- Dock 与 Host 各有一份状态，出现「UI 说录制中、服务端已停」的分裂。

## 产出物

`docs/poc/POC-16-result.md`：13 项结论 + 执行单元选型结论（Worker vs 子进程）+ HUD 可行性结论 + 打包方式说明；回写 ADR-0014。
