Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
$type = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
function Manager { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($type::RequestAsync())); [void]$t.Wait(3000); $t.Result }
function Say($s) { if ($s) { $i = $s.GetPlaybackInfo(); $t = $s.GetTimelineProperties(); "$($i.PlaybackStatus) $([int]$t.Position.TotalSeconds)/$([int]$t.EndTime.TotalSeconds)" } else { '-' } }
$kept = Manager; $first = $null; $was = ''
for ($i = 0; $i -lt 400; $i++) {
  $now = $kept.GetCurrentSession()
  if (-not $first -and $now) { $first = $now }
  $line = "same session: $(Say $first) | same manager: $(Say $now) | new manager: $(Say ((Manager).GetCurrentSession())) | sessions: $(@($kept.GetSessions()).Count)"
  if ($line -ne $was) { "$((Get-Date).ToString('HH:mm:ss.f')) $line"; $was = $line }
  Start-Sleep -Milliseconds 250
}
