# POC-09 long-run chain (experimental, ASCII only on purpose: PowerShell 5.1 reads .ps1 as ANSI).
# Order: idle Node10, idle Electron10, idle Node30, idle Electron30,
#        load Node10, load Electron10, load Node30, load Electron30.
# idle  = Hook started, zero injected input (external user input, if any, is counted in evidence).
# load  = synthetic feed 100 ev/s through the capture pipeline (no OS injection, no user impact).
$ErrorActionPreference = 'Continue'
Set-Location -Path $PSScriptRoot
$electron = Join-Path $PSScriptRoot '..\poc-16\node_modules\electron\dist\electron.exe'
$log = Join-Path $PSScriptRoot 'longruns.log'
function Log($m) { $line = ('{0} {1}' -f (Get-Date -Format 'HH:mm:ss'), $m); Add-Content -Path $log -Value $line; Write-Output $line }

$runs = @(
  @{ rt = 'node';     scen = 'noop:600' },
  @{ rt = 'electron'; scen = 'noop:600' },
  @{ rt = 'node';     scen = 'noop:1800' },
  @{ rt = 'electron'; scen = 'noop:1800' },
  @{ rt = 'node';     scen = 'synthetic:100:600' },
  @{ rt = 'electron'; scen = 'synthetic:100:600' },
  @{ rt = 'node';     scen = 'synthetic:100:1800' },
  @{ rt = 'electron'; scen = 'synthetic:100:1800' }
)

foreach ($r in $runs) {
  Log ('START {0} {1}' -f $r.rt, $r.scen)
  $out = $null
  if ($r.rt -eq 'node') {
    Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
    $out = & node run.mjs --scenario $r.scen 2>&1
  } else {
    $env:ELECTRON_RUN_AS_NODE = '1'
    $out = & $electron run.mjs --scenario $r.scen 2>&1
  }
  $tail = ($out | Select-Object -Last 1)
  Log ('DONE  {0} {1} -> {2}' -f $r.rt, $r.scen, $tail)
  Start-Sleep -Seconds 3
}
Log 'CHAIN COMPLETE'
