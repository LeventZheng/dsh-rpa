# DeepSeek Harness 插件机制调研报告

> 第一手来源：本机实际安装的 **DSH 0.2.2-rc.5**（Electron 44.7.0 / 内嵌 Node 24.21.0 / Chrome 152）。
> 调研时间：2026-12-11。调研对象为**运行中的安装版**，不是 GitHub 上的 README。
> 置信度约定：`✅ 已确认` = 有本机源码行号或官方文档原文；`🟡 推测` = 由多条证据推得但未直接读到那段代码/未实测；`🔬 需 POC` = 文档与 API 存在，但行为需实际跑一遍才能定论。禁止编造 API 名——报告中出现的每个 API 名都能在下面给出的文件里搜到。

为压缩行宽，全文用两个路径前缀：

- `$CLI` = `D:\Software\resources\app.asar\dsh\node_modules\@deepseek-ai`（CLI 安装目录，含全部官方包与 `.ts` 源码）
- `$DOC` = `$CLI\dsh-agent-preset\skills\dsh-doc\references`（官方插件开发文档 11 篇）
- `$PROFILE` = `C:\Users\leo\.dsh\profiles\desktop`（本机 `desktop` profile，非 asar，可直接读）

---

## 1 概览与版本

| 事实 | 证据 | 置信度 |
| --- | --- | --- |
| CLI 版本 `0.2.2-rc.5`，`"type": "module"` | `$CLI\dsh\package.json:4,13` | ✅ |
| 运行时 Node `>=24.9.0` | `$CLI\dsh\package.json:183-184` | ✅ |
| 实际运行 node 24.21.0 / electron 44.7.0 / chrome 152.0.7977.130 / v8 15.2.124.28-electron.0 | `& "D:\Software\DeepSeek Harness.exe" -p "process.versions"`（`ELECTRON_RUN_AS_NODE=1`） | ✅ |
| 全套官方包精确 pin 同版本 `0.2.2-rc.5`，peer 依赖 `@deepseek-ai/cordis ~4.1.0` | `$CLI\dsh\package.json` dependencies / `$CLI\dsh-tools\package.json` peerDependencies | ✅ |
| **ESM-only**：所有包 `"type": "module"` + `exports` map，无 CJS 入口 | 任取 `$CLI\dsh-tools\package.json:13,15-29` | ✅ |
| 插件框架是 **Cordis 4.x**（`Service` / `Context` / `Fiber` / `ctx.effect` / `ctx.plugin` / `ctx.inject`） | `$CLI\cordis\src\{context,fiber,service,registry,events}.ts` | ✅ |
| 组合配置是 **Cordis Loader YAML**（`cordis.yml` + 有序 patch 层） | `$PROFILE\cordis.yml` 注释 + `$DOC\composition-reference.md` | ✅ |

一个 dsh 安装用 **profile** 区分应用形态：`web` / `headless` / `acp` / `sdk` / `sdk-minimal` 从同一个 launcher 启动不同组合；profile 位于 `$DSH_HOME/profiles/<name>`（`$CLI\dsh-app-boot\README.zh.md:52` ✅）。

## 2 目录与清单

### 2.1 一个插件包长什么样

bundle 的判定标准只有一条：`package.json` 里有 `dsh.bundle`。最小 Host-only bundle（`$DOC\host-plugin.md` 原文示例 ✅）：

```json
{
  "name": "@local/my-plugin", "version": "1.0.0", "private": true, "type": "module",
  "exports": { ".": "./index.js" },
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" } }
}
```

`cordis.patch.yml`：

```yaml
- insert:
    - id: my-plugin
      name: '@local/my-plugin'
      config: {}
```

### 2.2 `package.json` 的 `dsh` 字段

