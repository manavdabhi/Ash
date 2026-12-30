# Read-only sensor providers. Keep ACPI zones distinct from CPU package readings.
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$values = @{cpu=$null; gpu=$null; storage=$null; zone=$null}
function Record($component, $reading) {
    if ($null -eq $reading) { return }
    $v = [double]$reading
    if ($v -gt 0 -and $v -le 150 -and ($null -eq $values[$component] -or $v -gt $values[$component])) {
        $values[$component] = [math]::Round($v, 1)
    }
}
foreach ($namespace in 'root/LibreHardwareMonitor','root/OpenHardwareMonitor') {
    $sensors = Get-CimInstance -Namespace $namespace -ClassName Sensor -Filter "SensorType='Temperature'" -OperationTimeoutSec 2
    foreach ($sensor in $sensors) {
        if ($sensor.Identifier -match '/(intelcpu|amdcpu)/') { Record cpu $sensor.Value }
        if ($sensor.Identifier -match '/(gpu[^/]*|nvidiagpu|atigpu)/') { Record gpu $sensor.Value }
        if ($sensor.Identifier -match '/(hdd|ssd|nvme)/') { Record storage $sensor.Value }
    }
}
$values | ConvertTo-Json -Compress
foreach ($z in (Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -OperationTimeoutSec 2)) {
    Record zone (($z.CurrentTemperature / 10.0) - 273.15)
}
$values | ConvertTo-Json -Compress
foreach ($counter in (Get-PhysicalDisk | Get-StorageReliabilityCounter)) { Record storage $counter.Temperature }
$values | ConvertTo-Json -Compress
