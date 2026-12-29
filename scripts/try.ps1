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
Remove-Item (Join-Path $home2 'settings.json') -ErrorAction SilentlyContinue
$t = Get-Date
$p = Start-Process $Setup -ArgumentList '/P','/R' -PassThru
Check 'setup finishes by itself' ($p.WaitForExit(120000) -and $p.ExitCode -eq 0)
"      took $([int]((Get-Date) - $t).TotalSeconds) s"
Check 'Ash is running' (Until 20 { Get-Process ash -ErrorAction SilentlyContinue })
Check 'a first start says hello' (Until 20 { (LogSince 0) -match 'first start: saying hello' })
Start-Sleep -Seconds 8; Shot 'welcome'
$fresh = Get-Content (Join-Path $home2 'settings.json') -Raw
Check 'and knows no name yet' ($fresh -match '"name":\s*""')
[System.Windows.Forms.SendKeys]::SendWait('Robin{ENTER}'); Start-Sleep -Seconds 3
Check 'it keeps the name it is told' ((Get-Content (Join-Path $home2 'settings.json') -Raw) -match '"name":\s*"Robin"')
$exe = (Get-Process ash).Path
Stop-Process -Name ash -Force; Start-Sleep -Seconds 2
[IO.File]::WriteAllText((Join-Path $home2 'settings.json'), '{"personality":{"greet":false},"apps":{"claude":true},"general":{"autostart":false}}')
$from = LogCount
Start-Process $exe; Start-Sleep -Seconds 4
Check 'the second start does not' (-not ((LogSince $from) -match 'saying hello'))
$first = (Get-Process ash).Id
Start-Sleep -Seconds 6
$p = Start-Process $Setup -ArgumentList '/P','/R' -PassThru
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
$rate = 44100; $n = $rate * 60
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
for ($i = 0; $i -lt 120; $i++) { $w.Write($bytes) }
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

# How loud the speakers are, from Windows' own meter.
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Enumerator { }
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IEnumerator { int EnumAudioEndpoints(int a, int b, out IntPtr c); int GetDefaultAudioEndpoint(int flow, int role, out IDevice d); }
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IDevice { int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMeter { int GetPeakValue(out float v); }
[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IVolume { int A(IntPtr p); int B(IntPtr p); int C(out int n); int D(float v, ref Guid g); int E(float v, ref Guid g); int F(out float v); int GetScalar(out float v); int H(int c, float v, ref Guid g); int I(int c, float v, ref Guid g); int J(int c, out float v); int K(int c, out float v); int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid g); int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m); }
public static class Speakers {
  static object Get(string iid) { IDevice d; ((IEnumerator)new Enumerator()).GetDefaultAudioEndpoint(0, 1, out d); var g = new Guid(iid); object o; d.Activate(ref g, 23, IntPtr.Zero, out o); return o; }
  public static float Loudest(int ms) { var m = (IMeter)Get("C02216F6-8C67-4B5B-9D00-D008E73E0064"); float top = 0, v; for (int t = 0; t < ms; t += 20) { m.GetPeakValue(out v); if (v > top) top = v; System.Threading.Thread.Sleep(20); } return top; }
  public static string Volume() { var a = (IVolume)Get("5CDF2C82-841E-4546-9722-0CF74078229A"); float v; bool m; a.GetScalar(out v); a.GetMute(out m); return (int)(v * 100) + " %" + (m ? ", muted" : ""); }
}
'@
function Beats($from) { @(LogSince $from | ForEach-Object { if ($_ -match 'sound: (\d+) beats in (\d+) ms') { [int]([int]$Matches[1] / [int]$Matches[2] * 60000) } }) }

'── the music'
try { "      volume $([Speakers]::Volume()), loudest in 2 s: $([math]::Round([Speakers]::Loudest(2000), 3))" } catch { "      cannot read the speakers: $_" }
Start-Sleep -Seconds 6
Shot 'music'
$sound = LogSince 0 | Where-Object { $_ -match 'sound:|media: \w+ing|media: Win' } | Select-Object -Last 12
$sound
$beats = Beats 0
"      beats a minute heard: $($beats -join ', ') (the song has 120)"
if (-not ($beats | Where-Object { $_ })) {
  # Is it the app that's silent, or Ash that's deaf? Play the song from here too.
  $from = LogCount
  $player = New-Object System.Media.SoundPlayer $song; $player.PlayLooping(); Start-Sleep -Seconds 3
  try { "      played from here, loudest in 2 s: $([math]::Round([Speakers]::Loudest(2000), 3))" } catch { "      cannot read the speakers: $_" }
  Start-Sleep -Seconds 12; $player.Stop()
  $beats = Beats $from
  "      beats a minute heard: $($beats -join ', ')"
}
if (Get-CimInstance Win32_SoundDevice) { Check 'the beat is heard' (@($beats | Where-Object { $_ -gt 100 -and $_ -lt 140 }).Count -gt 0) } else { '      (no sound device here)' }

