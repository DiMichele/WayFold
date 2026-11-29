# Turns off multicast inputs and both CoT outputs. Leaves the default UDP and TCP
# inputs on port 4242. WinTAK 5.8 treats the host in udp:// as a multicast group:
# udp://127.0.0.1:4242 fails with WSA 10049 and does not bind the port.
# The process still listens on 0.0.0.0. Inbound isolation of that socket is the firewall rule.
# Does not change the callsign. Run while WinTAK is stopped, or pass -Restart.
param(
  [switch]$Restart,
  [string]$ExpectedCallsign = "LAB-WIN-01"
)

$ErrorActionPreference = "Stop"
$root = Join-Path $env:APPDATA "WinTAK"
$files = @("Config.xml", "~Config.xml") | ForEach-Object { Join-Path $root $_ } | Where-Object { Test-Path $_ }
if (-not $files) { throw "Config.xml di WinTAK assente." }

$backup = Join-Path $env:LOCALAPPDATA "WayFold\tak-civ-lab\config-backup"
New-Item -ItemType Directory -Force -Path $backup | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
foreach ($path in $files) {
  Copy-Item $path (Join-Path $backup ("{0}-{1}" -f $stamp, (Split-Path $path -Leaf))) -Force
}

if ($Restart) {
  & (Join-Path $PSScriptRoot "stop-lab.ps1")
}

function Restrict-File([string]$path) {
  $lines = [System.IO.File]::ReadAllLines($path)
  $next = foreach ($line in $lines) {
    if ($line -match "<Output ") {
      $line -replace 'enabled="true"', 'enabled="false"'
      continue
    }
    if ($line -match "<Input ") {
      $edited = $line -replace 'uri="udp://127\.0\.0\.1:4242"', 'uri="udp://0:4242"'
      $edited = $edited -replace 'uri="tcp://127\.0\.0\.1:4242"', 'uri="tcp://0:4242"'
      if ($edited -match 'uri="(?:udp|tcp)://0:4242"') {
        $edited -replace 'enabled="false"', 'enabled="true"'
      } else {
        $edited -replace 'enabled="true"', 'enabled="false"'
      }
      continue
    }
    $line
  }
  $utf8 = New-Object System.Text.UTF8Encoding $false
  [System.IO.File]::WriteAllLines($path, $next, $utf8)
  $callsign = (Select-String -Path $path -Pattern "<callsign>([^<]+)</callsign>").Matches.Groups[1].Value
  if ($callsign -ne $ExpectedCallsign) { throw "Callsign atteso $ExpectedCallsign, trovato $callsign in $path" }
  $text = [System.IO.File]::ReadAllText($path)
  if ($text -notmatch 'uri="udp://0:4242"') { throw "Ingresso UDP 4242 assente in $path" }
  if ($text -match 'uri="udp://127\.0\.0\.1:4242"') { throw "Host 127.0.0.1 non è un bind valido per WinTAK in $path" }
  Write-Output "Aggiornato $path"
}

foreach ($path in $files) { Restrict-File $path }

if ($Restart) {
  & (Join-Path $PSScriptRoot "start-lab.ps1")
}
