# POC-03 A-phase summary (20261212T131105-8b35)

- at: 2026-12-12T13:11:05.765Z
- env: Windows 11 Pro, Node v26.14.0

## Logic (E5/E7)
passed 20/20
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

## App matrix (E2/E3)
| app | elements | TextPattern | ValuePattern | password | readableText | readableValue | sentinelLeak |
|---|---|---|---|---|---|---|---|
| notepad | 14 | 1 | 1 | 0 | Y | Y | no |
| chrome-app | 4 | 0 | 0 | 0 | Y | Y | no |
| vscode | 4 | 0 | 0 | 0 | n | Y | no |
| testwin2-selfdrawn | 7 | 0 | 0 | 0 | n | n | no |
| testwin3-winforms | 10 | 1 | 1 | 1 | Y | Y | no |
| terminal-cmd | 10 | 0 | 0 | 0 | Y | n | no |

## Password detection (E6)
- winforms-usepschar: detected=true (expected=true) — TextBox with UseSystemPasswordChar=true
- chrome-html-password: detected=false (expected=true) — autofocus type=password; no keys injected
- selfdrawn-masked: detected=false (expected=false) — self-drawn masked field: IsPassword=false and no text capability

## Clipboard (E9)
- mode: full-cycle-empty-clipboard
- write-empty-backup: {"ok":true,"seqBefore":13245,"seqAfter":13255,"len":0,"hash":"e3b0c442"}
- write-test-a: {"ok":true,"seqBefore":13255,"seqAfter":13265,"len":33,"hash":"ad097d8b"}
- seq-after-write: {"changed":false,"seq":13265,"baseline":13265}
- nontext-guard: {"hasText":true,"formats":3,"refuse":false}
- external-write-b: {"ok":true,"seqBefore":13265,"seqAfter":13275,"len":42,"hash":"3420814b"}
- stale-restore-check: {"ok":true,"seqBefore":13275,"seqAfter":13285,"len":33,"hash":"ad097d8b"}
- cleanup-clear: {"seq":13288,"formats":[],"hasText":false,"textLen":-1,"openWindow":false}

## Audit (E10)
- scanned 33 files, hits 0