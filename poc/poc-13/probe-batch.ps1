param([string]$RunId)
# EXPERIMENT - POC-13 throwaway batch runner. Writes one JSONL record per command.
$ErrorActionPreference = "Stop"
$script:Out = Join-Path $PSScriptRoot ("evidence\" + $RunId + ".jsonl")
New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot "evidence") | Out-Null

function Rec([string]$Name, [string[]]$Argv) {
  $exe = Join-Path $PSScriptRoot $Argv[0]
  $rest = @()
  if ($Argv.Count -gt 1) { $rest = $Argv[1..($Argv.Count - 1)] }
  $t0 = [DateTime]::UtcNow
  $res = (& $exe @rest 2>&1 | Out-String).Trim()
  $code = $LASTEXITCODE
  $t1 = [DateTime]::UtcNow
  $obj = [ordered]@{
    runId = $RunId
    at = (Get-Date).ToString("o")
    name = $Name
    cmd = ($Argv -join " ")
    exit = $code
    ms = [math]::Round(($t1 - $t0).TotalMilliseconds, 1)
    out = $res
  }
  ($obj | ConvertTo-Json -Compress -Depth 6) | Add-Content -Path $script:Out -Encoding utf8
  "{0} exit={1} ms={2} len={3}" -f $Name, $code, $obj.ms, $res.Length
}

Rec "env" @("kbdprobe.exe", "env")
Rec "matrix.flags0" @("kbdprobe.exe", "matrix", "0", "-", "fg")
Rec "matrix.flags4" @("kbdprobe.exe", "matrix", "4", "-", "fg")
Rec "matrix.flags0.shift" @("kbdprobe.exe", "matrix", "0", "shift", "fg")
Rec "matrix.flags4.shift" @("kbdprobe.exe", "matrix", "4", "shift", "fg")
Rec "matrix.flags0.caps" @("kbdprobe.exe", "matrix", "0", "caps", "fg")
Rec "matrix.flags0.shift.caps" @("kbdprobe.exe", "matrix", "0", "shift,caps", "fg")
Rec "char.divide_plain_scan" @("kbdprobe.exe", "char", "111", "53", "0", "-", "fg")
Rec "char.divide_ext_scan" @("kbdprobe.exe", "char", "111", "57397", "0", "-", "fg")
Rec "char.packet" @("kbdprobe.exe", "char", "231", "0", "0", "-", "fg")
Rec "char.processkey" @("kbdprobe.exe", "char", "229", "0", "0", "-", "fg")
Rec "char.rcontrol_ext" @("kbdprobe.exe", "char", "163", "57373", "0", "-", "fg")
Rec "map.divide" @("kbdprobe.exe", "map", "111", "fg")
Rec "map.left" @("kbdprobe.exe", "map", "37", "fg")
Rec "map.rcontrol" @("kbdprobe.exe", "map", "163", "fg")
Rec "perf.a.flags0" @("kbdprobe.exe", "perf", "10000", "65", "30", "0", "-", "fg")
Rec "perf.a.flags4" @("kbdprobe.exe", "perf", "10000", "65", "30", "4", "-", "fg")
Rec "perf.semicolon.shift" @("kbdprobe.exe", "perf", "10000", "186", "39", "0", "shift", "fg")
Rec "perf.deadloop.20000" @("kbdprobe.exe", "perf", "20000", "65", "30", "0", "-", "fg")

"written=" + (Get-Content $script:Out).Count + " file=" + $script:Out
