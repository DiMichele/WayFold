# Unidirectional CoT Gateway — consolidamento del 2026-11-29

Le prove già chiuse non sono state ripetute: firma di WinTAK-CIV, callsign persistito prima di questa modifica, i tre marker `lab-marker-01/02/03` sulla mappa, e il giro in memoria della busta senza QR. Qui sotto ci sono solo i controlli nuovi e le misure rese necessarie dalle modifiche.

Allowlist invariata: `b-m-p`, `a-f-G`, `a-n-G`. Nessuna VPN aperta da questa sessione, nessun dato operativo, nessun deploy. Profilo del Diodo: Mono.

## In memoria

Eseguiti in `apps/wayfold-relay` con `npm test` sui tre file TAK e con `tsc --noEmit`. 11 pass, typecheck pulito.

- `hae`, `ce` e `le`, se presenti, restano sull'evento e nella rieserializzazione. `12.5`, `3.25` e `4` sopravvivono anche ai byte originali della busta `application/x-wf-cot`.
- Un punto senza quei tre attributi li lascia assenti. Il generatore di default continua a emettere `hae="0" ce="9999999" le="9999999"`.
- Rifiuti aggiunti ai fixture: tipo figlio `a-f-G-U-C`, attributo `course`, `hae` non numerico, `ce` oltre il limite, longitudine 181, XML troncato, uid duplicato, attributo extra sull'evento, commento, CDATA, `how` non ammesso, batteria 140, testo protobuf, documento vuoto, UTF-8 non valido.
- Una busta DCMN ben formata che contiene un evento `a-h-G` viene scartata dal ricevitore. `acceptedIn` resta 0.
- `opensIpSocket("cot")` resta falso. Il helper `crossCotOnMonoQr` ricostruisce un marker da un QR Mono (ECC L, maschera 4, 1850 byte, 145 moduli, un blocco fountain) e restituisce `replyFrames: 0`.
- Tre test nuovi in `tests/tak-boundary.test.mjs`, senza rieseguire i file già verdi: i sorgenti del Diodo e di `tak/` non importano `net/` e non chiamano `sendCot`; il click TAK del Diodo ritorna su `queueCotEvent` prima del callback del mux; il ramo CoT di `rx-controller.ts` accetta solo in ingresso e non contiene invii; `diode-adapter.ts` esporta solo `packCotEnvelope` e `readCotEnvelope`. Il mux bidirezionale resta in `net/controller.ts`, che è l'unico chiamante di `sendCot`.

## Locali, su questo PC

### Isolamento

`restrict-listeners.ps1` ha spento le uscite CoT e tutti gli ingressi tranne `udp://0:4242` e `tcp://0:4242`. Il callsign in `Config.xml` è rimasto `LAB-WIN-01`. Dopo il riavvio di WinTAK non ci sono socket sui gruppi multicast. Il tentativo `udp://127.0.0.1:4242` è stato annullato: il log di WinTAK registra `mcast membership join for 127.0.0.1` con errore 10049 e la porta UDP non si apre. In questa versione l'host dell'URI non è l'indirizzo di bind.

Socket osservati del processo WinTAK:

- `TCP 0.0.0.0:4242` e `UDP 0.0.0.0:4242` in ascolto
- `TCP 0.0.0.0:8443` in ascolto, il proxy HTTPS locale scritto nel log
- TCP stabilite solo fra `127.0.0.1` e `127.0.0.1`

`probe-ingress.mjs` ha inviato due eventi nuovi, non i tre marker già verificati:

- `lab-loopback-01` verso `127.0.0.1:4242` è nel `NotificationLog.xml`
- `lab-inbound-01` verso `192.168.56.1` (Ethernet 3) e `10.138.116.209` (Wi-Fi, DHCP già presente) è anch'esso nel registro

Il datagramma è partito da questo stesso PC. Dimostra che il socket su tutte le interfacce accetta un pacchetto indirizzato a quegli IP locali. Non è un pacchetto partito da un'altra macchina.

Regole firewall dopo l'elevazione, lette da `check-firewall.mjs` con esito 0. Il controllo è sul testo delle regole, non su un pacchetto partito da un altro host.

| regola | direzione | azione | programma | profilo |
|---|---|---|---|---|
| WayFold-TAK-Lab-Block-Outbound | Out | Blocca | WinTAK.exe | Any |
| WayFold-TAK-Lab-Block-Inbound | In | Blocca | WinTAK.exe | Any |
| WinTAK | In | Consenti | stock | Private |