- `dsh.bundle.patch`：**字符串或有序字符串数组**，指向 patch 文件（`$CLI\dsh-app-boot\src\profile.ts:55-57`，报错文案 `dsh.bundle.patch must be a file path or a list of file paths` ✅）。
- `dsh.bundle.platforms`：可选非空平台列表，允许 `win32`/`darwin`/`linux`/`wsl` 等 Node 平台名；不匹配的 Host **整层跳过**，保留已保存的选择并通过 `skippedBundles` 报告原因（`$CLI\dsh-app-boot\src\bundle-platform.ts:31`；`$DOC\` 之外的 `$CLI\dsh-app-boot\README.zh.md:60` ✅）。
- `dsh.bundle.listedByDefault`：boolean，控制 plugin manager 列表默认展示（`$CLI\dsh-plugin-manager\src\index.ts:567` ✅）。
- `icon`：包根可选顶层 `icon` 字段，优先于 `./icon` 子路径导出；子路径插件不读 `package.json`，只认 `./<sub>/icon` 导出（`$DOC\host-plugin.md` ✅）。
- `dsh.client`：浏览器半侧声明（见 §6）。
- 现实样板：`$CLI\dsh-cua-bundle\package.json:39-46` = `{"bundle":{"patch":"./cordis.patch.yml","platforms":["darwin"]}}` + `icon: "./icon.svg"` ✅。

### 2.3 locale / icon / detail 约定（Plugin Manager 与 Settings 的展示层）

全部来自 `$DOC\host-plugin.md` ✅（不需要激活插件即可读，只读 manifest + 导出的 locale JSON + 导出的图片资源）：

- `locale/en.json` 的 `meta.title` / `meta.description`；`locale/zh.json` 同名键。英文标题用 sentence case（`Git worktrees`，不写 `Git Worktrees`）。
- `meta.description` 必须同时含：做什么、怎么用、关键限制。
- `meta.detail`：指向包内 `.md`（相对包根、`/` 分隔、以 `.md`/`.markdown` 结尾）；中文用 `zh.json` 里的 `docs/DETAIL.zh.md`。格式错/文件缺/超 `pluginManager.detailMaxBytes`（默认 1 MiB）→ 详情区显示失败 + **Retry**，**不回退 README**。
- detail 文档正文**恰好一行图片** `![Feature result](preview.svg)`，同目录；SVG 自包含、无 font/远程资源/script/animation/stylesheet/`text`/`foreignObject`；单图受 `pluginManager.detailImageMaxBytes`（默认 5 MiB）限制（`$DOC\plugin-details.md` ✅）。
- icon：SVG/PNG/JPEG/WebP，≤256 KiB，必须在包内；绝对路径、URL、逃出包的符号链接被拒；缺字段回退 `package.json` 的 name/description。
- `files` 必须包含 patch、locale、detail 目录、icon 与所有运行时文件。**本地目录安装是 link，`files` 不过滤**。

`$PROFILE` 侧的现实分布（✅）：`node_modules/` + `package.json` + `cordis.patch.yml` + `cordis.yml` + `pnpm-lock.yaml` + `pnpm-workspace.yaml` + `.plugin-manager/`。

### 2.4 入口与导出形式

Host plugin 只能二选一，**不可混用**（`$DOC\host-plugin.md` ✅）：

1. 函数式：`export function apply(ctx, config)` + 可选 `export const inject = ['tools']` + 可选 `export const Config`；
2. service class 作为 default export。

本机最完整的真实样板是第三方桌面自动化插件 `@momasiku/dsh-pilot` 0.7.7：末尾 `export { Config, apply, inject, name, pruneAbsent, windowInfoOf }`（`$PROFILE\node_modules\@momasiku\dsh-pilot\lib\index.js:2023` ✅），`const inject = ['tools']`（同文件 `:56`）、`const name = 'pilot'`（`:29`）✅。

## 3 安装、加载与生命周期

### 3.1 安装：一律走 bundle + patch 层

- 官方唯一推荐路径：在工作区写 bundle 目录 → `plugin_manager` 的 `install_bundle`，`target` 填绝对目录；影响该 profile **所有 session** 且跨重启（`$DOC\plugin-development.md` ✅）。
- 禁止：手写 profile 的 `package.json`/`cordis.patch.yml`、在 `$DSH_HOME` 下建包、在 profile 目录跑 pnpm。
- 降级路径（无 `plugin_manager` 时）：把目录告诉用户，走 **Plugins > Add plugin**。

### 3.2 组合顺序与 patch 叠加

`$PROFILE\cordis.yml` 的原文注释就是加载模型（✅）：

```
# dsh profile root — an empty entry list. The tree is composed as patches:
# each bundle in package.json's dsh.profile.bundles, then cordis.patch.yml, then any
# --patch overlays.
```

即：**空 entry list → 按 `dsh.profile.bundles` 顺序逐层叠每个 bundle 的 patch → 再叠 profile 自己的 `cordis.patch.yml` → 再叠 `--patch` overlay**。`$PROFILE\package.json` 的 `dsh.profile.bundles` 本机有 19 项，顺序为 `@deepseek-ai/dsh-base` → `@deepseek-ai/dsh-web-app` → 17 个第三方 bundle（含 `@momasiku/dsh-pilot`）✅。

patch 方言（`$DOC\composition-reference.md` ✅，逐条原文含义）：

| 写法 | 语义 |
| --- | --- |
| `- insert: [rows]` | 追加 rows；若 `id` 指向已存在的 `group: true` row，则追加进该 group 的 `config` 列表 |
| 带 `id`、无 `insert` | 定向覆盖既有 row：给出的字段替换该 row 字段；**`config` 整体替换、绝不深合并**，必须重述所有仍需的字段 |
| 带 `id` 且带 `name` | `name` 是**断言**既有插件名，不是改名 |
| 无 `id` 的非 insert patch / 匹配不到 row | 警告并跳过 |
| `disabled` | boolean / null / `!!js` 表达式；disabled row 可省略必需 `config`（`group: true` 除外） |
| `!!js` 标量 | Loader 表达式，在该 row 声明的 injections 激活后、对插件 context 求值（`ctx.<service>`），如 `disabled: !!js process.platform !== 'darwin'` |
| `group: true` + `name: cordis:group` | `config` 变成嵌套 entry list，于是可按 id insert |
| `isolate` | service 名 → `true` 或 realm label；**scope 控制贡献与事件可见性，`isolate` 控制 service 实例** |

`plugin_manager list_plugins` 报每 row 的 `enabled` 与 `fiberPhase`；`set_plugin`/`set_bundle` 在更高优先层已覆盖时答 `overridden`（✅ 同文档）。

本机 `$PROFILE\cordis.patch.yml` 正是"id 定向覆盖"的示范：只覆盖 5 个 row（`agent-default-model` / `ui-settings-account` / `ui-chat` / `ui-settings` / `llm-pi-ai`）✅。

### 3.3 为什么 row 必须写在包内 patch 里

`@momasiku/dsh-pilot` 的 `cordis.patch.yml` 自带一段注释，是这套机制最直接的现场记录（✅）：

> `dsh plugin add dsh-pilot` applies this file as a layer and inserts the single plugin row below into the composed profile configuration. Shipping the row here, instead of hand-writing it into the profile's own `cordis.patch.yml`, is what makes the plugin a first-class member of the bundle layer: the plugin manager then knows which entry id belongs to this package, and the row survives the profile patch layer being rewritten (**a hand-written insert row does not — it was flattened into stray top-level keys once, which silently unloaded the plugin**).

### 3.4 生命周期原语

- `apply(ctx, config)` 在**激活时**执行一次；声明 `Config` 的插件此时校验 row 的 `config`（`$DOC\host-plugin.md` ✅）。`Config` 用 schemastery：pilot 的 `Config = z.object({...})`，字段带 `.default()`（`$PROFILE\node_modules\@momasiku\dsh-pilot\lib\index.js:30-51` ✅）。
- **所有资源都必须在 `apply` 内用 `ctx.effect` 或 `ctx.on` 注册并返回 cleanup**（`$DOC\host-plugin.md`、`$DOC\practices.md` ✅）。`ctx.effect(execute, label)` 支持同步 disposer / async / generator 事务式 setup，返回的 disposer 幂等（`$CLI\cordis\src\fiber.ts:77,115`；`$CLI\cordis\lib\index.js:463` ✅）。
- `ctx.on(event, listener)` 本身也是 effect：返回 disposer，fiber 卸载即移除（`$CLI\cordis\src\events.ts:143` ✅）。
- 官方文档只推荐 `ctx.effect` / `ctx.on` 两条清理途径；`ctx.on('dispose', ...)` 这种写法**未在本机源码中找到实例**——清理请用 `ctx.effect(() => () => {...})`（pilot 就是这样停 worker 的：`$PROFILE\node_modules\@momasiku\dsh-pilot\lib\index.js:2015-2020`，且外面套了 try/catch 兼容"没有 effect 表面的宿主" ✅）。
- `inject`：静态 `export const inject = ['tools']`，或用 `ctx.inject([...], (ctx) => {...})` 动态等待（`$CLI\cordis\lib\index.js:1672`、`:1546` ✅）。可选 service 必须走 `inject`/`ctx.inject`，让插件在没有它们的 profile 里保持 **inactive 而不是抛错**（`$DOC\practices.md` ✅）。
- 服务注册：`class X extends Service { constructor(ctx) { super(ctx, 'name') } }`，内部调用 `ctx.reflect.provide(name, self, check)`，fiber 卸载自动注销（`$CLI\cordis\src\service.ts:42-59` ✅）；`Context` 注释明确 `ctx.get` / `ctx.provide` 由 reflection 层提供（`$CLI\cordis\src\context.ts:29-32` ✅）。
- reload / disable：`@deepseek-ai/dsh-hmr` = "Reload plugin source and profile configuration while an application is running. Module replacements, Include refreshes and profile configuration changes share one queue. **Package installation runs outside that queue.** Existing Cordis HMR configuration and events remain available under `ctx.hmr`"（`$CLI\dsh-hmr\README.md:1-13` ✅）。激活结果是 `failed` / `overridden` / `restart-required` 三态；**新装 bundle 可经 HMR 激活，替换已安装包必须重启**以加载新的 JS module generation（`$DOC\host-plugin.md` ✅）。
- **不能从 slot id 未变推断浏览器代码已更新**（`$DOC\host-plugin.md` ✅）——UI 改动验收要刷新页面后重看。

## 4 工具注册

### 4.1 精确签名（权威来源：`$CLI\dsh-tools`，含 `.ts` 源码）

```ts
// $CLI\dsh-tools\src\index.ts:128
register(definition: ToolDefinition, options: ToolRegistrationOptions = {}): () => void
```

`ToolsService` 的 service 名是 `tools`（`constructor(ctx) { super(ctx, 'tools') }`），所以插件里写 `ctx.tools.register(...)`；`static inject = ['systemPrompt']`，`static Config = z.object({ mode: z.never(), maxParallelSubCalls: z.never() })`（两项已移除，传即报错）✅。

`register` 的校验与失败文案（`$CLI\dsh-tools\src\index.ts` ✅）：

- `output` 必须是对象且含 `render` 函数 → 否则 `tool "<name>" must declare output { schema, render, presentationMeta? }`；
- `output.presentationMeta` 存在必须是函数；`output.schema` 走 `assertSupportedJsonSchema`；
- `timeoutMs` 必须是正有限数 → 否则 `tool "<name>" timeoutMs must be a positive finite number`；
- `name === 'run_code'` 直接拒绝：`tool name "run_code" is reserved for the PTC mode presentation transport and cannot be registered or shadowed`；
- 重名：全局 `tool "<name>" is already registered (...)`；scoped `tool "<name>" is already registered in this scope`；
- 返回的是**精确 disposer**（内部 `this.layers.effect(this.ctx, ...)`）。

### 4.2 `ToolDefinition`（`$CLI\dsh-tools\src\contracts.ts:27-103` ✅）

| 字段 | 类型 / 语义 |
| --- | --- |
| `name` / `description` / `parameters` | 继承自 `ToolSchema`；`parameters` 是 DSH 自有 DSL（见 4.3） |
| `output` | **必填** `{ schema: JsonSchemaNode; render(args, value): ContentBlock[]; presentationMeta?(args, value): JsonValue }` |
| `execute` | `(args: unknown, exec: ToolRunContext) => Promise<unknown>`；返回值只是 **canonical lossless-JSON value**，模型看到的内容由 `output.render` 产生 |
| `timeoutMs?` | 协作式超时预算，**永不发给模型**（`schemas()` 白名单只有 name/description/parameters/deferLoading）；由 `@deepseek-ai/dsh-tool-call-timeout-policy` 的 `tools/execute` wrapper 实际执行，胜出时返回 `TOOL_TIMEOUT` |
| `isConcurrencySafe?` | `(args) => boolean`；只有返回 `true` 的调用才并行，其余与全部非并发调用互斥 |
| `presentCall?` / `presentResult?` | UI 卡片视图（`ToolCallView` / `ToolResultView`），可选 |
| `projectContent?` / `finalizeContent?` | 可选的内容后处理器 |

错误类型：`ToolNotFoundError`（`UNKNOWN_TOOL`）、`ToolContextUnavailableError`（`TOOL_CONTEXT_UNAVAILABLE`）、`ToolOutputError`（`INVALID_TOOL_OUTPUT` + `violations[]`）✅。

### 4.3 `parameters` 是自有 DSL，不是裸 JSON Schema（`$CLI\dsh-tools\src\schema.ts` ✅）

每个参数是 `{ type: 'string'|'number'|'integer'|'boolean'|'null'|'array'|'object'|'json'|'oneOf', description?, enum?, const?, default?, examples?, items?, properties?, additionalProperties, required?: true }`；**`required: true` 是属性上的注解，没有顶层 `required` 数组**。执行前用 `validateJsonSchemaValue` 校验，违规抛 `ToolArgsError`。

推荐入口是 `defineTool`（`$CLI\dsh-tools\src\schema.ts:555`）：

```ts
defineTool({
  name, description, parameters,          // DSL
  output: { schema, render(args, value) { return [{ type: 'text', text }] } },
  timeoutMs, isConcurrencySafe,
  async execute(args, exec) { /* exec: ToolRunContext */ },
  presentCall(args) { return { card: 'generic', title: '…', kind: 'read' } },
})
```

`render` 返回 `ContentBlock[]`——**可以返回图片块** `{ type: 'image', attachment }`，这是"截图回给模型"的官方通道（pilot 的 `captureContent()` 就返回 `[{type:'text',...},{type:'image', attachment}]`，`$PROFILE\node_modules\@momasiku\dsh-pilot\lib\index.js:1512-1515` ✅）。

### 4.4 执行上下文 `ToolRunContext`

`ToolRunContext extends ToolExecution`，额外有 `deferContext(context: UserMessage)` 与 `concludeTurn()`（`$CLI\dsh-tools\src\contracts.ts:245-262` ✅）。`ToolExecutionInput` 关键字段：`callId`、`rootCallId?`、`name`、`schema?`（PTC 内层调用才有）、`arguments`（已解析 lossless JSON）、`agent?: Agent`、`toolSet?`、`parent?`（PTC 子派发 token，PTC executor 下无 parent 的 model-direct call 以 `UNKNOWN_TOOL` 拒绝）、`signal: AbortSignal` ✅。

### 4.5 工具可见性：哪些 agent 能看见

- 注册在**根/插件 ctx**上 → 该 scope 下所有 agent 可见（pilot 就是这么注册 `screen_view` 等三个工具的，本机所有 agent 都看得见）✅。
- 注册在 `agent.ctx` 上 → 只对该 agent 可见；重名报错文案本身就在引导这么做（`register through that agent's \`agent.ctx\` instead`）✅。
- `ctx.tools.restrict({ allow?, deny? })`：**只能在 scoped context 调用**，在根 ctx 调用会抛 `a context-global restriction would mask every agent`；不能点名 `run_code` ✅。
- `ctx.tools.register(def, { when })`：条件注册，`false` 时同时移出声明与派发 ✅。
- `deferLoading: true`：延迟加载（工具搜索场景）✅。
- 更高层的"某 agent 有哪套工具"由 **agent preset** 决定：preset 就是 `@deepseek-ai/dsh-agent-preset` 的声明（`plugins` entry list），shipped Web presets 为 `standard`/`ptc`/`minimal`/`cordis`（`$DOC\compositions.md` ✅）。

