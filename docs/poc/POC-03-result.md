# POC-03 结果：IME 文本与敏感信息（A 阶段）

- **Date**: 2026-12-12
- **Run ID**: `20261212T131715-9274`
- **证据**: `poc/poc-03/evidence/20261212T131715-9274/results.json`、`summary.md`
- **代码**: `poc/poc-03/{uia.cs,clip.cs,testwin2.cs,testwin3.cs,lib.mjs,run.mjs,testpage.html,testpage-pw.html}`
- **状态**: A 阶段（自动化）完成；B 阶段（人工物理输入 / 真实 IME）待用户配合；C 阶段（未批准）

## 1. 结论

| 实验 | 结论 | 状态 |
|---|---|---|
| E1 控件树暴露 | 顶层窗口可枚举；**Chrome/Electron 的 web 内容只在 `Chrome_RenderWidgetHostHWND` 子窗口里**，顶层只有浏览器 UI（20 元素） | PARTIAL |
| E2 应用能力矩阵 | 6 个窗口：文本可读 5/6，自绘控件无任何 Text/ValuePattern | PASS |
| E3 基础文本读取 | 记事本 / Chrome / VS Code / WinForms / 终端均读出既有文本（长度 + hash） | PASS |
| E4 密码边界 | `IsPassword=true` 命中 WinForms（`UseSystemPasswordChar`）与 Chrome（`type=password`）；自绘掩码字段报 `false` → **存在识别盲区**；Chrome 密码元素仍可能带 ValuePattern（`valMode=1`）且 `textLen=19`（内容未输出） | PARTIAL |
| E5 文本事件替换 | 20/20 断言通过：折叠后不重复出字；范围未对齐、字符与文本不一致时**拒绝**替换 | PASS |
| E6 越界读取（哨兵） | 哨兵窗口正文 hash 未出现在任何被探测窗口的元素属性里 | PASS |
| E7 Manual Input Event | password / privacy-pause / unreliable-text 三类模型成立；password、privacy-pause 携带任何 text/keys 载荷均被校验拒绝 | PASS |
| E8 Text Input Event 边界 | A 阶段未注入真实输入（无 IME），未验证"文本事件 ↔ 原始按键区间"的可确定性与去重 | NOT TESTED |
| E9 剪贴板守卫 | 备份/写入/恢复；**外部修改后按 seq 拒绝恢复**；非文本格式 `refuse=true`；清理回空；用户剪贴板含文本时只读跳过 | PASS |
| E10 敏感信息审计 | 35 个证据/临时文件、6 类指纹扫描，**0 命中**；密码与暂停测试串从未落盘 | PASS |

## 2. 应用能力矩阵（E2/E3）

| 应用 | 元素 | TextPattern | ValuePattern | 密码元素 | 读到文本 | 读到值 | 哨兵泄漏 |
|---|---|---|---|---|---|---|---|
| 记事本（预置文本） | 60 | 16 | 1 | 0 | Y (32) | Y (32) | no |
| Chrome 本地测试页 | 33（含 renderer 子树） | 14 | 5 | 1 | Y (182) | Y (55) | no |
| VS Code 空白文件 | 14 | 0（惰性） | 0（惰性） | 0 | Y (834) | Y (161) | no |
| 自绘编辑框（testwin2） | 8 | 0 | 0 | 0 | n | n | no |
| WinForms（testwin3） | 11 | 1 | 1 | 1 | Y (16) | Y (16) | no |
| cmd / conhost | 23 | 2 | 0 | 0 | Y (366) | n | no |

注：`probe` 的 TextPattern 计数是**保守值**（UIA 惰性激活、模式查询有超时），实际可读性以 `text`/`value` 命令为准——VS Code 即 T=0 但文本可读 834 字符。

## 3. 密码检测（E4/E6）

| 场景 | 期望 | 实测 | 说明 |
|---|---|---|---|
| WinForms `UseSystemPasswordChar=true` | true | **true** | `valMode=0`，无 ValuePattern |
| Chrome `type=password`（HTML） | true | **true** | 需探测 renderer 子窗口；`valMode=1`、`textLen=19` —— 未输出内容，是否为掩码占位待 B 阶段确认 |
| 自绘掩码字段（testwin2） | false | **false** | 无 Text/ValuePattern，`IsPassword=false` → 无法自动识别敏感输入 |