Entrambe le regole di laboratorio usano gli stessi intervalli. Per IPv4 il blocco include `8.8.8.8`, `192.168.1.59`, `10.1.2.3`, `224.10.10.1` e `239.2.3.1`, ed esclude `127.0.0.1` e `127.255.255.255`. Per IPv6 include `2001:4860:4860::8888` e `fe80::1`, ed esclude `::1`. Non c'è un socket CoT su `[::]:4242`: la parte IPv6 è verificata solo come intervallo della regola.

Limite della prova locale: dopo il blocco, `probe-after-block.mjs` ha consegnato `lab-fw-loop-01` a `127.0.0.1:4242` e anche `lab-fw-lan-01` agli indirizzi già presenti `192.168.56.1` e `10.138.116.209`. I datagrammi sono partiti da questo PC. Il firewall di Windows non ha impedito questa consegna interna. La regola in ingresso non è quindi dimostrata contro un altro host. La allow stock `WinTAK` è ancora presente; per il traffico che il firewall valuta, il blocco ha precedenza sull'allow, ma questo non è stato osservato dall'esterno.

`NotificationLog.xml`, per `lab-loopback-01` e `lab-inbound-01`, conserva uid, tipo, callsign e X/Y. Non conserva `hae`, `ce` e `le`. Quei tre valori sono nel gateway e nel QR, non in questo registro.

### Attributi e QR

`demo-optical.mjs` ha fatto attraversare tre marker fittizi da busta, fountain e QR, con decode ZXing locale. Nessuna fotocamera.

| uid | type | lat | lon | hae | ce | le |
|---|---|---|---|---|---|---|
| lab-marker-01 | b-m-p | 0.1 | 0.1 | 0 | 9999999 | 9999999 |
| lab-marker-02 | b-m-p | 0.101 | 0.1 | 12.5 | 3.25 | 4 |
| lab-marker-03 | a-n-G | 0.1 | 0.101 | -5.5 | 8 | 1.5 |

I PNG sono in `%LOCALAPPDATA%\WayFold\tak-civ-lab\optical-demo\`. Profilo Mono, `replyFrames` 0 per ciascuno. Questo è un decode del simbolo in processo, non un attraversamento ottico.

`demo-repeatable.ps1` ha riletto quel pacchetto senza rigenerarlo e senza iniettare CoT. I tre PNG ci sono: `lab-marker-01.png` 25595 byte, `lab-marker-02.png` 25249 byte, `lab-marker-03.png` 25389 byte. Il passo sulla fotocamera di un secondo dispositivo non è stato eseguito.

### Interfaccia TAK Laboratory

Chrome headless, `lab/tak-civ/check-ui.mjs`, pagina `https://127.0.0.1:5173/#diode`. Il server di sviluppo ascoltava solo sul loopback ed è stato chiuso dopo la prova.

- Scheda TAK del Diodo visibile dopo il click
- Campo tipi: `b-m-p, a-f-G, a-n-G`
- Selezione colore: `mono`
- «Invia evento sintetico» ha accodato `lab-marker-01`, 359 byte, log `ok out accepted lab-marker-01`, scartati 0
- Il pannello TAK di Optical Network è rimasto nascosto. La fotocamera non è stata aperta.

## Fisici

Nessuno. Non c'è stata una fotocamera, né un secondo WinTAK, né un client ATAK, né un pacchetto CoT partito da un altro host.

## Canale di ritorno

- In memoria: i tre test di `tak-boundary.test.mjs` escludono una risposta del Diodo e un legame del suo modulo TAK con `sendCot`. L'assenza di ACK nel fountain resta una proprietà del protocollo, non la certificazione del PC.
- Locale: le uscite CoT di WinTAK sono disabilitate e Optical Network non è stato avviato. Il blocco in uscita copre gli indirizzi non di loopback nel testo della regola. Il blocco in ingresso è installato, ma un invio dallo stesso PC verso i propri indirizzi IPv4 arriva comunque a WinTAK.
- Fisico: nessun altro host ha provato a parlare con questo PC, e nessun frame è tornato indietro per via ottica.

## Componenti mancanti

Questi pezzi non sono stati eseguiti e non sono funzionanti.

