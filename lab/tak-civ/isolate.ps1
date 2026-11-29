# Blocks WinTAK inbound and outbound except loopback. Does not elevate itself.
$ErrorActionPreference = "Stop"
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
$exe = @(
  "${env:ProgramFiles}\WinTAK\WinTAK.exe",
  "${env:ProgramFiles}\WinTAK-CIV\WinTAK.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $exe) {
  Write-Output "SKIP: WinTAK-CIV non è installato, nessuna regola firewall creata."
  exit 2
}
if (-not $admin) {
  Write-Output "MANUAL: aprire PowerShell come amministratore ed eseguire:"
  Write-Output "  powershell -ExecutionPolicy Bypass -File `"$PSCommandPath`""
  exit 5
}
$blockOut = "WayFold-TAK-Lab-Block-Outbound"
$blockIn = "WayFold-TAK-Lab-Block-Inbound"
$allow = "WayFold-TAK-Lab-Allow-Loopback"
$remote = "0.0.0.0-126.255.255.255,128.0.0.0-255.255.255.255,::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"
# A block-any rule overrides an allow rule, so loopback must be omitted from the block itself.
netsh advfirewall firewall delete rule name="$blockOut" | Out-Null
netsh advfirewall firewall delete rule name="$blockIn" | Out-Null
netsh advfirewall firewall delete rule name="$allow" | Out-Null
netsh advfirewall firewall add rule name="$blockOut" dir=out action=block program="$exe" remoteip="$remote" enable=yes profile=any | Out-Null
if ($LASTEXITCODE -ne 0) { throw "netsh non ha applicato il blocco in uscita." }
netsh advfirewall firewall add rule name="$blockIn" dir=in action=block program="$exe" remoteip="$remote" enable=yes profile=any | Out-Null
if ($LASTEXITCODE -ne 0) { throw "netsh non ha applicato il blocco in ingresso." }
Write-Output "Isolamento in ingresso e in uscita applicato a $exe. Il loopback resta fuori dal blocco."
