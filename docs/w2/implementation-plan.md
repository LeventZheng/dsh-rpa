# MVP 实施里程碑（M0–M7，草案 v2 · 未授权）

> 状态：**草案**。依据 ADR-0001..0014、`docs/DECISION-SUMMARY.md`、`docs/poc/*-result.md`、`docs/poc/POC-PLAN.md`。
> 本方案只覆盖 W2（核心引擎与最小可用面）；W3（上下文捕获）、W4（缓冲/性能加固）、W5（打包分发）另行出方案。
> 约束：W2 **不做**工作流编辑/参数化/条件/循环、批量回放、任务队列、云同步、跨分辨率自适应（ADR-0001）。

## 1. 交付物与里程碑

| 里程碑 | 交付内容 | 退出条件（可验证） |
| --- | --- | --- |
| M0 基础决策 spike（0.5d） | ① `SendInput` 调用方式；② 全局热键注册方式；③ 单包双条目加载 | 三个 spike 各有一个 `spikes/` 下可复跑脚本 + 结论写入本文件附录 |
| M1 骨架 + 依赖规则（1d） | `src/{core,host,client,surfaces,shared}` 目录、TS 工程、lint 依赖规则、`core` 单元测试跑通 | `pnpm test` 通过；`core` 反向依赖检查失败用例存在 |
| M2 协议 + 存储（2d） | `core/protocol`（schema v1 + 校验器）、`core/storage`（UUID 目录名 + 每 Workflow 一个 JSON 文件（ADR-0005）、原子写、只读/ENOSPC 报错、schema 版本检测与拒绝——**不做迁移器**） | 用 POC-02 的六个场景做集成测试全绿 |
| M3 采集 + 规范化（3d） | `core/capture`（uiohook 包装、有界缓冲、JSONL 落盘）、`core/platform/win32`（键码、坐标、窗口身份）、`Normalizer` | 真实录制产出可回放事件流；配对/顺序/时钟断言同 POC-09/13 |
| M4 回放引擎（3d） | `core/replay`（绝对时间轴、Injected State、安全释放）、`core/execution`（执行单元封装） | POC-15 场景在 `node` 环境下全部 PASS，或经评审明确降级（不设数量门槛） |
| M5 Host Service + 6 工具（2d） | 授权门、任务锁、状态机、六工具注册、返回脱敏 | 工具集成测试：未授权拒绝、过期拒绝、taskId 校验 |
| M6 三表面（3d） | Dock（client 插件）、HUD（独立窗口）、托盘 + 六态同步 | 手动验收清单（见 §7）通过 |
| M7 集成收口（1d） | 端到端：录制→保存→回放→中止→崩溃恢复 | `docs/poc/POC-11×12×15` 的 E2E 子集通过 |

合计 ≈15.5 人日（单人）。**M0 的三个 spike 必须先做**，任一失败都会改变 M3/M4 的实现选型。

## 2. 目录与依赖方向（ADR-0014）

```
src/
  core/            # 零 DSH / 零 Electron / 零 UI；可独立跑 node 测试
    protocol/      # 事件 schema、版本、校验、序列化
    storage/       # workflow 目录、原子写、迁移、错误码
    capture/       # uiohook 适配、缓冲、JSONL writer、时钟
    normalize/     # keycode→语义、坐标→物理、窗口事件（ADR-0012 五件）
    replay/        # 时间轴、注入器接口、Injected State、安全释放
    execution/     # ExecutionUnit 接口 + 子进程实现（候选）
    state/         # Runtime / TaskResult / WorkflowStatus 三套状态与状态机
    platform/win32 # 唯一的 Win32 访问层（SendInput/GetCursorPos/窗口/DPI/热键）
  host/            # Host Service、DSH 适配、6 工具、授权、热键、托盘、HUD、IPC
  client/          # Dock 表面（client 插件）
  surfaces/hud/    # 悬浮胶囊页面（sandbox 渲染）
  shared/contracts # 命令/快照/DTO（不含原始事件流）
vendor/            # pilot PS1 副本 + LICENSE + PATCHES（ADR-0002）
```

依赖规则（lint 强制）：`core` 不得 import `host/client/surfaces/@deepseek-ai/*/electron`；`client`、`surfaces` 不得 import `core`；`host` 只经 `shared/contracts` 与 UI 通信。

## 3. 核心接口（签名即契约）

### 3.1 protocol

