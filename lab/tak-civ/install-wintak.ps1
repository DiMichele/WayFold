# Installs WinTAK-CIV only after verify-package.ps1 accepts the Authenticode publisher.
param([switch]$IAcceptOfficialEula)
$ErrorActionPreference = "Stop"
& (Join-Path $PSScriptRoot "verify-package.ps1")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$Cache = Join-Path $env:LOCALAPPDATA "WayFold\tak-civ-lab"
$file = Get-ChildItem -Path $Cache -File | Where-Object { $_.Name -match 'WinTAK' -and $_.Name -match 'CIV' -and $_.Extension -match '^\.(exe|msi)$' } | Select-Object -First 1
if (-not $PSBoundParameters.ContainsKey("IAcceptOfficialEula") -and -not $IAcceptOfficialEula) {
  Write-Output "MANUAL: aprire $($file.FullName) e accettare la licenza ufficiale nella procedura guidata."
  Write-Output "Lo script non accetta la EULA al posto dell'operatore."
  exit 5
}
Write-Output "L'installer ufficiale non documenta in questo laboratorio uno switch silenzioso. Avvio la procedura guidata."
Start-Process -FilePath $file.FullName
exit 5
