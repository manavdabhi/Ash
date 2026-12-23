# A black fullscreen window for 6 seconds, like a video player's. For testing.
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object System.Windows.Forms.Form
$f.FormBorderStyle = 'None'
$f.StartPosition = 'Manual'
$f.Bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$f.BackColor = 'Black'
$t = New-Object System.Windows.Forms.Timer
$t.Interval = 6000
$t.Add_Tick({ $f.Close() })
$f.Add_Shown({ $f.Activate(); $t.Start() })
[void]$f.ShowDialog()
