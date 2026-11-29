# Prompt per Cursor sul secondo PC

Copia il testo sotto in una chat nuova di Cursor, con la cartella del repository WayFold aperta.

---

Sei nel repository WayFold sul secondo computer del laboratorio civile. Lavora in italiano. Non copiare configurazioni, certificati o callsign dal primo PC.

Obiettivo: predisporre l'ambiente B per prove ottiche con soli dati sintetici.

Identità di questo computer, e solo queste:

- WinTAK-CIV: callsign `LAB-WIN-02`
- ATAK-CIV: callsign `LAB-ATAK-02`

Non usare `LAB-WIN-01` né `LAB-ATAK-01`. Non importare `%APPDATA%\WinTAK` da un altro PC. Non creare un TAK Server. Non copiare file `.p12`, `.pfx`, `.pem` o certificati.

## Codice

1. Verifica di essere sul branch `feat/tak-cot-lab` aggiornato rispetto a `origin`.
2. Se il branch non c'è in locale: `git fetch origin feat/tak-cot-lab` e `git checkout feat/tak-cot-lab`.
3. Non fare merge su `main` e non fare deploy.

## WinTAK-CIV

1. L'operatore scarica di nuovo l'installer da https://tak.gov/products/wintak-civ con l'account di questo PC. Non riutilizzare l'installer del primo PC se non è lo stesso file ufficiale già verificato.
2. Copia l'installer in `%LOCALAPPDATA%\WayFold\tak-civ-lab` senza rinominarlo in modo da nascondere `CIV`.
3. Esegui `lab/tak-civ/verify-package.ps1`. Accetta solo una firma Authenticode valida il cui thumbprint è in `lab/tak-civ/official-signers.json`.
4. Esegui `lab/tak-civ/install-wintak.ps1`. La EULA si accetta nella procedura guidata, non dallo script. Se lo script esce con codice 5, è il passo manuale atteso.
5. Al primo avvio imposta il callsign `LAB-WIN-02`.
6. Con WinTAK chiuso, esegui `lab/tak-civ/restrict-listeners.ps1 -Restart -ExpectedCallsign LAB-WIN-02`.
7. Da PowerShell amministratore esegui `lab/tak-civ/isolate.ps1`. Non aprire la porta 4242 verso la LAN oltre quanto il firewall di laboratorio già blocca.

## Profilo del telefono

1. Esegui:

```powershell
powershell -ExecutionPolicy Bypass -File lab/tak-civ/provision-second-pc.ps1 -WinCallsign LAB-WIN-02 -AtakCallsign LAB-ATAK-02 -OutputDir "$env:LOCALAPPDATA\WayFold\second-pc-lab"
```

Lo script rifiuta i callsign del primo ambiente e non legge la configurazione WinTAK di questo PC se la destinazione è una cartella nuova.

2. Collega un telefono diverso da quello già chiamato `LAB-ATAK-01`. Installa solo ATAK-CIV dal Play Store. Non installare ATAK o ATAK-GOV.
3. Attiva il debug USB e accetta la richiesta sul telefono.
4. Se manca `adb.exe`, scarica i platform-tools ufficiali in `%LOCALAPPDATA%\WayFold\tak-civ-lab\platform-tools`.
5. Esegui `lab/tak-civ/prepare-atak.ps1 -Callsign LAB-ATAK-02`. Se WinTAK è `LAB-WIN-02` e il callsign richiesto è `LAB-ATAK-01`, lo script deve fermarsi.
6. Importa in ATAK solo `atak-lab-profile.zip` prodotto sopra. Non importarlo in WinTAK.

## Prova ottica, solo dopo il provisioning

Non dichiarare superato un attraversamento che la fotocamera non ha fatto.

1. Sul PC TX apri https://transfer.wayfold.xyz/#diode solo dopo che `publish-tak-lab.sh` è stato eseguito. Ruolo TX, profilo Mono, scheda TAK. Prima di quello script il sito è ancora la release del 2026-11-28, senza il simulatore.
2. Avvia la simulazione. I marker sono `lab-sim-01` e `lab-sim-02`, fittizi. Non leggere il GPS del telefono.
3. Sul dispositivo RX apri la stessa pagina, ruolo RX, e inquadra il QR.
4. Controlla che i contatori distinguano accodati, nel QR e ricostruiti. Il TX non mostra una conferma di ricezione.
5. I tipi restano `b-m-p`, `a-f-G`, `a-n-G`. Non allargare l'allowlist.

## Fuori ambito

Non usare Optical Network, WFL1, il mux `cot` o un tunnel IP per portare questi eventi. Non disattivare il firewall di laboratorio per far scaricare mappe a WinTAK.
