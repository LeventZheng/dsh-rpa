# POC-09 Electron long-run redo (ASCII only: PowerShell 5.1 reads .ps1 as ANSI).
# Why redo: the first chain launched electron.exe (GUI subsystem) with "&", which does NOT block,
# so the four Electron runs overlapped the Node runs. This script uses Start-Process -Wait.
# Waits for the already-running Electron load-30min run to finish first.
$ErrorActionPreference = 'Continue'
Set-Location -Path $PSScriptRoot
$electron = Join-Path $PSScriptRoot '..\poc-16\node_modules\electron\dist\electron.exe'
$log = Join-Path $PSScriptRoot 'longruns-electron.log'
function Log($m) { $line = ('{0} {1}' -f (Get-Date -Format 'HH:mm:ss'), $m); Add-Content -Path $log -Value $line; Write-Output $line }

Log 'WAIT for running electron to exit'
$deadline = (Get-Date).AddMinutes(45)
while ((Get-Date) -lt $deadline) {
  $p = Get-Process electron -ErrorAction SilentlyContinue
  if (-not $p) { break }
  Start-Sleep -Seconds 10
}
Log 'electron idle'

$env:ELECTRON_RUN_AS_NODE = '1'
$runs = @('noop:600', 'noop:1800', 'synthetic:100:600')
foreach ($s in $runs) {
  Log ('START electron {0}' -f $s)
  $out = Join-Path $PSScriptRoot ('electron-run-' + ($s -replace ':', '-') + '.out')
  $p = Start-Process -FilePath $electron -ArgumentList 'run.mjs', '--scenario', $s -NoNewWindow -Wait -PassThru -RedirectStandardOutput $out -RedirectStandardError ($out + '.err')
  $tail = if (Test-Path $out) { Get-Content $out | Select-Object -Last 1 } else { '' }
  Log ('DONE  electron {0} exit={1} -> {2}' -f $s, $p.ExitCode, $tail)
  Start-Sleep -Seconds 3
}
Log 'ELECTRON CHAIN COMPLETE'
