# Tries Ash the way a person would, on a test machine: installs it with one
# double-click over a running copy, answers a desktop app's "Allow?" on the
# island, and checks that the bars hear the music. Replaces Ash's settings, so
# don't run it on your own PC.
param([string]$Setup, [string]$Electron, [string]$Shots)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Shots | Out-Null
$env:ASH_LOG = 'debug'
$home2 = Join-Path $env:APPDATA 'Ash'
$log = Join-Path $home2 'logs/ash.log'
$script:bad = 0
function Check($what, $ok) { if ($ok) { "ok    $what" } else { $script:bad++; "::error::FAILED $what" } }

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace Win -Name Mouse -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, System.UIntPtr e);
'@
[void][Win.Mouse]::SetProcessDPIAware()
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$mid = [int]($screen.Width / 2)
function Shot($name) {
  $img = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
  [System.Drawing.Graphics]::FromImage($img).CopyFromScreen(0, 0, 0, 0, $screen.Size)
  $img.Save((Join-Path $Shots "$name.png"))
}
# Real movement, in steps like a hand's: Ash sleeps until the mouse moves.
$script:at = @(900, 700)
function Glide($x, $y) {
  $a, $b = $script:at
  for ($i = 1; $i -le 12; $i++) {
    $px = $a + ($x - $a) * $i / 12; $py = $b + ($y - $b) * $i / 12
    [Win.Mouse]::mouse_event(0x8001, [int](65536 * $px / $screen.Width) + 1, [int](65536 * $py / $screen.Height) + 1, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 25
  }
  $script:at = @($x, $y)
}
function Click($x, $y) {
  Glide $x $y; Start-Sleep -Milliseconds 300
  [Win.Mouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60
  [Win.Mouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 200
  Glide 900 700
}
function Until($secs, [scriptblock]$ready) {
  $end = (Get-Date).AddSeconds($secs)
  while ((Get-Date) -lt $end) { if (& $ready) { return $true }; Start-Sleep -Milliseconds 300 }
  return $false
}
function LogSince($from) { if (Test-Path $log) { @(Get-Content $log | Select-Object -Skip $from) } else { @() } }
function LogCount { if (Test-Path $log) { @(Get-Content $log).Count } else { 0 } }

'── one tap: install and start'
New-Item -ItemType Directory -Force $home2 | Out-Null
[IO.File]::WriteAllText((Join-Path $home2 'settings.json'), '{"personality":{"greet":false},"apps":{"claude":true},"general":{"autostart":false}}')
$t = Get-Date
$p = Start-Process $Setup -PassThru
Check 'setup finishes by itself' ($p.WaitForExit(120000) -and $p.ExitCode -eq 0)
"      took $([int]((Get-Date) - $t).TotalSeconds) s"
Check 'Ash is running' (Until 20 { Get-Process ash -ErrorAction SilentlyContinue })
$first = (Get-Process ash).Id
Start-Sleep -Seconds 6
$p = Start-Process $Setup -PassThru
Check 'over a running Ash too' ($p.WaitForExit(120000) -and $p.ExitCode -eq 0)
Check 'a new Ash took over' (Until 20 { $n = Get-Process ash -ErrorAction SilentlyContinue; $n -and $n.Id -ne $first })
Check 'settings stayed' ((Get-Content (Join-Path $home2 'settings.json') -Raw) -match '"claude":\s*(true|\{)')
# Started by the installer, Ash doesn't get this script's ASH_LOG. Start it again with it.
$exe = (Get-Process ash).Path
Stop-Process -Name ash -Force; Start-Sleep -Seconds 2
Start-Process $exe
Start-Sleep -Seconds 12

'── a desktop app asks'
$env:FAKE_OUT = Join-Path $env:TEMP 'fake-out.txt'
$env:FAKE_IN = Join-Path $env:TEMP 'fake-in.txt'
$env:FAKE_SONG = ''
Set-Content $env:FAKE_OUT ''; Set-Content $env:FAKE_IN ''
# A song with a kick twice a second.
$song = Join-Path $env:TEMP 'beat.wav'
$rate = 44100; $n = $rate * 20
$ms = New-Object IO.MemoryStream; $w = New-Object IO.BinaryWriter $ms
$w.Write([Text.Encoding]::ASCII.GetBytes('RIFF')); $w.Write([int](36 + 2 * $n)); $w.Write([Text.Encoding]::ASCII.GetBytes('WAVEfmt '))
$w.Write([int]16); $w.Write([int16]1); $w.Write([int16]1); $w.Write([int]$rate); $w.Write([int]($rate * 2)); $w.Write([int16]2); $w.Write([int16]16)
$w.Write([Text.Encoding]::ASCII.GetBytes('data')); $w.Write([int](2 * $n))
$beat = New-Object int16[] ($rate / 2)
for ($i = 0; $i -lt $beat.Length; $i++) {
  $s = $i / $rate
  $beat[$i] = [int16](30000 * (0.7 * [math]::Sin(2 * [math]::PI * 60 * $s) * [math]::Exp(-14 * $s) + 0.05 * [math]::Sin(2 * [math]::PI * 440 * $s)))
}
$bytes = New-Object byte[] ($beat.Length * 2); [Buffer]::BlockCopy($beat, 0, $bytes, 0, $bytes.Length)
for ($i = 0; $i -lt 40; $i++) { $w.Write($bytes) }
[IO.File]::WriteAllBytes($song, $ms.ToArray())
$env:FAKE_SONG = $song -replace '\\', '/'

$app = Start-Process $Electron -ArgumentList "`"$PSScriptRoot\fake-app`"" -PassThru
Start-Sleep -Seconds 6
$from = LogCount
Set-Content $env:FAKE_IN 'run'
Check 'Ash notices the question' (Until 12 { (LogSince $from) -match 'apps: Claude asks' })
Start-Sleep -Seconds 1; Shot 'asks'
# "Allow once", at the right of the island.
Click ($mid + 170) 124
Check 'the app got "Allow once"' (Until 8 { (Get-Content $env:FAKE_OUT -Raw) -match 'Allow once' })
Check 'Ash saw it was taken' (Until 6 { (LogSince $from) -match 'answered: yes' })
Start-Sleep -Seconds 1; Shot 'answered'

# What Windows itself says about the app's buttons right now.
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
function Probe {
  $h = (Get-Process Claude | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1).MainWindowHandle
  $root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
  $is = New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::ControlTypeProperty), ([System.Windows.Automation.ControlType]::Button)
  $names = @($root.FindAll('Descendants', $is) | ForEach-Object { $_.Current.Name })
  "      Windows lists $($names.Count) buttons, the last: $(($names | Select-Object -Last 6) -join ' | ')"
}

'── the same, fully behind another window'
$cover = Start-Process pwsh -PassThru -ArgumentList '-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; `$f = New-Object System.Windows.Forms.Form; `$f.Text = 'Cover'; `$f.StartPosition = 'Manual'; `$f.Location = '0,0'; `$f.WindowState = 'Maximized'; `$f.TopMost = `$true; `$f.Add_Shown({ `$f.Activate(); `$f.TopMost = `$false }); [System.Windows.Forms.Application]::Run(`$f)"
Start-Sleep -Seconds 6
Set-Content $env:FAKE_OUT ''
$from = LogCount
Set-Content $env:FAKE_IN 'commit'
Check 'also when the app is covered' (Until 12 { (LogSince $from) -match 'apps: Claude asks' })
Probe
Start-Sleep -Seconds 1; Shot 'covered'
Click ($mid + 170) 124
Check 'the covered app got "Commit"' (Until 8 { (Get-Content $env:FAKE_OUT -Raw) -match 'Commit' })
Stop-Process -Id $cover.Id -Force
Set-Content $env:FAKE_IN ''; Start-Sleep -Seconds 3
Set-Content $env:FAKE_OUT ''

'── and minimised'
$from = LogCount
Set-Content $env:FAKE_IN 'minimize commit'
Check 'also when the app is minimised' (Until 12 { (LogSince $from) -match 'apps: Claude asks' })
Probe
Start-Sleep -Seconds 1; Shot 'minimised'
Click ($mid + 170) 124
Check 'the minimised app got "Commit"' (Until 8 { (Get-Content $env:FAKE_OUT -Raw) -match 'Commit' })

$from = LogCount
Start-Sleep -Seconds 12
$seen = @((LogSince $from) -match 'apps: .* asks').Count
Check 'no questions made up from an ordinary chat' ($seen -eq 0)
$a = (Get-Process ash).TotalProcessorTime.TotalMilliseconds; Start-Sleep -Seconds 10
"      watching costs ash.exe $([math]::Round(((Get-Process ash).TotalProcessorTime.TotalMilliseconds - $a) / 100, 2)) % of one core"

'── the music'
Start-Sleep -Seconds 6
Shot 'music'
$sound = LogSince 0 | Where-Object { $_ -match 'sound:|media: \w+ing|media: Win' } | Select-Object -Last 12
$sound
$beats = @($sound | ForEach-Object { if ($_ -match 'sound: (\d+) beats in (\d+) ms') { [int]$Matches[1] / [int]$Matches[2] * 60000 } })
"      beats a minute heard: $(($beats | ForEach-Object { [int]$_ }) -join ', ') (the song has 120)"
if (Get-CimInstance Win32_SoundDevice) { Check 'the beat is heard' (@($beats | Where-Object { $_ -gt 100 -and $_ -lt 140 }).Count -gt 0) } else { '      (no sound device here)' }

# Players come and go: every time the bars must notice.
$heard = 0
for ($i = 0; $i -lt 5; $i++) {
  Stop-Process -Name Claude -Force; Start-Sleep -Milliseconds 2500
  $from = LogCount
  Start-Process $Electron -ArgumentList "`"$PSScriptRoot\fake-app`""
  if (Until 10 { (LogSince $from) -match 'media: playing' }) { $heard++ }
}
Check "noticed the song each time ($heard of 5)" ($heard -eq 5)

'── log'
LogSince 0 | Where-Object { $_ -notmatch 'apps: (looked|\d+ buttons)' } | Select-Object -Last 60
'── how it looked'
LogSince 0 | Where-Object { $_ -match 'apps:' } | Select-Object -Last 90
Stop-Process -Name Claude -Force -ErrorAction SilentlyContinue
"$($script:bad) failed"
if ($script:bad) { exit 1 }