### 4.6 结果如何回到模型

`ToolExecutor.describe(tools) → ToolModelInput = Pick<ToolProviderResult, 'schemas' | 'knownNames'>`（`$CLI\dsh-tools\src\executor.ts:64-86` ✅）：模型拿到的是 **name + description + parameters 的投影**（`projectToolSchema` 只取这四项 + `deferLoading`，`$CLI\dsh-tools\src\schema.ts:641` ✅）。执行结果经 `output.render` 变成 `ContentBlock[]`，再由 executor 拼进 tool result 消息。事件面（`$CLI\dsh-tools\src\events.ts` ✅，均为 agent-scoped dispatch）：

| 事件 | 形态 | 用途 |
| --- | --- | --- |
| `tools/pre-execute` | waterfall → `PreToolDecision`（`allow`/`deny`/`cancel`/`ask`） | 策略审批 |
| `tools/execute` | waterfall（around-dispatch） | 超时/重试/指标；wrapper 只能改 `exec.signal` |
| `tools/post-execute` | waterfall → `PostToolDecision`（`accept`/`block`） | 只做结果变换 |
| `tools/result` | emit（frozen 最终结果） | 观察最终结果 |
| `tools/change` | emit，未过滤 | 注册/删除/restriction 变化 |

## 5 插件间通信（含"能否绕过 LLM 调用工具"）

