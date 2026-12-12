# POC-02 结果：存储路径、权限、原子写入与 schema 兼容

- 执行时间：2026-12-12（Asia/Shanghai）
- 执行环境：Windows 11 Pro build 26200、AMD64、NTFS、**LongPathsEnabled=0**；DSH 主运行时 node **v24.21.0**；隔离根 `%TEMP%\dsh-rpa-poc02-*`（每轮新建，不写真实 Documents/profile）
- 实验代码：`poc/poc-02/run.mjs`（零依赖，PROTOTYPE，一条命令可跑）
- 原始证据：`poc/poc-02/evidence/summary.json`、`poc/poc-02/evidence/report.md`、`poc/poc-02/evidence/env.json`

## 结论摘要

| 验收项 | 状态 | 说明 |
|---|---|---|
| #1 路径解析（KnownFolder、空格+中文目录、`workflowsDir` 覆盖、不硬编码） | **PASS** | 6 项断言全过；默认目录由 `[Environment]::GetFolderPath('MyDocuments')` 派生 |
| #1b 中文 Windows 用户名 | **NOT TESTED** | 本机 `USERNAME=leo` 为 ASCII，无法验证；用非 ASCII 目录名作为替代证据，**不等于**中文用户名场景通过 |
| #2 只读/不可写目录 | **PASS** | 写入抛 `EPERM` 且向上传递、无残留、无静默切换；ACL 恢复后写入正常 |
| #2c 降级到可配置目录并显示实际目录 | **PARTIAL** | 解析器返回 `{dir, source}`、失败原样抛出；「显示实际目录/用户选择」属 Dashboard UI 层，未在纯 Node POC 覆盖 |
| #3 ENOSPC（故障注入） | **PASS** | 写失败即停、已写 JSONL 逐行可解析（2/10 行）、无临时文件残留、错误为 `ENOSPC` |
| #3b 真实磁盘满 | **BLOCKED** | 未制造真实 ENOSPC（需独立卷/VHD 或管理员小卷，本轮授权禁止改真实环境）；模拟通过**不等同**真实通过 |
| #3c 中断草稿恢复 | **PASS** | 空间恢复后以 `status=interrupted` + `meta.errorCode=ENOSPC` 落盘并可读回 |
| #4 schema 兼容与不静默覆盖 | **PASS** | 高版本→`schema-too-new` 且文件哈希不变；低版本→`schema-unsupported`；当前版本可读；损坏 JSON→`corrupt` |
| #5 跨进程并发写 | **PASS** | 20 轮 × 6 进程：文件数 6、全部可解析、120 个 id 唯一、payload 完整、同名得 `同名冲突-2.json` 无覆盖、无 `.tmp-` 残留 |
| #6 非法/保留名称 | **PASS** | 10 种名称（CON/PRN/AUX/NUL/COM1/LPT1、`<>:"/\|?*`、结尾空格/点、300 字符）全部落盘成功，显示名原样保留，落盘名合法 |

计数：**PASS 8、FAIL 0、BLOCKED 1、NOT TESTED 1、PARTIAL 1**（T2c 与 #2c 同一条；T3c 属 #3 的恢复分支）。

## 复审补充（2026-12-12）

- **真实磁盘满与 ENOSPC 注入始终分列**：#3 = 故障注入 PASS；#3b = 真实磁盘满 BLOCKED（未制造真实 ENOSPC，模拟通过不等同真实通过）。本报告不合并两者。
- **中文目录与中文 Windows 用户名始终分列**：#1 的 `录制 测试-中文` 只证明目录名非 ASCII 可用；#1b 中文用户名 NOT TESTED（本机 `USERNAME=leo` 为 ASCII），两者不互相替代。
- **不可写目录策略**：解析器**不静默切换**、`EPERM` 原样抛出、无残留；「提示用户配置可写目录 + 无可靠存储时禁止开始录制」属 Host 策略，已写入 ADR-0005 第 11 条，W1 需在录制入口断言（探测失败即拒绝、错误可操作）。
- **schema 规则**：本 POC 只验证判定码（`ok` / `schema-too-new` / `schema-unsupported` / `corrupt`）与原文件不被修改；四条兼容规则已写入 ADR-0005 第 12 条，MVP 不实现任何历史版本迁移器。

## 关键实现事实（供 W1 参考）

1. **原子写**：内容先写同目录唯一临时文件 → `O_EXCL` 抢占最终名（并发下得到 `-2/-3`，不覆盖）→ `rename` 替换。Windows 上 `rename` 可替换已存在文件；抢占后、rename 前崩溃会留下 0 字节文件，读取端标记 `incomplete-empty`（可恢复为中断草稿），不会出现半截 JSON。
2. **名称策略**：落盘名由显示名 sanitize 得到（非法字符→`_`、去尾部空格/点、保留名加 `wf-` 前缀、截断 80 字符）；显示名原样存 JSON。300 字符名经截断后实测路径 169 字符，未触发 260 限制；若目录前缀更深仍需截断策略（见风险）。
3. **只读目录的 ACL 细节（本机实测坑）**：`icacls /deny Everyone:(W)` 会连**目录枚举**一起拒绝（`scandir EPERM`），不能模拟"可列出但不可写"；改用 `(WD,AD)` 只拒增文件/子目录即可，列表正常、写入 `EPERM`。
4. **KnownFolder 获取**：以 PowerShell 一次性查询 `MyDocuments` 可行（冷启动约数百 ms）；注意 DSH 运行时内不要硬编码 `%USERPROFILE%\Documents`，重定向场景以 KnownFolder 为准。

## 剩余风险

- **R1 中文用户名**：NAS/网络路径、非 ASCII `%USERPROFILE%` 下的路径解析与 PowerShell 传参（编码）未验证；W1 需在中文用户名机器或临时创建中文用户名账户上补测（需用户授权）。
- **R2 真实磁盘满**：注入测试只覆盖了 `writeFile` 层错误；真实磁盘满时 NTFS 元数据写失败、rename 失败、目录项损坏等路径未覆盖；Plan B：W1 用 VHD（需管理员）或换一台有空闲卷的机器补测。
- **R3 并发同名语义**：`-2` 后缀由抢占顺序决定，非确定排序；若产品要求"同名必须用户确认"，属产品决策（ADR-0005 已写"加 -2 不静默覆盖"，本 POC 与该决策一致）。
- **R4 路径长度**：`LongPathsEnabled=0` 下更深目录 + 长名仍可能超 260；当前截断 80 字符 + 前缀可覆盖常见情况，W1 需在测试中固定 `maxPathLength` 断言。

## Plan B

- 中文用户名：在测试机新建中文用户名本地账户（需用户批准）或用 CI Windows runner；仍失败则产品侧文档要求"用户名非 ASCII 时提示用户自选 `workflowsDir`"。
- 真实磁盘满：创建 64MB VHD 挂载为临时卷（需管理员），或借用可写满的 U 盘/移动硬盘分区。
- 降级 UI：由 Dashboard POC（POC-13）覆盖实际提示与目录切换体验。

## 证据

- `poc/poc-02/evidence/summary.json`：逐项 status/detail/断言明细
- `poc/poc-02/evidence/report.md`：运行输出的表格版
- `poc/poc-02/evidence/env.json`：OS/node/LongPaths/Documents/用户名快照
- 隔离根路径保留在运行输出中（`%TEMP%`，未提交；如需复现直接重跑 `run.mjs`）