# The edge: light all along the island's underside, in waves, not spikes. It has moved for a while by now.
function Edge($name) {
  $img = New-Object System.Drawing.Bitmap 160, 20
  [System.Drawing.Graphics]::FromImage($img).CopyFromScreen($mid - 80, 38, 0, 0, $img.Size)
  $img.Save((Join-Path $Shots "$name.png"))
  $deep = for ($x = 0; $x -lt 160; $x++) {
    $n = 0
    for ($y = 0; $y -lt 20; $y++) { $c = $img.GetPixel($x, $y); if ($c.B -gt 140 -and $c.B -gt $c.G + 40) { $n++ } }
    $n
  }
  $jump = 0
  for ($x = 1; $x -lt 160; $x++) { $jump = [math]::Max($jump, [math]::Abs($deep[$x] - $deep[$x - 1])) }
  [pscustomobject]@{ Lit = @($deep | Where-Object { $_ -gt 0 }).Count; Jump = $jump; Deep = ($deep | Measure-Object -Sum).Sum }
}
$edges = 1..6 | ForEach-Object { Edge "edge$_"; Start-Sleep -Milliseconds 230 }
"      columns lit of 160: $($edges.Lit -join ', '); biggest step: $($edges.Jump -join ', ') px; area: $($edges.Deep -join ', ')"
Check 'the edge glows all along' (($edges.Lit | Measure-Object -Minimum).Minimum -gt 130)
Check 'in smooth waves' (($edges.Jump | Measure-Object -Maximum).Maximum -le 2)
Check 'and moves' (@($edges.Deep | Sort-Object -Unique).Count -gt 2)