`IsPassword=false` 不等于不敏感（评审第 9 条）：自绘控件 / 某些 Electron 自绘输入框都会落进这个盲区。

## 4. 剪贴板守卫（E9）证据

```
write-empty-backup  ok seq 13321->13331 len 0
write-test-a        ok seq 13331->13341 len 33 hash d92accae
nontext-guard       formats=3 textFormats=2 textOnly=false refuse=true
external-write-b    ok seq 13341->13351 len 42 (另一进程写入)
stale-restore-check refused=true reason=clipboard-changed expectedSeq=13341 seq=13351
cleanup-clear       seq 13354 formats=[] hasText=false
```

结论：`GetClipboardSequenceNumber` 足以拦住"写入后又被外部改写"的竞态（评审第 15 条）；不能只看 `SendInput` 返回成功就认为粘贴完成（第 16 条）——A 阶段未验证异步读取，留 B 阶段。

## 5. 逻辑层（E5/E7/Lib）

`lib.mjs` 20 条断言全过，含：

- `applyTextReplacement`：范围未对齐（`range-not-aligned`）、按键字符与文本不一致（`text-mismatch`）时**拒绝折叠**，符合"无法确定时不得强行替换"（评审第 5 条）。
- `manualEvent`/`validateManualEvent`：`password`/`privacy-pause` 禁止携带 `text`/`keys`，必须 `redacted=true`；`unreliable-text` 也不得伪造文本。
- `decideCapturePlan`：密码、隐私暂停**直接 Manual Input Event**，绝不降级为原始按键录制（第 8 条）。
- `targetAllowed`：显示空洞坐标必须拒绝，不得钳位。

## 6. 已知限制（供 W3 实现与 B 阶段）

1. **Chromium 家族必须枚举儿窗口**：只取顶层窗口会读不到任何网页文本（本次 Chrome 顶层仅 20 个浏览器 UI 元素）。
2. **自绘控件无文本能力**：只能降级物理按键；`IsPassword` 也不可用 → 敏感输入识别盲区（ADR-0008 第 15 条）。
3. **密码元素仍可能有 ValuePattern 与长度**：实现禁止读取密码 Value；长度语义（掩码占位 vs 真实长度）B 阶段确认。
4. **UIA 惰性激活**：探测计数不可当能力结论；实现应"先试 Pattern，失败再降级"，而不是依赖静态枚举计数。
5. **E8 未验证**：文本事件与按键区间的确定性映射、IME 组合中的提交边界，必须在 B 阶段用真实输入法验证；A 阶段仅保证"不确定即拒绝"。

## 7. B 阶段人工操作清单（待用户配合）

在记事本与 Chrome 测试页（不进入真实聊天记录）分别执行：

1. 输入法拼音未上屏时按 Esc 取消 → 期望：不产生文本事件，不落任何文本。
2. 拼音候选切换（左右方向键 / 数字选词）后上屏 1 个词 → 期望：1 个文本事件，按键区间可对应、无重复。
3. 空白输入框输入中文 → 期望：文本事件长度正确。
4. 已有文本中间插入中文 → 期望：只追加增量，不重复原有文本。
5. 选中一段文本后输入替换 → 期望：选区替换语义正确（删除 + 插入），不残留旧选区。
6. 退格修改拼音后再提交 → 期望：不产生中间态文本事件。
7. 连续快速提交 3 段中文 → 期望：3 个文本事件、顺序稳定、无合并错位。
8. 中英文混合输入（`abc中文123`）→ 期望：字符序列逐字一致，数字/英文不重复。
9. 剪贴板保护：先复制一段真实内容到剪贴板，再跑一次录制 → 期望：录制拒绝破坏剪贴板（只读保护），结束后原内容仍在。

**安全前提**：全程使用专用测试窗口；不读取真实聊天记录、不操作真实账号；B 阶段由用户手动输入，脚本只做采集与校验。