### 5.1 三条官方通道

1. **Service**：`class X extends Service → super(ctx, 'name')` 注册；消费方用静态 `inject` 或 `ctx.inject([...], cb)` 等待；读取用 `ctx.get('name')` 或直接 `ctx.name`。没有隔离时是同一实例，`isolate()` 可以把某 service 换成独立 realm（`$CLI\cordis\src\{service,context}.ts` ✅）。
2. **事件总线**：`ctx.on(event, listener)`（自动随 fiber 卸载）；跨包事件通过 `declare module '@deepseek-ai/cordis' { interface Events {...} }` 增加类型（`$CLI\dsh-tools\src\events.ts` 就是范例 ✅）。
3. **`ctx.get('service')`**：拿不到（插件未装/未激活）时返回 undefined → 必须当可选依赖处理（`$DOC\practices.md` ✅）。

### 5.2 核心问题：A 插件的工具能否被 B 插件的代码直接调用（不经 LLM）？

**结论：能，但必须走 `ctx.tools.execute()`；不要直接调 `definition.execute()`。** ✅（API 存在）/ 🟡（跨插件实际效果未实测）

证据链：

- `ToolsService` 有公开的 `execute`：**`async execute(input: ToolBatchInput): Promise<ToolBatchResult>` = `this.selectExecutor(input.agent).execute(input)`**（`$CLI\dsh-tools\src\index.ts:375` ✅）。
- `ToolBatchInput`（`$CLI\dsh-tools\src\executor.ts:19-48`）的 `agent` 是**可选的**，文档原文：`agent` 供应 scoped tools 与执行上下文，"including outside a turn"；"Undefined for standalone calls outside an Agent, **such as a service invocation**" ✅ —— 这句就是官方承认"插件/服务代码直接发起工具调用"这条路。
- 同一结构里 `log?: { turn, step }` 只用于把 root call/result 写进 session events，缺 `log` 时**只是不写 root 事件**，当提供了 `agent` 时 scope 与执行上下文照旧 ✅。
- `calls` 是 `ToolCallBlock[]`（`{ id, name, arguments }` 形态），因此 B 可以构造一次"假模型调用"来跑 A 的工具，且会完整经过 `tools/pre-execute` / `guard` / `execute` / `post-execute` 全流水线（因为 `execute` 就是 executor 入口）✅。
- **反向不可行/不推荐**：`ToolDefinition.execute(args, exec)` 需要 `exec: ToolRunContext`，其中 `token: ToolExecutionToken` 由 `pipeline.ts` 内部的 `createExecutionToken()` 生成且**未导出**（`$CLI\dsh-tools\src\pipeline.ts:715-716`，`createExecutionToken` 非 export ✅）。硬造 symbol 能骗过类型但绕过整条流水线（无 guard、无审批、无 session 记录），属于未定义行为 → 🔬 需 POC，不建议。
- 另一种"不可行"：想用 `ctx.tools.get(name)?.execute()` 拿到 loader 后的工具再自己跑——同样卡在 token/执行上下文上，官方也没给这条入口。

