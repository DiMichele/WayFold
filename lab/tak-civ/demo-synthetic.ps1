# Repeatable laboratory demonstration. One synthetic event, loopback only.
$ErrorActionPreference = "Stop"
$rule = netsh advfirewall firewall show rule name="WayFold-TAK-Lab-Block-Outbound" verbose | Out-String
if ($rule -notmatch "0\.0\.0\.0-126\.255\.255\.255") { throw "Regola firewall di laboratorio assente." }
if ($rule -notmatch "::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff") { throw "La regola non copre IPv6." }
$callsign = (Select-String -Path "$env:APPDATA\WinTAK\Config.xml" -Pattern "<callsign>([^<]+)</callsign>").Matches.Groups[1].Value
if ($callsign -ne "LAB-WIN-01") { throw "Callsign attuale: $callsign" }
node --experimental-strip-types (Join-Path $PSScriptRoot "verify-loopback.mjs") (Join-Path $env:LOCALAPPDATA "WayFold\tak-civ-lab\loopback.json")
if ($LASTEXITCODE -ne 0) { throw "Evento sintetico rifiutato." }
$udp = @"
import dgram from 'node:dgram';
import { syntheticXml } from './apps/wayfold-relay/tak/event.ts';
const xml = syntheticXml();
const buf = Buffer.from(xml);
const s = dgram.createSocket('udp4');
s.bind(0, '127.0.0.1', () => s.send(buf, 4242, '127.0.0.1', () => { console.log('wintak-loopback', buf.length); s.close(); }));
"@
$udp | node --experimental-strip-types --input-type=module
Write-Output "Demo sintetica completata. Callsign $callsign. Nessun indirizzo operativo."
