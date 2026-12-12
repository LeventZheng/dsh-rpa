# POC-03 A 阶段实验摘要（20261212T130610-944d）

- 时间：2026-12-12T13:06:10.697Z
- 环境：Windows 11 Pro，Node v26.14.0

## 纯逻辑（E5/E7）
通过 20/20
- PASS replace-ok
- PASS replace-no-duplicate — abc
- PASS replace-shrinks
- PASS reject-text-mismatch — text-mismatch
- PASS reject-range-not-aligned — range-not-aligned
- PASS partial-replace — abc
- PASS manual-password
- PASS manual-privacy-pause
- PASS manual-unreliable-text
- PASS manual-password-rejects-text
- PASS manual-unreliable-rejects-text
- PASS manual-bad-reason-throws
- PASS plan-password
- PASS plan-privacy-pause
- PASS plan-text
- PASS plan-unreliable
- PASS plan-keys
- PASS plan-password-no-inject
- PASS target-inside
- PASS target-gap-rejected

## 应用矩阵（E2/E3）
| 应用 | 元素数 | TextPattern | ValuePattern | 密码元素 | 读到文本 | 读到值 | 哨兵泄漏 |
|---|---|---|---|---|---|---|---|
| notepad | 0 | - | - | - | n | n | no |
| chrome-app | 0 | - | - | - | n | n | no |
| vscode | 0 | - | - | - | n | n | no |
| testwin2-selfdrawn | 7 | 0 | 0 | 0 | n | n | no |
| testwin3-winforms | 10 | 1 | 1 | 1 | Y | Y | no |
| terminal-cmd | 0 | - | - | - | n | n | no |

## 密码检测（E6）
- winforms-usepschar：detected=true（expected=true）— UseSystemPasswordChar=true 的 TextBox
- selfdrawn-masked：detected=false（expected=false）— 自绘掩码字段：IsPassword=false 且无文本能力 → 说明 IsPassword 不能作为敏感输入的唯一判据

## 剪贴板（E9）
- mode: full-cycle-empty-clipboard
- write-empty-backup：{"error":"FileNotFoundException: δ���ҵ��ļ���C:\\Users\\leo\\AppData\\Local\\Temp\\dsh-rpa-poc03-20261212T130610\\clip-backup.txt����"}
- write-test-a：{"ok":false,"error":"ThreadStateException"}
- seq-after-write：{"changed":false,"seq":13242,"baseline":13242}
- nontext-guard：{"hasText":false,"formats":0,"refuse":true}
- external-write-b：{"ok":false,"error":"ThreadStateException"}
- stale-restore-check：{"ok":false,"error":"ThreadStateException"}
- cleanup-clear：{"seq":13245,"formats":[],"hasText":false,"textLen":-1,"openWindow":false}

## 审计（E10）
- 扫描文件 43，命中 7
- HIT D:\MyProjectAI\dsh-rpa\poc\poc-03\run.mjs (POC3-PW-)
- HIT D:\MyProjectAI\dsh-rpa\poc\poc-03\run.mjs (POC3-PAUSE…)
- HIT D:\MyProjectAI\dsh-rpa\poc\poc-03\testpage-pw.html (POC3-PW-)
- HIT D:\MyProjectAI\dsh-rpa\poc\poc-03\testpage.html (POC3-PW-)
- HIT C:\Users\leo\AppData\Local\Temp\dsh-rpa-poc03-20261212T130610\clip-b.txt (610-944d)
- HIT C:\Users\leo\AppData\Local\Temp\dsh-rpa-poc03-20261212T130610\clip-backup.txt (610-944d)
- HIT C:\Users\leo\AppData\Local\Temp\dsh-rpa-poc03-20261212T130610\sentinel.txt (610-944d)