### 5.3 官方规定的正确分工（`$DOC\user-actions.md` ✅）

"One operation, two callers"：

1. 操作实现**一次**为 **Host service method**，返回结果或显式状态，失败带原因；
2. UI action 通过 Client 可调用的 Host entry point（如 `ctx.remote.commands.execute()` 跑的 session command）调用同一方法并展示失败；
3. 用参数/语义匹配的 agent tool 暴露同一操作（相关操作可共享一个带 `action` 参数的工具），工具调同一方法并把结果作为 tool result。

**不要在 UI 路径与 tool 路径维护两套逻辑**；授予/确认权限的动作（批准工具调用、回答 agent 问题、放宽策略）保持 user-only。

→ 对 dsh-rpa 的直接含义：**录制/回放/工作流管理的内核必须是 Service（`ctx.provide('rpa', …)`），tool 与 UI 都只是它的两个薄壳**。这样"另一个插件（或工作流引擎）直接调用 RPA"不需要经过 LLM，也不需要经过 tools 服务。

### 5.4 其它相关事实

- 只读运行时 API 探测工具在 `@deepseek-ai/dsh-tool-cordis`（"Read-only runtime API inspection for Harness plugin development"，即 `cordis_inspect_list` / `cordis_inspect_query`）✅（`$CLI\dsh-tool-cordis`，`$DOC\plugin-development.md` 推荐用它探 API）。
- MCP 工具会注册到 `ctx.tools`：`@deepseek-ai/dsh-mcp-client` = "connects to MCP servers and registers their tools on ctx.tools"（`$DOC\packages.md` ✅）——即 MCP 与原生插件共用同一工具注册表。
- 插件的持久化数据**不要**发明新 session event type：读取方只接受带 `ignorable: true` 的未知事件，而 live `Session.append()` 设不了该标记，Session 会拒绝重开；`appendPluginRecord()` 仅保留给 DSH 实验包（`$DOC\practices.md` ✅）。要持久化用 storage service（`@deepseek-ai/dsh-storage` 家族）。

