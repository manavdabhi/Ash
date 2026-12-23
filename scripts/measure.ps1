# What does Ash cost while it just sits there? Adds up ash.exe and its WebView2
# processes: CPU time, wake-ups (what keeps a laptop's CPU from sleeping) and memory.
#
#   powershell -ExecutionPolicy Bypass -File scripts\measure.ps1              the Ash that's running now
#   ... -File scripts\measure.ps1 -Exe path\to\ash.exe -Settings '{"general":{"tucked":true}}'
#
# -Exe starts Ash with those settings and closes it afterwards. It replaces
# %APPDATA%\Ash\settings.json, so that mode is meant for test machines.
param(
  [string]$Exe,
  [string]$Settings = '{}',
  [string]$Name = 'now',
  [int]$Warmup = 45,
  [int]$Seconds = 30,
  [string]$Shot,
  # Afterwards, call the island out: the mouse at its place, then F3. Pictures: <Shot>-hover, -again (asleep once more), -open.
  [switch]$Poke,
  # Ask the UI what it shows, too (needs WebView2's debugging port, see wake-check.mjs).
  [switch]$Ask
)
$ErrorActionPreference = 'Stop'

if ($Exe) {
  $dir = Join-Path $env:APPDATA 'Ash'
  New-Item -ItemType Directory -Force $dir | Out-Null
  [IO.File]::WriteAllText((Join-Path $dir 'settings.json'), $Settings)
  $started = Start-Process -FilePath $Exe -PassThru
  Start-Sleep -Seconds $Warmup
}

function Get-Family {
  $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name
  $ids = @($all | Where-Object Name -eq 'ash.exe' | ForEach-Object ProcessId)
  if (-not $ids) { throw 'Ash is not running' }
  do {
    $more = @($all | Where-Object { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId } | ForEach-Object ProcessId)
    $ids += $more
  } while ($more)
  $ids
}

function Get-Sample($ids) {
  $cpu = @{}
  foreach ($p in Get-Process -Id $ids -ErrorAction SilentlyContinue) { $cpu[$p.Id] = $p.TotalProcessorTime.TotalMilliseconds }
  $switches = @{}
  foreach ($t in Get-CimInstance Win32_PerfRawData_PerfProc_Thread -Property IDProcess, ContextSwitchesPersec) {
    if ($ids -contains $t.IDProcess) { $switches[[int]$t.IDProcess] += [double]$t.ContextSwitchesPersec }
  }
  @{ cpu = $cpu; switches = $switches; at = Get-Date }
}

$ids = Get-Family
$a = Get-Sample $ids
Start-Sleep -Seconds $Seconds
$b = Get-Sample $ids
$secs = ($b.at - $a.at).TotalSeconds

$rows = foreach ($p in Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $ids -contains $_.IDProcess }) {
  $id = [int]$p.IDProcess
  $line = (Get-CimInstance Win32_Process -Filter "ProcessId=$id").CommandLine
  $type = if ($line -match '--type=(\S+)') { $Matches[1] } elseif ($p.Name -like 'ash*') { 'ash.exe' } else { 'browser' }
  if ($line -match '--utility-sub-type=(\S+)') { $type = $Matches[1] }
  [pscustomobject]@{
    part = $type
    cpuPct = [math]::Round(($b.cpu[$id] - $a.cpu[$id]) / $secs / 10, 3)
    wakesPerSec = [math]::Round(($b.switches[$id] - $a.switches[$id]) / $secs, 1)
    privateMB = [math]::Round($p.WorkingSetPrivate / 1MB, 1)
    commitMB = [math]::Round($p.PrivateBytes / 1MB, 1)
    threads = $p.ThreadCount
  }
}

function Save-Screen($file) {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $r = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $img = New-Object System.Drawing.Bitmap $r.Width, $r.Height
  [System.Drawing.Graphics]::FromImage($img).CopyFromScreen(0, 0, 0, 0, $r.Size)
  $img.Save($file)
}

if ($Shot) { Save-Screen $Shot }
if ($Shot -and $Poke) {
  Add-Type -Namespace Ash -Name Input -MemberDefinition @'
[DllImport("user32.dll")] public static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
'@
  $check = Join-Path $PSScriptRoot 'wake-check.mjs'
  # Real input (absolute, 0-65535), in small steps like a hand would.
  foreach ($y in 20000, 12000, 6000, 2500, 800, 0) {
    [Ash.Input]::mouse_event(0x8001, 32768, $y, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 40
  }
  Start-Sleep -Milliseconds 1200
  Save-Screen ($Shot -replace '\.png$', '-hover.png')
  if ($Ask) { node $check hover }
  [Ash.Input]::mouse_event(0x8001, 32768, 50000, 0, [UIntPtr]::Zero)
  Start-Sleep -Seconds 9
  Save-Screen ($Shot -replace '\.png$', '-again.png')
  [Ash.Input]::keybd_event(0x72, 0, 0, [UIntPtr]::Zero)
  [Ash.Input]::keybd_event(0x72, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 1500
  Save-Screen ($Shot -replace '\.png$', '-open.png')
  if ($Ask) { node $check open }
}

$sum = { param($k) [math]::Round(($rows | Measure-Object $k -Sum).Sum, 2) }
$total = "{0}: CPU {1}% of one core, {2} wake-ups/s, {3} MB memory ({4} MB committed), {5} processes" -f `
  $Name, (& $sum cpuPct), (& $sum wakesPerSec), (& $sum privateMB), (& $sum commitMB), @($rows).Count
$rows | Sort-Object part | Format-Table -AutoSize | Out-String -Width 120 | Write-Host
Write-Host "RESULT $total"
if ($env:GITHUB_STEP_SUMMARY) { "- $total" | Out-File -Append -Encoding utf8 $env:GITHUB_STEP_SUMMARY }

if ($started) {
  Stop-Process -Id $started.Id -Force
  Start-Sleep -Seconds 3
}
