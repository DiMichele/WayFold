# Prepares the local civilian TAK lab outside the WayFold repository.
$ErrorActionPreference = "Stop"
$Cache = Join-Path $env:LOCALAPPDATA "WayFold\tak-civ-lab"
New-Item -ItemType Directory -Force -Path $Cache | Out-Null
$os = Get-CimInstance Win32_OperatingSystem
$arch = $env:PROCESSOR_ARCHITECTURE
$report = [ordered]@{
  at = (Get-Date).ToString("o")
  caption = $os.Caption
  arch = $arch
  build = $os.BuildNumber
  cache = $Cache
  cacheInsideRepo = $Cache.StartsWith((Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path)
  winTakInstalled = [bool](Get-Command "WinTAK.exe" -ErrorAction SilentlyContinue)
}
$report | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $Cache "preflight.json")
Write-Output "Cache: $Cache"
Write-Output "OS: $($os.Caption) $($os.BuildNumber) $arch"
if ($arch -notmatch "64") { throw "WinTAK-CIV richiede Windows 64 bit." }
if ($report.cacheInsideRepo) { throw "La cache non deve stare nel repository." }
Write-Output "Preflight ok"
