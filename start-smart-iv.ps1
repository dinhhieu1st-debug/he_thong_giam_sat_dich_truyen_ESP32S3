[CmdletBinding()]
param(
    [string]$PiHost = "192.168.137.227",
    [string]$PiUser = "pi",
    [Parameter(Mandatory = $true)]
    [string]$PiPassword,
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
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

Write-Host "[2/4] MariaDB va HIS Server dang active." -ForegroundColor Green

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
    $tcpReady = Test-NetConnection $PiHost -Port 5000 -InformationLevel Quiet -WarningAction SilentlyContinue
    if (-not ($webReady -and $tcpReady)) {
        Start-Sleep -Seconds 1
    }
} while (-not ($webReady -and $tcpReady) -and [DateTime]::UtcNow -lt $deadline)

if (-not ($webReady -and $tcpReady)) {
    $logs = & $plinkPath -batch -ssh -pw $PiPassword "${PiUser}@${PiHost}" `
        "journalctl -u smartiv-his.service -n 30 --no-pager" 2>&1
    throw "Server chua san sang sau 30 giay.`n$($logs -join [Environment]::NewLine)"
}

Write-Host "[4/4] Smart IV da san sang:" -ForegroundColor Green
Write-Host "      Dashboard : $dashboardUrl"
Write-Host "      Web health: OK"
Write-Host "      ESP32 TCP  : ${PiHost}:5000"

if (-not $NoBrowser) {
    Start-Process $dashboardUrl
}
