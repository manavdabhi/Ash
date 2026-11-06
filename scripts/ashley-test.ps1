# Send a state to Ash's eyes the way Ashley will, then go back to idle.
#   powershell -ExecutionPolicy Bypass -File scripts\ashley-test.ps1 thinking
# States: listening | thinking | working | done | idle
param([string]$State = "listening", [int]$Port = 47653, [int]$HoldSeconds = 4)

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]"ws://127.0.0.1:$Port", $ct).Wait()

function Send-State([string]$s) {
  $bytes = [Text.Encoding]::UTF8.GetBytes("{`"state`": `"$s`"}")
  $ws.SendAsync([ArraySegment[byte]]$bytes, [Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).Wait()
  $buf = New-Object byte[] 256
  $r = $ws.ReceiveAsync([ArraySegment[byte]]$buf, $ct).Result
  Write-Host ("{0,-10} -> {1}" -f $s, [Text.Encoding]::UTF8.GetString($buf, 0, $r.Count))
}

Send-State $State
Start-Sleep -Seconds $HoldSeconds
Send-State "done"
$ws.CloseAsync([Net.WebSockets.WebSocketCloseStatus]::NormalClosure, "bye", $ct).Wait()