```ts
export type EventType = "key_down" | "key_up" | "mouse_down" | "mouse_up"
  | "mouse_move" | "mouse_wheel" | "window_switch";

export interface RawEvent {            // 采集层内部形态，不落盘
  type: EventType; t: number;          // 单调毫秒（相对录制起点）
  keycode?: number; scancode?: number; extended?: boolean;
  vk?: number; shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean;
  x?: number; y?: number; wheelDelta?: number; button?: number;
}

export interface StoredEvent {         // 落盘形态，schema v1
  seq: number; t: number; type: EventType;
  key?: { code: string; scan: number; extended: boolean; vk: number; mods: number };
  pos?: { x: number; y: number; button?: number; delta?: number };
  win?: { pid: number; hwnd: string; className?: string; rect: [number, number, number, number]; dpi: number };
}

export const SCHEMA_VERSION = 1;
export function validateEventLine(line: string): { ok: true; event: StoredEvent } | { ok: false; code: string };
```

规则：`code` 是设备无关名（`KeyA`/`ControlLeft`/`Numpad0`），`scan` 保留原始扫描码（POC-13 结论：`keycode` 即扫描码、无 rawcode 字段），`mods` 位掩码快照；**禁止**用 `keycode` 反推字符。

### 3.2 storage

```ts
export interface WorkflowMeta {
  schemaVersion: 1; id: string;            // uuid v4
  name: string;                            // 显示名，可含任意 Unicode
  createdAt: string; updatedAt: string;    // ISO
  status: "draft" | "saved";
  appHints: { executables: string[]; titles: string[] }; // 脱敏后的提示，不含完整标题
  summary: { durationMs: number; eventCount: number; clicks: number; keys: number };
  manualInputs: { reason: "password" | "privacy-pause" | "unreliable-text"; seq: number }[];
}

export interface Storage {
  root(): string;                          // Documents/dsh-rpa/workflows
  list(opts: { includeDrafts: boolean; limit: number; offset: number; keyword?: string }): Promise<WorkflowMeta[]>;
  read(id: string): Promise<{ meta: WorkflowMeta; events: AsyncIterable<StoredEvent> }>;
  createDraft(meta: Omit<WorkflowMeta, "id" | "createdAt" | "updatedAt">): Promise<WorkflowMeta>;
  appendEvent(id: string, e: StoredEvent): Promise<void>;   // 追加写，不整文件重写
  finalize(id: string): Promise<WorkflowMeta>;              // draft → saved，原子
  remove(id: string): Promise<void>;
}
```

落盘布局：`<root>/<uuid>/meta.json` + `<root>/<uuid>/events.jsonl`。原子写：`tmp-<rand>.json` → `fsync` → `rename`；同名冲突 → `-2` 后缀；**不静默切换目录**（只读/EPERM 抛出可读错误，附实际路径）。

### 3.3 capture

```ts
export interface CaptureSession {
  start(opts: { stopOnForegroundChange: boolean }): Promise<void>;
  stop(): Promise<{ events: number; bytes: number; lastSeq: number }>;
  on(ev: "event" | "error" | "stopped", cb: (e: any) => void): void;
}
```

要点（ADR-0006 第 13 条 + POC-09 §9）：**有界缓冲 + 批量写**，内存内不保留全量 `events[]`；缓冲上限（如 8k 事件 / 4MB）与刷新周期（如 250ms）为常量，W4 再调；超限 → **安全停止并保留已写数据 + 明确错误码**，不采样/不丢弃。

### 3.4 replay

```ts
export interface ReplayPlan { events: StoredEvent[]; startAt: number; }
export interface ReplayResult {
  planned: number; injected: number; failed: number;
  timing: { p50: number; p95: number; max: number };
  code?: "timing-abort" | "injection-partial" | "external-conflict" | "window-mismatch";
  released: { keys: string[]; buttons: number[]; unresolved: string[] };
}

export interface ReplayEngine { run(plan: ReplayPlan, signal: AbortSignal): Promise<ReplayResult>; }
```

要点（ADR-0013）：绝对时间轴（`startAt + event.t`）；`hrtime.bigint()` 为基准（POC-15 选型后回写）；P95≤15ms、200ms 中止；每次 `SendInput` 校验返回值；Injected State 记录并统一释放；**不追帧、不批量预注入**。

### 3.5 host service / tools

```ts
export interface RpaHostService {
  requestRecording(input: { name?: string }): Promise<{ taskId: string; state: RuntimeState }>;
  requestReplay(input: { workflowId: string }): Promise<{ taskId: string; state: RuntimeState }>;
  abort(taskId: string): Promise<{ ok: boolean }>;
  status(taskId?: string): Promise<TaskSnapshot>;
  // 授权：绑 taskId + workflow 内容哈希；过期作废
}
```

六工具按 ADR-0010 表注册；所有返回值带 `status` + 证据字段（`injected`/`eventCount`），**不含**按键序列、文本、标题全文、绝对路径。

