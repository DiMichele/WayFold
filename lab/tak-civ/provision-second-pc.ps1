# Builds a fresh civilian lab profile for another PC.
# It does not read this PC's WinTAK config, certificates, or callsigns.
param(
  [Parameter(Mandatory = $true)][string]$WinCallsign,
  [Parameter(Mandatory = $true)][string]$AtakCallsign,
  [Parameter(Mandatory = $true)][string]$OutputDir
)
$ErrorActionPreference = "Stop"
foreach ($name in @($WinCallsign, $AtakCallsign)) {
  if ($name -notmatch '^LAB-[A-Z0-9-]{1,32}$') { throw "Identità non di laboratorio: $name" }
}
if ($WinCallsign -eq "LAB-WIN-01" -or $AtakCallsign -eq "LAB-ATAK-01") {
  throw "Questo script non copia le identità del primo ambiente."
}
if ($WinCallsign -eq $AtakCallsign) { throw "WinTAK e ATAK devono avere callsign distinti." }

$resolved = [IO.Path]::GetFullPath($OutputDir)
$forbidden = @(
  [IO.Path]::GetFullPath((Join-Path $env:APPDATA "WinTAK")),
  [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA "WayFold\tak-civ-lab"))
)
foreach ($path in $forbidden) {
  if ($resolved.StartsWith($path, [StringComparison]::OrdinalIgnoreCase)) {
    throw "La destinazione non può essere la configurazione o la cache del primo PC."
  }
}
if (Test-Path $resolved) { throw "La destinazione esiste già: $resolved" }
New-Item -ItemType Directory -Force -Path $resolved | Out-Null

$work = Join-Path $resolved "profile-src"
New-Item -ItemType Directory -Force -Path (Join-Path $work "profile") | Out-Null
$pref = @"
<?xml version="1.0" encoding="UTF-8"?>
<preferences>
  <preference version="1" name="com.atakmap.app_preferences">
    <entry key="locationCallsign" class="class java.lang.String">$AtakCallsign</entry>
    <entry key="locationTeam" class="class java.lang.String">Cyan</entry>
    <entry key="atakRoleType" class="class java.lang.String">Team Member</entry>
  </preference>
</preferences>
"@
Set-Content -Encoding ascii -Path (Join-Path $work "profile\config.pref") -Value $pref
$manifest = @"
<?xml version="1.0" encoding="UTF-8"?>
<MissionPackageManifest version="2">
  <Configuration>
    <Parameter name="uid" value="lab-profile-second"/>
    <Parameter name="name" value="WayFold fictional lab"/>
  </Configuration>
  <Contents>
    <Content ignore="false" zipEntry="profile/config.pref"/>
  </Contents>
</MissionPackageManifest>
"@
New-Item -ItemType Directory -Force -Path (Join-Path $work "MANIFEST") | Out-Null
Set-Content -Encoding ascii -Path (Join-Path $work "MANIFEST\manifest.xml") -Value $manifest
$zip = Join-Path $resolved "atak-lab-profile.zip"
Compress-Archive -Path (Join-Path $work "*") -DestinationPath $zip
$bad = Get-ChildItem $work -Recurse -File | Where-Object { $_.Extension -match '^\.(p12|pfx|pem|crt|cer|key|jks)$' }
if ($bad) { throw "Il profilo contiene materiale crittografico." }

$steps = @"
Secondo PC, ambiente civile nuovo. Non copiare da questo computer:
- %APPDATA%\WinTAK
- certificati, file .p12 e preferenze già compilate
- i callsign LAB-WIN-01 e LAB-ATAK-01

Sul secondo PC:
1. Scaricare di nuovo WinTAK-CIV da https://tak.gov/products/wintak-civ con l'account di quel PC.
2. Verificare Authenticode con lab/tak-civ/verify-package.ps1. Il pin in official-signers.json è il firmatario pubblico del prodotto, non un certificato di questo PC.
3. Installare accettando la EULA nella procedura guidata. Lo script non la accetta.
4. Impostare il callsign WinTAK a $WinCallsign. Non importare il profilo del primo PC.
5. Eseguire isolate.ps1 da un PowerShell amministratore e restrict-listeners.ps1 -ExpectedCallsign $WinCallsign.
6. Collegare un altro telefono con ATAK-CIV e importare solo su quel telefono atak-lab-profile.zip. Il callsign nel file è $AtakCallsign. Non importarlo in WinTAK.
7. Non riutilizzare il telefono già chiamato LAB-ATAK-01.
"@
Set-Content -Encoding utf8 -Path (Join-Path $resolved "PROCEDURA.txt") -Value $steps
Write-Output "Profilo nuovo: $zip"
Write-Output "WinTAK=$WinCallsign ATAK=$AtakCallsign"
Write-Output "Nessun certificato e nessuna identità del primo PC."
