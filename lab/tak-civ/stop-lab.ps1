$ErrorActionPreference = "Stop"
$procs = Get-Process -Name "WinTAK" -ErrorAction SilentlyContinue
if (-not $procs) {
  Write-Output "WinTAK non è in esecuzione."
  exit 0
}
$procs | Stop-Process
Write-Output "WinTAK arrestato."