# The card's own buttons, from the left: previous, 10 s back, pause, 10 s on, next.
Click $mid 24; Glide $mid 228; Start-Sleep -Seconds 2; Shot 'player'
function Press($name, $x, $want) {
  # Near its start or end the song can't move the full 10 seconds: then once more.
  for ($try = 0; $try -lt 3; $try++) {
    Set-Content $env:FAKE_OUT ''
    Glide ($mid + $x) 228; Start-Sleep -Milliseconds 400
    $at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    [Win.Mouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 40
    [Win.Mouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    if (Until 3 { (Get-Content $env:FAKE_OUT -Raw) -match "$want @(?<at>\d+)" }) {
      if ((Get-Content $env:FAKE_OUT -Raw) -match "$want @(?<at>\d+)") { "      $name took $([long]$Matches['at'] - $at) ms" }
      Check "$name works" $true
      return
    }
    "      $name, try $($try + 1): the player says '$((Get-Content $env:FAKE_OUT -Raw).Trim())'"
  }
  Check "$name works" $false
}
Press '10 seconds on' -76 'moved (9\.\d|10\.\d)'
Press '10 seconds back' -176 'moved -(9\.\d|10\.\d)'
Press 'Next' -31 'nexttrack'
Press 'Previous' -223 'previoustrack'
Shot 'pressed'
Glide 900 700; Start-Sleep -Seconds 3
Click 20 600; Start-Sleep -Seconds 1

# Players come and go: every time the bars must notice.
$heard = 0
for ($i = 0; $i -lt 5; $i++) {
  Stop-Process -Name Claude -Force; Start-Sleep -Milliseconds 2500
  $from = LogCount
  Start-Process $Electron -ArgumentList "`"$PSScriptRoot\fake-app`""
  if (Until 10 { (LogSince $from) -match 'media: playing' }) { $heard++ }
}
Check "noticed the song each time ($heard of 5)" ($heard -eq 5)

'── the typewriter'
function Keys($k) { [System.Windows.Forms.SendKeys]::SendWait($k); Start-Sleep -Milliseconds 500 }
function Closed($from) { Until 8 { (LogSince $from) -match 'island \d+x(3\d|4\d|5\d)$' } }
Stop-Process -Name Claude -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 2
Click $mid 24; Start-Sleep -Seconds 1
Keys '9'; Start-Sleep -Seconds 1
Keys 'Hello from Windows,{ENTER}'
Keys 'this is Ash, writing with its own typewriter.'
Start-Sleep -Milliseconds 700; Shot 'typewriter'
$from = LogCount
Keys '{F11}'; Start-Sleep -Seconds 2
Keys ' Now on the whole screen.'; Shot 'typewriter-full'
$wide = @((LogSince $from) -match 'island (\d+)x').Count -and ((LogSince $from) -match 'island (9[5-9]\d|1\d{3})x')
Check 'it fills the screen' ([bool]$wide)
Keys '{ESC}'; Start-Sleep -Seconds 2; Shot 'typewriter-back'
$from = LogCount
Keys '{ESC}'
Check 'and closes' (Closed $from)

'── a website inside Ash'
Check 'the ad lists are fetched' (Until 60 { (LogSince 0) -match 'ad blocker: [1-9]\d* of' })
$from = LogCount
Click $mid 24; Start-Sleep -Seconds 1
# It opens where it was closed: on the typewriter. Apps is the second after it in the bar.
Click ($mid + 104) 374; Start-Sleep -Seconds 2
Set-Clipboard 'https://en.wikipedia.org/wiki/Moon'; Keys '^v'
Check 'a website opens' (Until 20 { (LogSince $from) -match 'pages: site opened' })
Start-Sleep -Milliseconds 900; Shot 'site-opening'
Check 'and is seen once it has drawn' (Until 60 { (LogSince $from) -match 'pages: site drawn' })
Start-Sleep -Seconds 3; Shot 'site'
Click ($mid + 452) 35; Start-Sleep -Seconds 4; Shot 'site-full'
Click ($mid + 466) 35; Start-Sleep -Seconds 3; Shot 'site-back'
$from = LogCount
Click 6 600
Check 'a click elsewhere closes it' (Closed $from)
Start-Sleep -Seconds 1; Shot 'site-closed'
Check 'the website is kept' ((Get-Content (Join-Path $home2 'library.json') -Raw | ConvertFrom-Json).sites.Count -eq 1)
"      $((Get-Process msedgewebview2 -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum / 1MB -as [int]) MB in WebView2 processes, the website asleep"

'── an app inside Ash'
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Look {
  delegate bool Each(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct R { public int L, T, Rt, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  // The app's main window: "x,y,w,h seen|hidden [tool] [front]".
  public static string At(int[] pids, string cls) {
    var found = "";
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      var c = new StringBuilder(99); GetClassName(h, c, 99);
      if (Array.IndexOf(pids, (int)p) < 0 || c.ToString() != cls) return true;
      R r; GetWindowRect(h, out r);
      found = r.L + "," + r.T + "," + (r.Rt - r.L) + "," + (r.B - r.T) + (IsWindowVisible(h) ? " seen" : " hidden") + ((GetWindowLong(h, -20) & 0x80) != 0 ? " tool" : "") + (GetForegroundWindow() == h ? " front" : "");
      return false;
    }, IntPtr.Zero);
    return found;
  }
}
'@
function Pad { [Look]::At(@(Get-Process notepad -ErrorAction SilentlyContinue | ForEach-Object Id), 'Notepad') }
Start-Sleep -Seconds 1
$from = LogCount
Click $mid 24; Start-Sleep -Seconds 1
# The website's tab is first; close it, so Notepad's takes its place.
Click ($mid - 288) 35; Start-Sleep -Seconds 2; Shot 'apps'
Keys 'notepad'; Start-Sleep -Seconds 1; Shot 'apps-find'
Keys '{ENTER}'
Check 'Notepad comes in' (Until 25 { (LogSince $from) -match 'apps inside: Notepad is in' })
Start-Sleep -Seconds 2
Keys 'Written inside Ash.'; Shot 'app-inside'
"      its window: $(Pad)"
$x, $y, $w, $h = [int[]](((Pad) -split ' ')[0] -split ',' | Where-Object { $_ })
Check 'it lies on the card' ([math]::Abs($x - ($mid - 470)) -le 3 -and [math]::Abs($y - 56) -le 3 -and [math]::Abs($w - 940) -le 4 -and [math]::Abs($h - 510) -le 4)
Check 'has the keyboard and no taskbar button' ((Pad) -match 'seen tool front')
Click ($mid + 452) 35; Start-Sleep -Seconds 4; Shot 'app-full'
"      full size: $(Pad)"
Check 'it grows with the card' ([int](((Pad) -split ' ')[0] -split ',')[2] -gt $w + 10)
Click ($mid + 466) 35; Start-Sleep -Seconds 3
# A second one, that draws its own title bar.
$from = LogCount
Click ($mid - 257) 35; Start-Sleep -Seconds 2
Keys 'google chrome'; Start-Sleep -Milliseconds 700; Keys '{ENTER}'
Check 'Chrome comes in beside it' (Until 25 { (LogSince $from) -match 'apps inside: Google Chrome is in' })
Start-Sleep -Seconds 4; Shot 'two-apps'
"      its window: $([Look]::At(@(Get-Process chrome -ErrorAction SilentlyContinue | ForEach-Object Id), 'Chrome_WidgetWin_1'))"
Check 'and Notepad waits' ((Pad) -match 'hidden')
# Chrome doesn't get as small as the card, so Ash gave it the whole screen.
Click ($mid - 383) 35; Start-Sleep -Seconds 2; Shot 'first-tab'
Check 'its tab shows it again' ((Pad) -match 'seen tool front')
Click 6 600; Start-Sleep -Seconds 2
Check 'and goes with it' ((Pad) -match 'hidden')
$from = LogCount
Click $mid 24; Start-Sleep -Seconds 3; Shot 'app-again'
"      opened again: $(Pad)"
Check 'and comes back' ((Pad) -match ' seen tool')
if ((Pad) -notmatch ' seen tool') { LogSince $from | ForEach-Object { "      $_" } }
Click 6 600; Start-Sleep -Seconds 1
Stop-Process -Name ash -Force; Start-Sleep -Seconds 2
Check 'if Ash crashes it stays hidden' ((Pad) -match 'hidden')
Start-Process $exe; Start-Sleep -Seconds 9
"      after the next start: $(Pad)"
Check 'until Ash gives it back' ((Pad) -match ' seen$|seen front$')
Shot 'app-back'
Get-Process notepad, chrome -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1

'── saved music'
$from = LogCount
Click $mid 24; Start-Sleep -Seconds 1
Keys '3'; Start-Sleep -Seconds 1
Click ($mid - 233) 35; Start-Sleep -Seconds 2
Set-Clipboard 'https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf'
Keys '^v'; Start-Sleep -Seconds 5
# YouTube wants a sign-in from machines in data centres; SoundCloud plays anywhere.
Set-Clipboard 'https://soundcloud.com/forss/flickermood'
Keys '^v'; Start-Sleep -Seconds 5; Shot 'saved'
$kept = Get-Content (Join-Path $home2 'library.json') -Raw -ErrorAction SilentlyContinue
Check 'it saves a playlist' ($kept -match 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf')
"      titles: $((($kept | ConvertFrom-Json).music | ForEach-Object title) -join ' | ')"
Click ($mid - 267) 163
Check 'and plays it out of sight' (Until 40 { (LogSince $from) -match 'pages: music plays' })
Check 'and the card has it' (Until 10 { (LogSince $from) -match 'media: playing' })
Start-Sleep -Seconds 4; Shot 'saved-playing'
Click 6 600; Start-Sleep -Seconds 1

'── several videos'
$from = LogCount
Click $mid 24; Start-Sleep -Seconds 1
Click ($mid + 171) 300; Start-Sleep -Seconds 2; Shot 'video-empty'
foreach ($u in 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'https://vimeo.com/22439234', 'https://www.twitch.tv/monstercat') {
  Set-Clipboard $u; Keys '^v'; Start-Sleep -Seconds 3
}
Check 'the wall is drawn' (Until 30 { (LogSince $from) -match 'pages: video drawn' })
Start-Sleep -Seconds 10; Shot 'videos'
Click ($mid + 360) 150; Start-Sleep -Seconds 3; Shot 'videos-switched'
Check 'a click switches to another' ((Get-Content (Join-Path $home2 'library.json') -Raw | ConvertFrom-Json).main -eq 'youtube:aqz-KE-bpKQ')
Click 6 600; Start-Sleep -Seconds 1
"      $((Get-Process msedgewebview2 -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum / 1MB -as [int]) MB in WebView2 processes, everything asleep"

'── answering a message'
$env:HEARD = Join-Path $env:TEMP 'heard.txt'; Set-Content $env:HEARD ''
$from = LogCount
$chatLog = Join-Path $env:TEMP 'fake-chat.log'
$chat = Start-Process powershell.exe -PassThru -WindowStyle Hidden -RedirectStandardOutput $chatLog -RedirectStandardError "$chatLog.err" -ArgumentList '-MTA', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSScriptRoot\fake-chat.ps1`"", '-Out', "`"$env:HEARD`""
if (Until 40 { (LogSince $from) -match 'notification #\d+ from WhatsApp' }) {
  Start-Sleep -Milliseconds 1500; Shot 'message'
  Click ($mid + 175) 52
  Start-Sleep -Milliseconds 700
  Keys 'On my way'; Shot 'reply'
  Keys '{ENTER}'
  Check 'the app got the reply' (Until 15 { (Get-Content $env:HEARD -Raw) -match 'args=reply;chat=7 answer=On my way' })
  Start-Sleep -Milliseconds 400; Shot 'replied'
  "      it heard: $((Get-Content $env:HEARD -Raw).Trim())"
} else {
  Check 'Ash saw the message' $false
  # Did Windows keep it at all?
  $env:WPN = Join-Path $env:LOCALAPPDATA 'Microsoft\Windows\Notifications\wpndatabase.db'
  Get-ChildItem (Split-Path $env:WPN) -File | ForEach-Object { "      $($_.Name) $($_.Length) $($_.LastWriteTime.ToString('HH:mm:ss'))" }
  python -c "import os,sqlite3; c=sqlite3.connect('file:'+os.environ['WPN'].replace(chr(92),'/')+'?mode=ro',uri=True); print('      stored:', c.execute('select n.Id, n.Type, n.ArrivalTime, h.PrimaryId from Notification n join NotificationHandler h on h.RecordId=n.HandlerId order by n.Id desc limit 5').fetchall())"
  "      now $(Get-Date -Format HH:mm:ss)"
}
Get-Content $chatLog, "$chatLog.err" -ErrorAction SilentlyContinue | ForEach-Object { "      chat: $_" }
LogSince 0 | Where-Object { $_ -match 'notifications:|reply|pages:' } | Select-Object -Last 20
Stop-Process -Id $chat.Id -Force -ErrorAction SilentlyContinue

'── a file'
$known = (Get-ItemProperty 'HKCU:\Software\Classes\Ash.File\shell\open\command' -ErrorAction SilentlyContinue).'(default)'
Check 'Windows knows how Ash opens files' ($known -match 'ash\.exe" "%1"$')
Check 'and lists it for tables' ($null -ne (Get-ItemProperty 'HKCU:\Software\Classes\.xlsx\OpenWithProgids' -ErrorAction SilentlyContinue).'Ash.File')
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
// "Open with Ash", as Explorer does it.
public static class OpenWith {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct I { public int cb; public uint mask; public IntPtr hwnd; public string verb, file, args, dir; public int show; public IntPtr inst, list; public string cls; public IntPtr key; public uint hot; public IntPtr icon, proc; }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern bool ShellExecuteExW(ref I i);
  public static bool Ash(string f) { var i = new I(); i.cb = Marshal.SizeOf(typeof(I)); i.mask = 1; i.verb = "open"; i.file = f; i.cls = "Ash.File"; i.show = 1; return ShellExecuteExW(ref i); }
}
'@
$file = Join-Path $env:TEMP 'My budget.xlsx'
Copy-Item (Join-Path $PSScriptRoot 'fixtures/Budget.xlsx') $file -Force
$was = (Get-Item $file).LastWriteTime; $from = LogCount
[void][OpenWith]::Ash($file); Start-Sleep -Seconds 5; Shot 'file'
Check 'one Ash opens it' (@(Get-Process ash).Count -eq 1)
Check 'without stumbling' (-not ((LogSince $from) -match '\[(ERROR|WARN)\].*files'))
Keys '4242'; Keys '{ENTER}'; Keys '^s'; Shot 'file-saved'
Check 'and saves what was typed' (Until 8 { (Get-Item $file).LastWriteTime -gt $was })
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($file)
$sheet = [IO.StreamReader]::new(($zip.Entries | Where-Object FullName -EQ 'xl/worksheets/sheet1.xml').Open()).ReadToEnd(); $zip.Dispose()
Check 'where it was typed' ($sheet -match '4242')

'── and gone'
$dir = Split-Path $exe
Stop-Process -Name ash -Force; Start-Sleep -Seconds 1
$p = Start-Process (Join-Path $dir 'uninstall.exe') -ArgumentList '/S' -PassThru
[void]$p.WaitForExit(60000)
Check 'it can be uninstalled' (Until 30 { -not (Test-Path $exe) })
Check 'and Windows forgets it opened files' (-not (Test-Path 'HKCU:\Software\Classes\Ash.File') -and $null -eq (Get-ItemProperty 'HKCU:\Software\Classes\.xlsx\OpenWithProgids' -ErrorAction SilentlyContinue).'Ash.File' -and $null -eq (Get-ItemProperty 'HKCU:\Software\RegisteredApplications' -ErrorAction SilentlyContinue).Ash)

'── log'
LogSince 0 | Where-Object { $_ -notmatch 'apps: (looked|\d+ buttons)' } | Select-Object -Last 60
'── how it looked'
LogSince 0 | Where-Object { $_ -match 'apps:' } | Select-Object -Last 90
Stop-Process -Name Claude -Force -ErrorAction SilentlyContinue
"$($script:bad) failed"
if ($script:bad) { exit 1 }
