# POC-02 执行证据（自动生成）

- run at: 2026-12-11T23:19:19.892Z
- isolation root: `C:\Users\leo\AppData\Local\Temp\dsh-rpa-poc02-2026-12-11T23-19-10-971Z-TivPTg`
- node v24.21.0; win32 10.0.26200; LongPaths=0

| ID | 项 | 状态 | 说明 |
|---|---|---|---|
| T0 | environment evidence | INFO | node v24.21.0, win 10.0.26200, longPaths=0 |
| T1 | path resolution | PASS | 6 checks; unicode dir C:\Users\leo\AppData\Local\Temp\dsh-rpa-poc02-2026-12-11T23-19-10-971Z-TivPTg\录制 测试-中文 |
| T1b | Chinese Windows username | NOT TESTED | 本机 USERNAME=leo 为 ASCII，无法在本机验证中文用户名；已用非 ASCII 目录名（T1）作为替代证据，不能视为中文用户名场景通过。 |
| T2 | read-only handling | PASS | write error code=EPERM; residue=[]; resolved stays at configured dir (source=config, same=true) |
| T2b | read-only restore | PASS | write works again=true |
| T2c | degrade-to-other-dir display | PARTIAL | 解析器返回 {dir, source} 且写入失败时原样抛出错误（含尝试目录），未静默切换；「显示实际目录/用户选择降级目录」属 Dashboard UI 层，本纯 Node POC 不覆盖。 |
| T3 | ENOSPC injection | PASS | error=ENOSPC; kept 2/10 JSONL lines, allParse=true, tempLeftOver=0, postSaveCode=ENOSPC |
| T3b | real disk full | BLOCKED | 真实 ENOSPC 未制造：需独立卷/VHD 或管理员创建小卷（本轮授权禁止改真实环境），按验收要求单独记录，模拟通过不等同真实通过。 |
| T3c | interrupted draft recovery | PASS | recovered=true, status=interrupted, errorCode=ENOSPC |
| T4 | schema compatibility | PASS | codes: new=schema-too-new, old=schema-unsupported, cur=ok, corrupt=corrupt |
| T6 | illegal & reserved names | PASS | 10 names, display names preserved, maxPath=169 |
| T5 | cross-process concurrency | PASS | 20 rounds x 6 processes: counts/parse/unique ids/payloads/no-overwrite/temp-clean all OK; distinct ids=120 |

PASS=8 FAIL=0 BLOCKED=1