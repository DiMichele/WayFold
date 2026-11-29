# Writes the laboratory report from local facts. It does not contact a TAK server.
$ErrorActionPreference = "Stop"
$Cache = Join-Path $env:LOCALAPPDATA "WayFold\tak-civ-lab"
New-Item -ItemType Directory -Force -Path $Cache | Out-Null
$procs = @(Get-Process -Name "WinTAK" -ErrorAction SilentlyContinue)
$tcp = @(Get-NetTCPConnection -OwningProcess @($procs.Id) -ErrorAction SilentlyContinue | Where-Object { $_.RemotePort -in 8087, 8089, 8443 })
$loop = Get-Content -Raw -Encoding utf8 (Join-Path $Cache "loopback.json") -ErrorAction SilentlyContinue
$sig = Get-Content -Raw -Encoding utf8 (Join-Path $Cache "signature.json") -ErrorAction SilentlyContinue
$lines = @(
  "# Report laboratorio TAK civile",
  "",
  "Generato: $((Get-Date).ToString('o'))",
  "",
  "## Software",
  "",
  $(if ($procs) { "WinTAK in esecuzione: $($procs.Id -join ', ')" } else { "WinTAK-CIV non è in esecuzione e non risulta installato nei percorsi controllati." }),
  "",
  "## Firma installer",
  "",
  $(if ($sig) { $sig } else { "Nessun installer presente nella cache. Verifica Authenticode non eseguita." }),
  "",
  "## Configurazione",
  "",
  "Profilo previsto: $Cache\wayfold-lab-profile.zip",
  "Callsign fittizio LAB-WIN-01. Nessun cot_streams e nessun certificato.",
  "",
  "## Isolamento",
  "",
  $(if ($tcp) { "ATTENZIONE: connessioni TCP verso porte TAK Server." } else { "Nessuna connessione TCP di WinTAK verso 8087, 8089 o 8443." }),
  "",
  "## Eventi sintetici",
  "",
  $(if ($loop) { $loop } else { "Verifica loopback non ancora eseguita." }),
  "",
  "## Operazioni manuali",
  "",
  "1. Accedere a https://tak.gov/products con un account tak.gov / Appgate e scaricare solo WinTAK-CIV.",
  "2. Copiare l'installer in $Cache senza rinominarlo in modo da nascondere CIV.",
  "3. Eseguire verify-package.ps1. Se la firma è valida ma l'editore non è pinnato, confrontare subject e thumbprint con la pagina da cui il file è stato scaricato prima di aggiungere il thumbprint a official-signers.json.",
  "4. Accettare la EULA nella procedura guidata. Lo script non la accetta da solo.",
  "5. Se serve il firewall, eseguire isolate.ps1 da un PowerShell amministratore.",
  "6. In WinTAK importare wayfold-lab-profile.zip dal menu delle connessioni. Il pacchetto non contiene un server.",
  "7. Confermare a video il marker. La mappa può restare vuota perché l'isolamento blocca le tile."
)
$out = Join-Path $Cache "REPORT.md"
$utf8 = New-Object System.Text.UTF8Encoding $false
[System.IO.File]::WriteAllText($out, ($lines -join "`r`n"), $utf8)
Write-Output "Report: $out"