## 6 UI 扩展

### 6.1 Client 插件 manifest（`$CLI\dsh-client-modules` ✅）

浏览器半侧契约原文（`$CLI\dsh-client-modules\README.zh.md:12,34` ✅）："插件包在其 `package.json` 中以 `platform: 'web'` 声明 `dsh.client`，导出 `./client` bundle，并在 `dsh.client.external` 下列出任何基座之外的模块请求。"

字段校验（`$CLI\dsh-client-modules\lib\index.js:88-98` ✅）：`platform` 必须是 string；`inject` / `external` 是字符串数组；`immediately` 是 boolean（`dsh.client.immediately must be a boolean`）。`inject` 只排激活顺序、不产生模块依赖。`external` 只加"基座之外"的精确请求，纯类型 import 被擦除。

加载路径：宿主半侧扫描已启用的 Loader entries，组合启动图，Web 载体经 **`/plugins`** 提供每个 bundle；Electron 类外壳则通过 **`fetchBundle()`** 分派完全相同的响应（同上 README ✅）。浏览器侧按需惰性加载，bundle 执行只注册一个 **lazy factory，其 id 等于包名**；React/ReactDOM/Cordis/ui-slots/ui-primitives 共享 Web 外壳的静态模块表（`$CLI\dsh-client-ui-renderer\README.md:58` ✅）。

### 6.2 Slot API 的真实名字（不是 `registerSlot`）

service 名 **`slots`**，由 `@deepseek-ai/dsh-client-ui-renderer` 注册：`super(ctx, 'slots')`（`$CLI\dsh-client-ui-renderer\src\client\registry.ts:159-162` ✅）。可用方法：

| API | 语义（同文件 ✅） |
| --- | --- |
| `ctx.slots.register(options, component)` | 普通 slot 注册，委托 `SlotCore.register`；经由调用方 `ctx.effect` 随 fiber 卸载级联；返回 **idempotent** disposer。必须是原型方法（Cordis proxy 在调用时把 `this.ctx` 绑到调用方 context，箭头函数会写死到 service 自己的 root ctx 从而静默破坏逐插件卸载） |
| `ctx.slots.inject(key, callback)` | 按 slot **声明生命周期**装 effect；声明已存在则同步跑，否则在 owner 的 `register()` 提交后跑；collapse 时 dispose，再次声明再跑一次。callback 可以是 generator，yield 一系列 `register` effect，事务式安装、逆序拆卸 |
| `ctx.slots.registerFactory(options, component)` | 注册可复用 Component Factory |
| `ctx.slots.install(renderer)` / `installLocale(face)` | boot-once，二次调用抛错 |
| `ctx.slots.provideRoot(...)` / `installScope(...)` / `entries(...)` / `entriesOfSlot(...)` / `subscribe(...)` | 领域数据贡献、scope、读取与订阅 |

真实调用样板（`$CLI\dsh-client-ui-chat\src\client\apply.ts:343-350` ✅）：

```ts
ctx.slots.inject('conversation.composer.dock', function* () {
  yield ctx.slots.register({ name: 'conversation.composer.dock', id: 'activity', order: 0, locale: NS, inject: statPillInject }, ActivityPill)
  yield ctx.slots.register({ name: 'conversation.composer.dock', id: 'usage', order: 1, locale: NS, inject: statPillInject }, UsagePill)
})
```

另一个带 `children` 的样板：`shell.overlay` + `children: { 'shell.quota-notice': { kind: 'chain', scope: 'root' } }`（同文件 :325-339 ✅）。slot 自身由 owner 声明，形如 `{ name: 'conversation.user.text.node', kind: 'keyed', scope: 'session', inline: true }` / `{ name: 'conversation.header', kind: 'single', scope: 'session-maybe' }`（`$CLI\dsh-client-ui-conversation\src\client\apply.ts:172,340` ✅）。

### 6.3 dsh-rpa 想放的三种 UI 元素落点

