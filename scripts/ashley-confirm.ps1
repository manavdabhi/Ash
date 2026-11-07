# Ask Ash to confirm a send the way Ashley will, and print your decision.
#   powershell -ExecutionPolicy Bypass -File scripts\ashley-confirm.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\ashley-confirm.ps1 -To "Family" -Text "Reached home" -App WhatsApp -Seconds 6
# Ash shows "To Family · Sending in 6s" with Cancel / Send now. This script
# waits for the answer ("send", "cancel" or "unseen"), then reports "Sent ✓".
param(
  [string]$To = "Family",
  [string]$Text = "Reached home, will call after Isha",
  [string]$App = "WhatsApp",
  [int]$Seconds = 6,
  [int]$Port = 47653
)

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ct = [Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]"ws://127.0.0.1:$Port", $ct).Wait()

function Send-Json($obj) {
  $json = $obj | ConvertTo-Json -Compress -Depth 4
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  $ws.SendAsync([ArraySegment[byte]]$bytes, [Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).Wait()
}

function Receive-Json {
  $buf = New-Object byte[] 4096
  $r = $ws.ReceiveAsync([ArraySegment[byte]]$buf, $ct).Result
  [Text.Encoding]::UTF8.GetString($buf, 0, $r.Count)
}

$id = "test-" + [Guid]::NewGuid().ToString("N").Substring(0, 8)
Send-Json @{ confirm = @{ id = $id; title = $To; text = $Text; app = $App; timeout_ms = $Seconds * 1000 } }
Write-Host "confirm  -> $(Receive-Json)"

# The decision arrives on the same connection when you click (or the countdown ends).
do {
  $msg = Receive-Json
  Write-Host "from Ash -> $msg"
} until ($msg -match "confirm_result")

if ($msg -match '"decision":"send"') {
  Start-Sleep -Milliseconds 800
  Send-Json @{ done = @{ id = $id; ok = $true; text = "Message to $To" } }
  Write-Host "done     -> $(Receive-Json)"
}
$ws.CloseAsync([Net.WebSockets.WebSocketCloseStatus]::NormalClosure, "bye", $ct).Wait()
