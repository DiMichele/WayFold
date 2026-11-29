# Shows the synthetic Mono QR set already produced. Does not regenerate it and does not inject CoT.
$ErrorActionPreference = "Stop"
$dir = Join-Path $env:LOCALAPPDATA "WayFold\tak-civ-lab\optical-demo"
$reportPath = Join-Path $dir "report.json"
if (-not (Test-Path $reportPath)) {
  throw "Manca il pacchetto già generato. Eseguire una sola volta: node --experimental-strip-types demo-optical.mjs"
}
$report = Get-Content -Raw -Path $reportPath | ConvertFrom-Json
if ($report.transport -ne "optical-diode" -or $report.profile -ne "mono") {
  throw "Il pacchetto non è il Diodo Mono."
}
$expected = @{
  "lab-marker-01" = @{ type = "b-m-p"; lat = 0.1; lon = 0.1; hae = 0; ce = 9999999; le = 9999999 }
  "lab-marker-02" = @{ type = "b-m-p"; lat = 0.101; lon = 0.1; hae = 12.5; ce = 3.25; le = 4 }
  "lab-marker-03" = @{ type = "a-n-G"; lat = 0.1; lon = 0.101; hae = -5.5; ce = 8; le = 1.5 }
}
if ($report.markers.Count -ne 3) { throw "Il pacchetto non contiene i tre marker." }
foreach ($marker in $report.markers) {
  $want = $expected[$marker.uid]
  if (-not $want) { throw "Uid non previsto: $($marker.uid)" }
  if ($marker.type -ne $want.type) { throw "$($marker.uid) tipo $($marker.type)" }
  if ([double]$marker.lat -ne [double]$want.lat -or [double]$marker.lon -ne [double]$want.lon) {
    throw "$($marker.uid) coordinate diverse dal fixture."
  }
  if ([double]$marker.hae -ne [double]$want.hae -or [double]$marker.ce -ne [double]$want.ce -or [double]$marker.le -ne [double]$want.le) {
    throw "$($marker.uid) attributi geografici diversi dal fixture."
  }
  if ([int]$marker.replyFrames -ne 0) { throw "$($marker.uid) ha frame di ritorno." }
  if ($marker.physicalCamera) { throw "$($marker.uid) è marcato come prova fisica." }
  $png = Join-Path $dir "$($marker.uid).png"
  if (-not (Test-Path $png)) { throw "PNG assente: $png" }
  $expected.Remove($marker.uid)
}
if ($expected.Count -ne 0) { throw "Mancano marker nel report." }
Write-Output "Dimostrazione pronta, senza nuova generazione."
Write-Output "Profilo Mono. Tre PNG in $dir"
Get-ChildItem $dir -Filter "lab-marker-0*.png" | ForEach-Object { Write-Output ("  {0}  {1} byte" -f $_.Name, $_.Length) }
Write-Output "Sul secondo dispositivo: aprire WayFold in ricezione sul Diodo, profilo Mono, e inquadrare questi simboli. Questo script non apre la fotocamera."