| 需求 | 可行落点 | 置信度 |
| --- | --- | --- |
| 录制按钮 | `conversation.composer.dock`（输入框下方统计/工具条，list 型 slot，按 `id` + `order` 占位，可被同 id 覆盖——官方文档点名它是"已分配空间"的首选） | ✅ API 存在；🔬 本机 web/desktop 实际渲染需 POC |
| 工作流列表 | `shell.overlay` 或 sidebar 系 slot（本机有 `@deepseek-ai/dsh-client-ui-sidebar-right` 等包）；也可做成独立 Settings 页（`dsh-client-ui-settings-plugins` 一类的既有点） | 🟡 |
| 实时录制状态 | 同上的 slot entry + Host projection 下发的 `wire.view` 切片 | 🔬 |

### 6.4 Web GUI 与 Desktop 的差异

两者**跑同一套 Client 插件体系**（`dsh.client.platform: 'web'` + `/plugins` 或 `fetchBundle()` 两种载体，`$CLI\dsh-client-modules\README.zh.md` ✅）。差别只在载体：Web 由 `@deepseek-ai/dsh-host-webserver`/`dsh-host-frontend-static` 通过 HTTP 提供 bundle，Desktop 由 Electron 外壳持有载体并 `fetchBundle()` 🟡（两条 README 描述可推，未逐行读 desktop 侧代码）。

硬性 UI 约束（`$DOC\practices.md` ✅，违反会出事）：

- **不要**从 Host 提供 HTML 页面塞 iframe（拿不到 theme token、明暗切换、`ctx.locale`）；
- **不要** `require('@deepseek-ai/dsh-client-ui-primitives')` 或把任何 Harness Client 包当模块加载（`dsh.client.inject` 只排激活顺序，不受此限）；
- 用 `--dsw-alias-*` theme token 上色，字面色只用于插画；自己写控件时抄 markup/CSS/行为但把类名改到自己前缀下，保留 `role="switch"`+`aria-checked`、Modal focus/Esc 等可访问行为；
- 组件抛异常会把该 slot entry 变空白（console 显示 `slot entry crashed in '<slot>'`）；
- 不要在组件外写 DOM、不要 `document.body` 追加、不要替换 app root；
- Client 需要 session 派生值时，在 Host projection 上声明 `wire.view` 算好再下发。

## 7 对 dsh-rpa 的直接影响（约束清单）

按"这条不知道就会做错"排序：

1. **交付形态**：dsh-rpa 必须是一个 bundle（`package.json` 带 `dsh.bundle.patch`），用 `plugin_manager install_bundle` 装到目标 profile。不要手写 profile 的 `cordis.patch.yml`，不要往 `$DSH_HOME` 里放包。✅
2. **架构分层**：内核 Service（录制引擎 / 回放引擎 / 工作流存储）→ 三个薄壳：agent tool、UI action、可能的 MCP/外部调用。这是 `user-actions.md` 的硬规定，也顺带解决"插件间绕过 LLM 直接调用"。✅
3. **工具侧**：
   - 工具名禁用 `run_code`；全局注册即所有 agent 可见（本机 pilot 的三个工具就是全局的）。✅
   - `output.schema` + `output.render` 必填；截图回模型用 `ContentBlock` 的 `{ type: 'image', attachment }`。✅
   - `execute` 返回的必须是 lossless-JSON，模型看到的是 `render` 的输出——**不要在 `execute` 里自己拼自然语言**。✅
4. **超时**：`timeoutMs` 只有 profile 装了 `@deepseek-ai/dsh-tool-call-timeout-policy` 才生效；pilot 的选择是自己管（`config.timeoutMs` + 子进程硬 kill）。dsh-rpa 回放可能长达数分钟，按 pilot 模式自管超时更稳。✅（机制）/🟡（本机 profile 是否装了该 policy 未逐一核对）
5. **录制需要全局键鼠钩子**：必须在 Host 侧（Node 宿主）用原生模块或子进程实现，**不能**放在 Client（浏览器）插件里；Client 只负责按钮与状态。🟡（架构推论，Windows 全局钩子实现另需 POC）
6. **不要发明 session event type**；回放轨迹/工作流定义放 storage service 或插件自己的文件区（pilot 落在 workspace 的 `.dsh-pilot/` 目录，`$PROFILE\node_modules\@momasiku\dsh-pilot\lib\index.js` 的 `CAPTURE_DIRNAME`）。✅
7. **配置**：暴露成 `Config`（schemastery），让用户在 `cordis.patch.yml` 改（用户 patch 层跨升级保留）；运行时改配置走 `ctx.get('configEditor').edit(entry, ...)`，**永不**自己读写 profile 的 patch 文件。✅
8. **依赖**：ESM-only；`engines.node >= 24.9.0`（CLI 侧硬要求）；peer 用宽 range（pilot 的写法可照抄：`>=0.2.2-0 <0.3.0-0`），`dependencies` 里只放 schemastery 这类小依赖，**不要**把 `@deepseek-ai/dsh-tools` 写进 dependencies。✅
9. **UI**：Client 插件 + `ctx.slots.inject`/`register`；按钮放 `conversation.composer.dock`，列表可另开 slot；`dsh.client` 声明 `platform: 'web'`，跨包模块请求写 `dsh.client.external`。改 UI 后验收要**刷新页面**（HMR 不保证 shell 更新）。✅
10. **桌面自动化现状**：DSH 内置的 computer-use 只有 macOS 路径（`dsh-cua-bundle` 的 `platforms: ["darwin"]` + `disabled: !!js process.platform !== 'darwin'`）；Windows 上现在能用的是第三方 bundle `@momasiku/dsh-pilot`。**dsh-rpa 与 pilot 是平级关系（都注册全局工具），可以直接复用/共存**，但两者都会抢桌面焦点，需要互斥或接管提示。✅（结构）/🔬（共存实测）
11. **不需要重造的工具**：pilot 已提供 `screen_view` / `desktop_control` / `desktop_sequence`（含 DPI-aware 坐标契约、控件树、截图复用）。dsh-rpa 的价值在**录制-回放-工作流**这一层，重造输入注入没有意义。✅
12. **plugin manager 交互**：装/启用/禁用/卸载都走 `plugin_manager`（`install_bundle` / `set_plugin` / `remove_bundle`）；激活判据是返回的 `application` 与 `warnings`，**不是日志**。✅

