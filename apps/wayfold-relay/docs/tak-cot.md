# TAK Laboratory

Trasporto di marker e posizioni CoT in Diodo (unidirezionale) o in Rete > CoT (bidirezionale). Il Diodo non usa un tunnel IP, il mux `cot` o un canale di ritorno.

## Decisioni

- Il ponte multicast accetta CoT XML e TAK Protobuf Mesh v1, che converte in CoT XML. Il trasporto ottico resta XML, un evento per messaggio, al massimo 4096 byte.
- Il ponte rimuove le istruzioni di elaborazione XML opzionali prima di inoltrare il CoT. Le DTD e le dichiarazioni XML fuori posto restano escluse.
- Passano gli eventi live di posizione, marker e simboli, con il loro uid, callsign e dettaglio. Il tipo `a-h` non è più scartato. La durata non ha un tetto: un marker con `stale` a 365 giorni passa. Si scarta solo uno `stale` già nel passato, o precedente a `time`. Il dettaglio del marker resta nel messaggio: `status readiness`, icona, più `link`, `precisionlocation` con `???` e `_flow-tags_`.
- Il Diodo trasporta l'evento in una busta esistente con tipo `application/x-wf-cot`. Il ricevitore valida di nuovo.
- Sul PC che trasmette, `tak/cot-sink.mjs` legge il multicast CoT e l'ingresso locale UDP `127.0.0.1:4246`. Entrambe le sorgenti passano la stessa validazione e alimentano la pagina su `/live`. Sul PC che riceve, lo stesso processo consegna il CoT a `127.0.0.1:4242`.
- NFFI 1.4 usa la scheda accanto e `tak/nffi-sink.mjs`. L'ingresso è TCP o UDP `127.0.0.1:5527`; la consegna è TCP `127.0.0.1:5528`. Un messaggio con più track viene diviso, una track per QR. Non viene tradotto in CoT.
- La scheda TAK del Diodo può ancora muovere fino a quattro marker fittizi. Non sono più l'unico traffico.
- Il ponte, con il gateway attivo, ammette solo lo stream `cot` e chiude navigazione e socket di uscita di quella sessione.
- Il Diodo non aggiunge cifratura. Il ponte riusa la sessione ottica già cifrata.
- WinTAK-CIV si installa solo da un file con firma Authenticode valida e thumbprint presente in `lab/tak-civ/official-signers.json`. Nome e SHA-256 non bastano.

## ATAK → VPN → WinTAK1 → WayFold → WinTAK2

Se ATAK arriva a WinTAK1 tramite un adattatore CoT locale, configura l'adattatore
per consegnare a WinTAK come prima e inviare anche una copia di ogni evento
CoT XML in ingresso a UDP `127.0.0.1:4246` sullo stesso PC, un evento per
datagramma. Non usare questa porta per l'uscita verso WinTAK o per riflettere
il traffico di ritorno. Avvia il BAT di Relay su entrambi i PC; usa Diodo >
Trasmetti > CoT su WinTAK1 e Diodo > Ricevi > Avvia ascolto su WinTAK2. La
stessa sorgente funziona con Rete > CoT, che richiede il collegamento ottico
in entrambi i versi. Non serve una VPN su WinTAK2.

Il pacchetto offline fornisce l'ingresso locale, non l'adattatore VPN.
Non importa lo storico dei marker già visibili in WinTAK: l'evento deve
arrivare mentre Relay sta ascoltando e WayFold è in trasmissione.

## Limiti

- Nessun TAK Server o Protobuf Stream. I messaggi di controllo senza evento e gli eventi di tipo `t-` restano esclusi.
- WinTAK-CIV 5.8 ascolta il CoT su `0.0.0.0:4242`. Nel suo URI l'host è un gruppo multicast, non l'indirizzo di bind: `udp://127.0.0.1:4242` fallisce con WSA 10049.
- Il profilo Optical Network porta i marker nei due sensi sullo stesso collegamento: ogni WinTAK riceve quelli dell'altro. Il canale `cot` resta aperto insieme alla navigazione.
- La misura da schermo a fotocamera non è stata eseguita. Il report di laboratorio è `lab/tak-civ/verification-report.md`.
