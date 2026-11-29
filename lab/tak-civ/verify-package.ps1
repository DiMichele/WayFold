# Refuses an installer unless Authenticode is valid AND the publisher thumbprint is pinned.
$ErrorActionPreference = "Stop"
$Cache = Join-Path $env:LOCALAPPDATA "WayFold\tak-civ-lab"
$Pins = Get-Content -Raw (Join-Path $PSScriptRoot "official-signers.json") | ConvertFrom-Json
$files = @(Get-ChildItem -Path $Cache -File -ErrorAction SilentlyContinue | Where-Object {
  $_.Extension -match '^\.(exe|msi)$' -and $_.Name -match 'WinTAK' -and $_.Name -match 'CIV'
})
if ($files.Count -ne 1) {
  Write-Output "MISSING: mettere un solo installer WinTAK-CIV in $Cache"
  exit 2
}
$file = $files[0]
if ($file.Name -match 'MIL|GOV|TAKX') { throw "Rifiutato: il nome non è una build CIV." }
$sig = Get-AuthenticodeSignature -FilePath $file.FullName
$hash = (Get-FileHash -Algorithm SHA256 -Path $file.FullName).Hash
$subject = $sig.SignerCertificate.Subject
$thumb = $sig.SignerCertificate.Thumbprint
$info = [ordered]@{
  file = $file.Name
  sha256 = $hash
  status = [string]$sig.Status
  subject = $subject
  thumbprint = $thumb
  pinned = $false
}
if ($sig.Status -ne "Valid") {
  $info | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $Cache "signature.json")
  Write-Output "SIGNATURE: $($sig.Status). Installazione rifiutata."
  exit 3
}
$allowed = @($Pins.publishers)
if ($allowed -notcontains $thumb) {
  $info | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $Cache "signature.json")
  Write-Output "PUBLISHER_UNPINNED: $subject"
  Write-Output "Thumbprint: $thumb"
  Write-Output "La firma è valida ma l'editore non è nell'elenco ufficiale del laboratorio. Installazione rifiutata."
  exit 4
}
$info.pinned = $true
$info | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $Cache "signature.json")
Write-Output "Firma pinning ok: $subject"
exit 0
