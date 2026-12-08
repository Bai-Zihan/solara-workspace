$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

try {
    Add-Type -Path (Join-Path $PSScriptRoot 'host-native.cs') -ReferencedAssemblies @('System.dll', 'System.Core.dll', 'System.Xml.dll')
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Enumeration.DeviceInformation, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.BluetoothDevice, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.BluetoothLEDevice, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
    $script:AsTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
} catch { [Console]::Error.WriteLine('HOST_WORKER_START_FAILED'); exit 1 }

function Wait-WinRt($Operation, [Type]$ResultType, [int]$Timeout = 12000) {
    $task = $script:AsTask.MakeGenericMethod($ResultType).Invoke($null, @($Operation))
    if (-not $task.Wait($Timeout)) { throw 'HOST_TIMEOUT' }
    return $task.Result
}
function Get-Radios {
    $type = [System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]
    return @(Wait-WinRt ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) $type)
}
function Get-RadioState($Radios, [string]$Kind) {
    $items = @($Radios | Where-Object { $_.Kind.ToString() -eq $Kind })
    return @{ available = $items.Count -gt 0; enabled = @($items | Where-Object { $_.State.ToString() -eq 'On' }).Count -gt 0; blocked = $items.Count -gt 0 -and @($items | Where-Object { $_.State.ToString() -ne 'Disabled' }).Count -eq 0 }
}
function Set-RadioState([string]$Kind, [bool]$Enabled) {
    $items = @(Get-Radios | Where-Object { $_.Kind.ToString() -eq $Kind })
    if (-not $items.Count) { throw 'RADIO_UNAVAILABLE' }
    $items = @($items | Where-Object { $_.State.ToString() -ne 'Disabled' })
    if (-not $items.Count) { throw 'RADIO_HARDWARE_OFF' }
    $access = Wait-WinRt ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus])
    if ($access.ToString() -ne 'Allowed') { throw 'RADIO_PERMISSION' }
    $target = if ($Enabled) { [Windows.Devices.Radios.RadioState]::On } else { [Windows.Devices.Radios.RadioState]::Off }
    foreach ($radio in $items) {
        $result = Wait-WinRt ($radio.SetStateAsync($target)) ([Windows.Devices.Radios.RadioAccessStatus])
        if ($result.ToString() -ne 'Allowed') { throw 'RADIO_PERMISSION' }
    }
    for ($i = 0; $i -lt 10; $i++) {
        if (@($items | Where-Object { $_.State -ne $target }).Count -eq 0) { return @{ changed = $true } }
        Start-Sleep -Milliseconds 150
    }
    throw 'RADIO_STATE_NOT_CHANGED'
}
function Get-Displays {
    $result = @()
    try {
        foreach ($monitor in @(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Where-Object Active)) {
            $result += @{ id = 'wmi:' + $monitor.InstanceName; name = 'Built-in display'; value = [int]$monitor.CurrentBrightness; kind = 'wmi' }
        }
    } catch {}
    if (-not $result.Count) { try { $result = @([Solara.Host.Native]::Brightness()) } catch {} }
    return $result
}
function Get-HostState {
    $audio = $null; $radios = @(); $radioError = $false
    try { $audio = [Solara.Host.Native]::Audio() } catch {}
    try { $radios = @(Get-Radios) } catch { $radioError = $true }
    return @{ audio = $audio; displays = @(Get-Displays); wifi = (Get-RadioState $radios 'WiFi'); bluetooth = (Get-RadioState $radios 'Bluetooth'); radioError = $radioError; airplane = @{ systemManaged = $true } }
}
function Get-BluetoothDevices {
    $selectors = @(
        [Windows.Devices.Bluetooth.BluetoothDevice]::GetDeviceSelector()
        [Windows.Devices.Bluetooth.BluetoothLEDevice]::GetDeviceSelector()
    )
    $query = ($selectors | ForEach-Object { '(' + $_ + ')' }) -join ' OR '
    $properties = [string[]]@('System.Devices.Aep.IsConnected')
    $devices = Wait-WinRt ([Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($query, $properties, [Windows.Devices.Enumeration.DeviceInformationKind]::AssociationEndpoint)) ([Windows.Devices.Enumeration.DeviceInformationCollection])
    return @($devices | Where-Object { $_.Name } | Select-Object -First 64 | ForEach-Object {
        @{ id = $_.Id; name = $_.Name; paired = [bool]$_.Pairing.IsPaired; canPair = [bool]$_.Pairing.CanPair; connected = [bool]$_.Properties['System.Devices.Aep.IsConnected'] }
    })
}

while ($null -ne ($line = [Console]::ReadLine())) {
    $request = $null
    try {
        if ($line.Length -gt 12000) { throw 'INVALID_HOST_REQUEST' }
        $request = $line | ConvertFrom-Json
        $inputData = $request.input
        $result = switch ($request.operation) {
            'state' { Get-HostState }
            'volume' { [Solara.Host.Native]::SetVolume([string]$inputData.deviceId, [int]$inputData.value); @{ changed = $true } }
            'mute' { [Solara.Host.Native]::SetMuted([string]$inputData.deviceId, [bool]$inputData.value); @{ changed = $true } }
            'brightness' {
                $value = [int]$inputData.value
                if ($value -lt 5 -or $value -gt 100) { throw 'INVALID_HOST_REQUEST' }
                $display = @(Get-Displays | Where-Object { $_.id -eq $inputData.displayId })
                if ($display.Count -ne 1) { throw 'DISPLAY_CHANGED' }
                if ($display[0].kind -eq 'wmi') {
                    $instance = ([string]$display[0].id).Substring(4)
                    $method = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Where-Object { $_.InstanceName -eq $instance }
                    if (-not $method) { throw 'DISPLAY_CHANGED' }
                    $changed = Invoke-CimMethod -InputObject $method -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]0; Brightness = [byte]$value }
                    if ($changed.ReturnValue -ne 0) { throw 'BRIGHTNESS_FAILED' }
                } else { [Solara.Host.Native]::SetBrightness([string]$inputData.displayId, $value) }
                @{ changed = $true }
            }
            'wifi-radio' { Set-RadioState 'WiFi' ([bool]$inputData.value) }
            'bluetooth-radio' { Set-RadioState 'Bluetooth' ([bool]$inputData.value) }
            'wifi-list' { @{ networks = @([Solara.Host.Native]::WifiNetworks([bool]$inputData.scan)) } }
            'wifi-connect' { [Solara.Host.Native]::ConnectWifi([string]$inputData.networkId, [string]$inputData.password, [bool]$inputData.remember) }
            'wifi-disconnect' { [Solara.Host.Native]::DisconnectWifi([string]$inputData.networkId); @{ changed = $true } }
            'bluetooth-list' { @{ devices = @(Get-BluetoothDevices) } }
            'bluetooth-pair' {
                $known = @(Get-BluetoothDevices | Where-Object { $_.id -eq $inputData.deviceId })
                if ($known.Count -ne 1 -or -not $known[0].canPair) { throw 'BLUETOOTH_DEVICE_CHANGED' }
                $device = Wait-WinRt ([Windows.Devices.Enumeration.DeviceInformation]::CreateFromIdAsync([string]$inputData.deviceId, [string[]]@(), [Windows.Devices.Enumeration.DeviceInformationKind]::AssociationEndpoint)) ([Windows.Devices.Enumeration.DeviceInformation])
                $paired = Wait-WinRt ($device.Pairing.PairAsync()) ([Windows.Devices.Enumeration.DevicePairingResult]) 45000
                if ($paired.Status.ToString() -notin @('Paired', 'AlreadyPaired')) { throw 'BLUETOOTH_PAIR_FAILED' }
                @{ paired = $true }
            }
            default { throw 'INVALID_HOST_REQUEST' }
        }
        $response = @{ id = $request.id; ok = $true; result = $result }
    } catch {
        $exception = $_.Exception
        while ($exception.InnerException) { $exception = $exception.InnerException }
        $code = if ($exception.Message -cmatch '^[A-Z_]{5,64}$') { $exception.Message } else { 'HOST_OPERATION_FAILED' }
        $response = @{ id = $request.id; ok = $false; error = $code }
    }
    [Console]::WriteLine(($response | ConvertTo-Json -Depth 12 -Compress))
    $line = $null; $request = $null; $inputData = $null; $result = $null
}