## 8 参考

### 8.1 一手文件（本机，可直接复查）

| 用途 | 路径 |
| --- | --- |
| 官方文档 11 篇 | `$DOC\{plugin-development,host-plugin,tool-design,practices,ui-plugin,packages,composition-reference,user-actions,configuration,plugin-details,compositions}.md` |
| CLI manifest / engines | `$CLI\dsh\package.json:4,13,183-184` |
| 工具服务实现 | `$CLI\dsh-tools\src\index.ts:128`（register）、`:162`（restrict）、`:375`（execute） |
| 工具契约 | `$CLI\dsh-tools\src\contracts.ts:27-103`（ToolDefinition）、`:106-137`（Activation/Resolved）、`:245-262`（ToolRunContext） |
| defineTool / schema DSL | `$CLI\dsh-tools\src\schema.ts:484-546,555,641` |
| 执行器契约 | `$CLI\dsh-tools\src\executor.ts:19-48,64-86` |
| 工具事件 | `$CLI\dsh-tools\src\events.ts` |
| 执行 token（未导出） | `$CLI\dsh-tools\src\pipeline.ts:715-716` |
| Cordis Service/Context | `$CLI\cordis\src\service.ts:42-59`、`src\context.ts:29-32,99-145` |
| profile 组合器 | `$CLI\dsh-app-boot\src\profile.ts:55-57`、`src\bundle-platform.ts:31`、`README.zh.md:52,60` |
| HMR | `$CLI\dsh-hmr\README.md:1-13` |
| Client manifest 解析 | `$CLI\dsh-client-modules\lib\index.js:88-98`、`README.zh.md:12,34` |
| slots service | `$CLI\dsh-client-ui-renderer\src\client\registry.ts:159-271`、`src\client\index.ts:90-91` |
| slot 注册实例 | `$CLI\dsh-client-ui-chat\src\client\apply.ts:325-350`、`$CLI\dsh-client-ui-conversation\src\client\apply.ts:169-190,340` |
| 内置 CUA bundle（darwin-only） | `$CLI\dsh-cua-bundle\package.json:39-46`、`cordis.patch.yml:1-10` |
| 第三方桌面插件（最佳现实样板） | `$PROFILE\node_modules\@momasiku\dsh-pilot\{package.json,cordis.patch.yml,lib\index.js:1523-2010}` |
| 本机 profile | `$PROFILE\{cordis.yml,cordis.patch.yml,package.json}` |

### 8.2 外部链接

- 官方仓库：https://github.com/deepseek-ai/deepseek-harness
- 本次**未**用它做事实依据——所有结论以本机安装版为准；仓库仅可用于版本对照。（🟡 未校验仓库 `main` 与 0.2.2-rc.5 的文档差异）
- **安装版没有 `docs/`**：`$CLI\dsh` 包内不存在 `docs/` 目录，asar 根下也没有 `docs/`（实测 `fs.existsSync` 均为 false）——即 `docs/user/index.md` 与 `docs/upgrade-guide/**` **未随安装版分发**，只能去仓库读，因此本报告不引用它们。（✅ 已确认缺失）

### 8.3 仍未验证的点

1. `ctx.tools.execute()` 在**无 agent** 的 service 调用下，对"注册在 `agent.ctx` 上的工具"是否可达（应不可达——但那正是 dsh-rpa 想要的边界）。🔬
2. `conversation.composer.dock` 在本机 Web GUI 与 Desktop 两个外壳下的实际渲染与尺寸约束。🔬
3. 本机 profile 是否装载了 `@deepseek-ai/dsh-tool-call-timeout-policy`（决定 `timeoutMs` 是否真的生效）。🔬
4. Windows 全局键鼠录制（WH_KEYBOARD_LL / Raw Input）在 DSH 宿主进程内的可行性、以及与 pilot 的桌面接管（takeover 环 + Esc）如何互斥。🔬
5. `dsh.client` 的 `platform` 除 `'web'` 外的合法取值（本机只见到 `'web'`）。🟡
