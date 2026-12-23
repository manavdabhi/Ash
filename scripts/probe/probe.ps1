# Experiment (Windows PowerShell 5.1): what do hidden Electron windows tell other programs?
param([string]$Electron)
$ErrorActionPreference = 'Continue'
Add-Type -ReferencedAssemblies Accessibility, UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition @'
using System; using System.Linq; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Windows.Automation; using Accessibility;
public static class P {
  delegate bool Cb(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, Cb cb, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr h, uint id, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out object o);
  public static List<IntPtr> Kids(IntPtr top) { var l = new List<IntPtr>(); EnumChildWindows(top, (h, x) => { l.Add(h); return true; }, IntPtr.Zero); return l; }
  public static string Class(IntPtr h) { var s = new StringBuilder(200); GetClassName(h, s, 200); return s.ToString(); }
  public static string Buttons(IntPtr top) {
    var root = AutomationElement.FromHandle(top);
    var f = root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button));
    var n = f.Cast<AutomationElement>().Select(e => e.Current.Name).ToList();
    return n.Count + ": " + string.Join(" | ", n.Skip(Math.Max(0, n.Count - 6)));
  }
  static IAccessible Acc(IntPtr h) { var g = new Guid("618736e0-3c3d-11cf-810c-00aa00389b71"); object o; AccessibleObjectFromWindow(h, 0xFFFFFFFC, ref g, out o); return o as IAccessible; }
  public static string HitTest(IntPtr h) {
    var a = Acc(h); if (a == null) return "no object";
    int x, y, w, t; a.accLocation(out x, out y, out w, out t, 0);
    object r = null; try { r = a.accHitTest(x + w / 2, y + t / 2); } catch (Exception e) { return "at " + x + "," + y + " " + w + "x" + t + " " + e.Message; }
    return "at " + x + "," + y + " " + w + "x" + t + " -> " + (r == null ? "nothing" : r.GetType().Name);
  }
  static AutomationElement Find(IntPtr top, string name) { return AutomationElement.FromHandle(top).FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.NameProperty, name)); }
  public static string Scroll(IntPtr top, string name) { try { ((ScrollItemPattern)Find(top, name).GetCurrentPattern(ScrollItemPattern.Pattern)).ScrollIntoView(); return "ok"; } catch (Exception e) { return e.Message; } }
  public static string Press(IntPtr top, string name) { try { ((InvokePattern)Find(top, name).GetCurrentPattern(InvokePattern.Pattern)).Invoke(); return "ok"; } catch (Exception e) { return e.Message; } }
}
'@

# Reads the players the way Ash does: one manager kept from before the song starts.
$media = Start-Process powershell -PassThru -NoNewWindow -RedirectStandardOutput "$env:TEMP\media.txt" -ArgumentList '-NoProfile', '-File', "$PSScriptRoot\media.ps1"
Start-Sleep 4

$env:FAKE_OUT = "$env:TEMP\fake-out.txt"; $env:FAKE_IN = "$env:TEMP\fake-in.txt"
Set-Content $env:FAKE_OUT ''; Set-Content $env:FAKE_IN ''
$rate = 44100; $n = $rate * 20
$ms = New-Object IO.MemoryStream; $w = New-Object IO.BinaryWriter $ms
$w.Write([Text.Encoding]::ASCII.GetBytes('RIFF')); $w.Write([int](36 + 2 * $n)); $w.Write([Text.Encoding]::ASCII.GetBytes('WAVEfmt '))
$w.Write([int]16); $w.Write([int16]1); $w.Write([int16]1); $w.Write([int]$rate); $w.Write([int]($rate * 2)); $w.Write([int16]2); $w.Write([int16]16)
$w.Write([Text.Encoding]::ASCII.GetBytes('data')); $w.Write([int](2 * $n))
$one = New-Object byte[] $rate
for ($i = 0; $i -lt $rate; $i++) { $one[$i] = ($i * 7) % 40 }
for ($i = 0; $i -lt 40; $i++) { $w.Write($one) }
[IO.File]::WriteAllBytes("$env:TEMP\beat.wav", $ms.ToArray())
$env:FAKE_SONG = "$env:TEMP\beat.wav" -replace '\\', '/'
$app = Start-Process $Electron -ArgumentList "`"$PSScriptRoot\..\fake-app`"" -PassThru
Start-Sleep 7
$top = [IntPtr]::Zero
Get-Process Claude | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { $top = $_.MainWindowHandle }
"windows inside: $(([P]::Kids($top) | ForEach-Object { [P]::Class($_) }) -join ', ')"
$inner = [P]::Kids($top) | Where-Object { [P]::Class($_) -eq 'Chrome_RenderWidgetHostHWND' } | Select-Object -First 1
[void][P]::Buttons($top); Start-Sleep 2
"in view:            $([P]::Buttons($top))"

function Try-Hidden($card, $yes) {
  Start-Sleep 4
  "  untouched:        $([P]::Buttons($top))"
  "  hit test:         $([P]::HitTest($inner))"
  foreach ($t in 60, 200, 1000) { Start-Sleep -Milliseconds $t; "  after $t ms more: $([P]::Buttons($top))" }
  "  scroll into view: $([P]::Scroll($top, 'Send message'))"
  Start-Sleep 1
  "  after:            $([P]::Buttons($top))"
  "  press ${yes}: $([P]::Press($top, $yes))"
  Start-Sleep 1
  "  app got:          $((Get-Content $env:FAKE_OUT) -join ' ')"
  Set-Content $env:FAKE_OUT ''
}
'covered'
$cover = Start-Process powershell -PassThru -ArgumentList '-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; `$f = New-Object System.Windows.Forms.Form; `$f.WindowState = 'Maximized'; `$f.TopMost = `$true; `$f.Add_Shown({ `$f.Activate(); `$f.TopMost = `$false }); [System.Windows.Forms.Application]::Run(`$f)"
Start-Sleep 5
Set-Content $env:FAKE_IN 'commit'
Try-Hidden 'commit' 'Commit'
Stop-Process -Id $cover.Id -Force
Set-Content $env:FAKE_IN ''; Start-Sleep 3
'minimised'
Set-Content $env:FAKE_IN 'minimize commit'
Try-Hidden 'commit' 'Commit'
Stop-Process -Id $media.Id -Force -ErrorAction SilentlyContinue
'players'
Get-Content "$env:TEMP\media.txt" | Select-Object -First 60
Stop-Process -Id $app.Id -Force -ErrorAction SilentlyContinue
exit 0
