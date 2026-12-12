# POC-13：键盘标准化（KeyboardNormalizer）与字符转换正确性

- **归属**: ADR-0012（采集栈分层）
- **目的**: 证明「不 fork 上游、用 Normalizer 补字符」在真实 Windows 输入法下不会吞字、不会造假键、不污染布局状态。
- **共享**: 场景 6/9 与 POC-03（IME/敏感）共享；场景 10 与 POC-09（采集性能）共享。

## 验证项与验收标准

| # | 场景 | 通过标准 |
| --- | --- | --- |
| 1 | 基础字符 | `a`、`A`（Shift）、Caps Lock 开/关再输入：字符与物理键一致 |
| 2 | 左右修饰键 | 左右 Shift/Ctrl/Alt 分别与字符组合：事件里的修饰位可区分左右（或明确记录不可区分并被协议允许） |
| 3 | AltGr | 欧洲布局（如德语）`AltGr+Q` → `@` 正确；AltGr 不被误判为 Ctrl+Alt 两键 |
| 4 | 布局切换 | Win+Space 切到另一布局后输入：字符按**新布局**转换；切换瞬间不产生错字符 |
| 5 | Dead Key / 组合字符 | `´` 后接 `e` → `é`；死键不静默丢；不产生两个错误字符 |
| 6 | 中文输入 | 拼音输入并上屏「你好」：物理按键事件完整保留；文本以 IME 文本事件出现；**不出现「字符为空」的吞字事件**（若上游仍给空字符，Normalizer 必须补或明确标记） |
| 7 | ToUnicodeEx 副作用 | 在 Normalizer 内调用 `ToUnicodeEx` 前后，用独立探针验证键盘布局/死键状态未被污染；连续 200 次转换后仍正确 |
| 8 | 转换失败 | 构造无法转换的按键（如某些特殊键）：原始 `scanCode/vk/flags` **保留**；`char` 缺失而非空串或猜错；日志有明确记录 |
| 9 | 目标窗口布局 | 与 POC-03 共享：前台窗口线程布局与 `GetKeyboardLayout(0)` 不一致的场景下，`GetForegroundWindow→GetWindowThreadProcessId→GetKeyboardLayout(threadId)` 给正确布局；记录两种调用差异 |
| 10 | 性能 | 每个键事件 Normalizer 耗时 p99 < 1ms（与 POC-09 同一压测环境） |
| 11 | 敏感保护 | 密码框中输入的字符**不**进入 Normalizer 的持久化路径（与 POC-03 共享场景，验证 `SensitiveFilter` 在字符层之前拦截） |

## 失败标准

- 中文上屏后事件流里出现空字符或错字符（用户看到「吞字」）。
- `ToUnicodeEx` 调用后后续按键布局错乱（死键状态被污染）。
- 转换失败时丢弃按键或伪造字符。
- 密码框内容以任何形式进入临时 JSONL。

## 产出物

`docs/poc/POC-13-result.md`：11 项结论 + 「Normalizer 是否足以替代 fork」的结论 + 各布局实测表；回写 ADR-0012。

> 详细实验方案：`docs/poc/POC-13-plan.md`（W2，2026-12-12，待批准）。