## 4. 从 POC 落地的硬参数（实现时必须遵守）

| 来源 | 参数/规则 |
| --- | --- |
| POC-13 §7 | 配对按 `keycode`，不依赖修饰键状态、不假设相邻 |
| POC-13 §8 | `keycode` = 扫描码（含 `0xE0` 前缀时用高位判别，比较前必须归一化）；无 rawcode 字段，不得伪造 |
| POC-14 §7/§9 | 内部坐标 = 物理像素；Electron/UI 交互按**每显示器 scaleFactor** 换 DIP，禁止全局比例 |
| POC-14 §11 | 注入用 `MOUSEEVENTF_ABSOLUTE|VIRTUALDESK` + 虚拟桌面原点归一化；误差验收 ≤1px；**回放前把坐标映射进某显示器 rect**，规避显示空洞 |
| POC-09 §9 | 采集管线可承载 ≥19k ev/s（合成）；真实路径受注入器限制；落盘 120B/事件基准 |
| POC-09 长稳 | 内存随事件数增长 ≈230B/事件（Node）→ 正式引擎必须有界缓冲 |
| POC-16 | 单包单 bundle 可加载；`core` 零 Electron；执行单元优先子进程但待 POC-12/15 定 |
| POC-15 | `SendInput` 内部阻塞（约 309ms/次）为最高风险，见 §6 |

## 5. 状态机（ADR-0011）

三套状态**分离存储、不互相推导**：

- Runtime：`idle → preparing → recording → finalizing → saving → idle`；`idle → authorizing → preflight → countdown → replaying → releasing → idle`
- TaskResult：`pending → confirmed → running → (completed | failed | cancelled | expired)`
- WorkflowStatus：`draft | saved`（无运行态；运行态只在 Runtime）

规则：单实例单任务锁（等待人工输入 30s 不释放）；中断草稿永久保留；回放**不自动续跑**；watchdog 只能释放它自己记录的注入。

## 6. 风险与未决（W2 期间必须回答）

| # | 风险 | 处理 |
| --- | --- | --- |
| 1 | `SendInput` 单次 ~309ms（POC-09 §5.1） | M0 spike：确认本机 `SendInput` 阻塞是否随注入内容/环境变化；若不可消除，回放吞吐上限 ≈3 键/秒 → 必须在 UI 明示并向用户暴露错误码，不静默变慢 |
| 2 | 3 项 NOT TESTED（鼠标 1000Hz、125%/175%） | W2 用实机抽样验证，失败只影响"高频/特殊缩放"边界，不阻塞主线 |
| 3 | `libuiohook` 许可证（LGPL vs GPL） | **发布前必须定论**；W2 不打包二进制，先记录在 `docs/legal/` TODO |
| 4 | HUD 在真实 DSH Host 内创建/IPC 未验证 | M6 首个任务就是 spike；失败按 ADR-0009 降级（托盘 + Dock 提示），不削弱紧急停止 |
| 5 | 执行单元选型（Worker vs Child） | M4 前用 POC-15 紧急停止 + POC-12 崩溃恢复结论定 |

## 7. 验收清单（W2 结束）

- [ ] `pnpm test`（core 单测 + storage 集成 + 平台集成）全绿；
- [ ] 录制 30 分钟工作流：内存平稳（有界缓冲生效）、事件可回放、`stored == captured`；
- [ ] 回放 POC-15 场景 ≥18/20 通过，失败项有错误码与证据；
- [ ] 紧急停止：录制中/回放中/倒计时中/等待人工输入中各一次，≤200ms 生效；
- [ ] 授权：未授权、过期、内容变更三种情况均拒绝；
- [ ] 崩溃恢复：强杀后草稿可读、可保存；不自动续跑；
- [ ] 三表面：Dock 六态、HUD 置顶不抢焦点、托盘菜单可用；
- [ ] 文档：本文件附录回填 spike 结论；`docs/adr/` 无新增冲突；`POC-PLAN` 状态同步。

## 8. 明确不做（W2）

编辑/参数化、条件/循环/智能定位、批量/队列/定时、倍速/重试/追帧/续跑、跨分辨率自适应、UIA 中文保真承诺、多平台、任务历史库、云同步、Agent CRUD。

## 附录 A：spike 记录（待填）

| spike | 结论 | 证据 |
| --- | --- | --- |
| SendInput 调用方式（koffi / 自研 addon / C# helper） | 待定 | — |
| 全局热键（RegisterHotKey / Electron globalShortcut / 轮询） | 待定 | — |
| 单包双条目加载（host + client） | 待定 | — |
