# Reads ATAK-CIV on the USB phone and stages a certificate-free lab preference.
# Does not set a TAK server and does not read or write certificates.
param(
  [string]$Callsign = "LAB-ATAK-01"
)
$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $false
if ($Callsign -notmatch '^LAB-[A-Z0-9-]{1,32}$') { throw "Callsign non di laboratorio: $Callsign" }

$adbExe = Join-Path $env:LOCALAPPDATA "WayFold\tak-civ-lab\platform-tools\adb.exe"
if (-not (Test-Path $adbExe)) { throw "ADB assente. Manca platform-tools in $env:LOCALAPPDATA\WayFold\tak-civ-lab." }

$winExe = "${env:ProgramFiles}\WinTAK\WinTAK.exe"
if (-not (Test-Path $winExe)) { throw "WinTAK-CIV non è installato." }
$winVersion = (Get-Item $winExe).VersionInfo.FileVersion
$winCall = (Select-String -Path "$env:APPDATA\WinTAK\Config.xml" -Pattern "<callsign>([^<]+)</callsign>").Matches.Groups[1].Value
if ($winCall -eq "LAB-WIN-02" -and $Callsign -eq "LAB-ATAK-01") {
  throw "Il secondo WinTAK non può ricevere il callsign del primo telefono."
}
if ($winCall -eq "LAB-WIN-01" -and $Callsign -eq "LAB-ATAK-02") {
  throw "Il primo WinTAK non può ricevere il callsign del secondo telefono."
}

& $adbExe start-server | Out-Null
$rows = @(& $adbExe devices -l | Select-Object -Skip 1 | Where-Object { $_.Trim() })
$phones = @($rows | Where-Object { $_ -match "\sdevice\s" -and $_ -match "model:" -and $_ -notmatch "^emulator-" })
if ($rows -match "unauthorized") {
  Write-Output "MANUAL: sul Pixel, nella richiesta USB debugging, toccare Consenti."
  exit 5
}
if ($phones.Count -eq 0) {
  Write-Output "MANUAL: ADB non vede un telefono autorizzato. Attivare Debug USB e toccare Consenti."
  exit 5
}
if ($phones.Count -ne 1) { throw "Serve un solo telefono autorizzato." }
$serial = ($phones[0] -split "\s+")[0]

function Invoke-Adb {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$AdbArgs)
  & $adbExe -s $serial @AdbArgs
}
function Package-Present([string]$name) {
  $path = Invoke-Adb shell pm path $name
  return [bool]($path -match "package:")
}
if (Package-Present "com.atakmap.app") { throw "Trovato ATAK non CIV. Nessuna configurazione applicata." }
if (Package-Present "com.atakmap.app.gov") { throw "Trovato ATAK-GOV. Nessuna configurazione applicata." }
if (-not (Package-Present "com.atakmap.app.civ")) {
  Write-Output "ATAK-CIV assente sul telefono. Nessuna configurazione applicata."
  exit 2
}

$dump = Invoke-Adb shell dumpsys package com.atakmap.app.civ
$versionLine = @($dump | Select-String "versionName=") | Select-Object -First 1
if (-not $versionLine -or $versionLine.ToString() -notmatch "versionName=([0-9][^ ]*)") { throw "Versione ATAK-CIV illeggibile." }
$atakVersion = $Matches[1]
$winMajor = [int]($winVersion.Split(".")[0])
$atakMajor = [int]($atakVersion.Split(".")[0])
$generation = if ($winMajor -eq $atakMajor) { "same-major" } else { "different-major" }

$stage = Join-Path $env:LOCALAPPDATA "WayFold\tak-civ-lab\atak-stage"
New-Item -ItemType Directory -Force -Path $stage | Out-Null
$pref = Join-Path $stage "config.pref"
@"
<?xml version="1.0" encoding="UTF-8"?>
<preferences>
  <preference version="1" name="com.atakmap.app_preferences">
    <entry key="locationCallsign" class="class java.lang.String">$Callsign</entry>
    <entry key="locationTeam" class="class java.lang.String">Cyan</entry>
    <entry key="atakRoleType" class="class java.lang.String">Team Member</entry>
  </preference>
</preferences>
"@ | Set-Content -Encoding ascii $pref
Invoke-Adb push $pref "/sdcard/Download/wayfold-lab-config.pref" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Copia della preferenza sul telefono non riuscita." }

$applied = $false
$read = Invoke-Adb shell "run-as com.atakmap.app.civ cat shared_prefs/com.atakmap.app_preferences.xml" 2>&1 | Out-String
if ($read -match "<string name=`"locationCallsign`">$([regex]::Escape($Callsign))</string>") { $applied = $true }

$result = [ordered]@{
  serial = $serial
  winTak = $winVersion
  winCallsign = $winCall
  atakPackage = "com.atakmap.app.civ"
  atakVersion = $atakVersion
  generation = $generation
  stagedCallsign = $Callsign
  callsignApplied = $applied
  serverConfigured = $false
  certificatesCopied = $false
}
$result | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $stage "prepare-atak.json")
$result.GetEnumerator() | ForEach-Object { Write-Output ("{0}={1}" -f $_.Key, $_.Value) }
if (-not $applied) {
  Write-Output "MANUAL: in ATAK-CIV importare Download/wayfold-lab-config.pref. Il callsign non è ancora quello attivo."
  exit 5
}
