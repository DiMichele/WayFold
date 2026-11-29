# Writes a TAK data package with a fictional callsign and no server connection.
$ErrorActionPreference = "Stop"
$Cache = Join-Path $env:LOCALAPPDATA "WayFold\tak-civ-lab"
$Work = Join-Path $Cache "profile-src"
$Zip = Join-Path $Cache "wayfold-lab-profile.zip"
if (Test-Path $Work) { Remove-Item -Recurse -Force $Work }
New-Item -ItemType Directory -Force -Path (Join-Path $Work "certs"), (Join-Path $Work "MANIFEST") | Out-Null
@'
<?xml version="1.0" encoding="UTF-8"?>
<preferences>
  <preference version="1" name="com.atakmap.app_preferences">
    <entry key="locationCallsign" class="class java.lang.String">LAB-WIN-01</entry>
    <entry key="locationTeam" class="class java.lang.String">Cyan</entry>
    <entry key="atakRoleType" class="class java.lang.String">Team Member</entry>
  </preference>
</preferences>
'@ | Set-Content -Encoding ascii (Join-Path $Work "certs\config.pref")
@'
<?xml version="1.0" encoding="UTF-8"?>
<MissionPackageManifest version="2">
  <Configuration>
    <Parameter name="uid" value="lab-profile-01"/>
    <Parameter name="name" value="WayFold fictional lab"/>
  </Configuration>
  <Contents>
    <Content ignore="false" zipEntry="certs/config.pref"/>
  </Contents>
</MissionPackageManifest>
'@ | Set-Content -Encoding ascii (Join-Path $Work "MANIFEST\manifest.xml")
if (Test-Path $Zip) { Remove-Item -Force $Zip }
Compress-Archive -Path (Join-Path $Work "*") -DestinationPath $Zip
Write-Output "Profilo: $Zip"
Write-Output "Callsign LAB-WIN-01, nessun server."
