[CmdletBinding()]
param(
    [string]$PiHost,
    [string]$PiUser = "pi",
    [Parameter(Mandatory = $true)]
    [string]$PiPassword,
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"

function Test-TcpPort {
    param([string]$HostName, [int]$Port, [int]$TimeoutMs = 1500)
    $client = [System.Net.Sockets.TcpClient]::new()
    try {
        $task = $client.ConnectAsync($HostName, $Port)
        return $task.Wait($TimeoutMs) -and $client.Connected
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

# The laptop's Internet Wi-Fi may change, but the Mobile Hotspot LAN remains
# 192.168.137.0/24. Prefer mDNS and fall back to the Pi's reserved hotspot IP.
# This also avoids keeping an obsolete DHCP address in the launch command.
$candidates = if ($PiHost) { @($PiHost) } else { @("192.168.137.227", "raspberrypi.local") }
$PiHost = $candidates | Where-Object { Test-TcpPort $_ 22 } | Select-Object -First 1
if (-not $PiHost) {
    throw "Khong tim thay Raspberry Pi. Hay bat Mobile Hotspot 'ESPTEST' va doi Pi ket noi lai, sau do chay lai lenh."
}

$serverBaseUrl = "http://${PiHost}:3000"
$dashboardUrl = "${serverBaseUrl}/login.html"
$healthUrl = "${serverBaseUrl}/healthz"

$plink = Get-Command plink.exe -ErrorAction SilentlyContinue
if (-not $plink) {
    $puttyPlink = "C:\Program Files\PuTTY\plink.exe"
    if (Test-Path -LiteralPath $puttyPlink) {
        $plinkPath = $puttyPlink
    } else {
        throw "Khong tim thay plink.exe. Hay cai PuTTY hoac them plink vao PATH."
    }
} else {
    $plinkPath = $plink.Source
}

Write-Host "[1/4] Dang ket noi Pi ${PiUser}@${PiHost}..." -ForegroundColor Cyan

# PiPassword is supplied explicitly at launch and is also passed to sudo.
$remoteCommand = @"
printf '%s\n' '$PiPassword' | sudo -S systemctl start mariadb
printf '%s\n' '$PiPassword' | sudo -S systemctl start smartiv-his.service
systemctl is-active mariadb
systemctl is-active smartiv-his.service
"@

$serviceStatus = & $plinkPath -batch -ssh -pw $PiPassword "${PiUser}@${PiHost}" $remoteCommand 2>&1
if ($LASTEXITCODE -ne 0) {
    throw "Khong khoi dong duoc dich vu tren Pi:`n$($serviceStatus -join [Environment]::NewLine)"
}

Write-Host "[2/4] MariaDB va may chu giam sat dang hoat dong." -ForegroundColor Green

Write-Host "[3/4] Dang cho cong 3000 va 5000..." -ForegroundColor Cyan
$deadline = [DateTime]::UtcNow.AddSeconds(30)
$webReady = $false
$tcpReady = $false

do {
    try {
        $health = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 3
        $webReady = $health.status -eq "ok"
    } catch {
        $webReady = $false
    }
    $tcpReady = Test-TcpPort $PiHost 5000
    if (-not ($webReady -and $tcpReady)) {
        Start-Sleep -Seconds 1
    }
} while (-not ($webReady -and $tcpReady) -and [DateTime]::UtcNow -lt $deadline)

if (-not ($webReady -and $tcpReady)) {
    $logs = & $plinkPath -batch -ssh -pw $PiPassword "${PiUser}@${PiHost}" `
        "journalctl -u smartiv-his.service -n 30 --no-pager" 2>&1
    throw "Server chua san sang sau 30 giay.`n$($logs -join [Environment]::NewLine)"
}

Write-Host "[4/4] He thong giam sat nho giot ESP32 da san sang:" -ForegroundColor Green
Write-Host "      Dashboard : $dashboardUrl"
Write-Host "      Web health: OK"
Write-Host "      ESP32 TCP  : ${PiHost}:5000"

if (-not $NoBrowser) {
    Start-Process $dashboardUrl
}