- Diagnostica del bridge. Nel codice non esistono le porte `4243`, `4244` e `4245`. Non c'è un mirror per Wireshark del flusso intercettato, di quello accodato sul Diodo e di quello iniettato. Va costruita su questo PC; finché non c'è, non va descritta come disponibile.
- Attraversamento ottico con fotocamera.
- Pacchetto CoT partito da un altro host, prima e dopo il blocco in ingresso.
- Scambio CoT fra questo ATAK-CIV e WinTAK, un secondo WinTAK e la replica fra due reti.

## Primo ambiente civile, telefono USB

WinTAK-CIV resta 5.8.0.150, firma Authenticode valida, callsign `LAB-WIN-01`. Non è stato modificato.

Il Pixel 9 è collegato in USB come `Pixel 9`, seriale `45300DLAQ00449`. Dopo il consenso al debug la porta è `USB\VID_18D1&PID_4EE2` e ADB lo vede come `tokay` / `Pixel_9`. I platform-tools ufficiali restano in `%LOCALAPPDATA%\WayFold\tak-civ-lab\platform-tools`, ADB 1.0.41 versione 37.0.3-16887417.

ATAK installato: solo `com.atakmap.app.civ`, versione `5.6.0.12` (9c9a5897) dal Play Store, `targetSdk` 35. I pacchetti non CIV non sono presenti. WinTAK-CIV è `5.8.0.150`: stessa famiglia civile 5.x, minor diversa. Non è stato eseguito uno scambio CoT fra i due. Il gateway continua a rifiutare `a-f-G-U-C` e il protobuf `0xbf`, quindi la posizione tipica di ATAK non passa dall'allowlist attuale.

Il callsign attivo, riletto nel campo e nel riquadro sulla mappa, è `LAB-ATAK-01`. Quello precedente del telefono era `HERMA` ed è stato sostituito. Non è stato aggiunto un TAK Server: l'elenco connessioni è vuoto. Non sono stati copiati certificati. Il telefono mostra come IP primario `100.78.21.168`; questo laboratorio non ha creato né usato quel indirizzo. Il firewall di WinTAK non è stato aperto verso il telefono.

La procedura per un secondo PC è `provision-second-pc.ps1`. Rifiuta `LAB-WIN-01` e `LAB-ATAK-01`, non legge la configurazione di questo WinTAK e non inserisce certificati. Un modello di prova, non installato, è in `%LOCALAPPDATA%\WayFold\second-pc-template` con callsign `LAB-WIN-02` e `LAB-ATAK-02`.

## Interventi che richiedono presenza

L'approvazione UAC è già stata data: le due regole di laboratorio risultano attive. Non serve un'altra elevazione per lo stato attuale.

Il debug USB del Pixel 9 è stato autorizzato e il callsign `LAB-ATAK-01` è attivo.

Resta da fare di persona, su un secondo dispositivo: inquadrare i PNG Mono, inviare un UDP alla porta 4242 di questo PC da un altro host, e installare il secondo WinTAK con la procedura nuova.

## Simulatore e diagnostica, 2026-11-29

Sul branch `feat/tak-cot-lab` la scheda TAK del Diodo ora genera più marker fittizi, li sposta e li accoda. L'allowlist resta `b-m-p`, `a-f-G`, `a-n-G`: il campo tipi è in sola lettura e un tipo extra digitato non entra nella lista. Il GPS del telefono non è letto.

I contatori separano generati, validati, accodati, dipinti nel QR e ricostruiti dal RX. La velocità compare solo sul RX, dopo un evento ricostruito, e non è una conferma verso il TX.

`npm test` in `apps/wayfold-relay`: 151 pass, 0 fail. `npm run typecheck` pulito. `npm run build` produce `dist/` e il service worker `wayfold-relay-precache-73728acbd435`. Quel pacchetto non contiene `lab/`, installer, certificati né il seriale del telefono.

Pubblicato il 2026-11-29 come `/var/www/transfer/releases/20261129205657`. Il symlink `current` punta lì. La release precedente, usabile per il rollback, è `/var/www/transfer/releases/20261128103501`. Da Windows le pagine `/`, `/send/` e `/receive/` di transfer.wayfold.xyz rispondono 200, `sw.js` ha `Cache-Control: no-cache` e il precache `wayfold-relay-precache-73728acbd435`, e il bundle `main-CJw8SqPL.js` contiene `lab-sim-01`. `https://wayfold.xyz/` risponde 302 e atterra su `/login` con 200.

Non è stato eseguito un attraversamento ottico con fotocamera, né il provisioning fisico del secondo PC. Il prompt per quell'agente è `lab/tak-civ/second-pc-prompt.md`.
