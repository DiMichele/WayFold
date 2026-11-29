$ErrorActionPreference = "Stop"
$candidates = @(
  "${env:ProgramFiles}\WinTAK\WinTAK.exe",
  "${env:ProgramFiles}\WinTAK-CIV\WinTAK.exe",
  "$env:LOCALAPPDATA\Programs\WinTAK\WinTAK.exe"
)
$exe = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $exe) {
  Write-Output "MISSING: WinTAK-CIV non è installato. Nessun processo avviato."
  exit 2
}
$sig = Get-AuthenticodeSignature -FilePath $exe
if ($sig.Status -ne "Valid") { throw "Eseguibile installato senza firma Authenticode valida." }
Start-Process -FilePath $exe
Write-Output "Avviato: $exe"
