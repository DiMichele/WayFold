# TAK Laboratory

Modulo applicativo per eventi CoT sintetici di laboratorio. Non è un tunnel IP. Vive nella scheda TAK del Diodo e non usa Optical Network, WFL1, il mux `cot` né un canale di ritorno.

## Decisioni

- Si accetta XML CoT, un evento per messaggio, al massimo 4096 byte. I controlli `t-` restano fuori.
- Il ponte rimuove le istruzioni di elaborazione XML opzionali prima di inoltrare il CoT. Le DTD e le dichiarazioni XML fuori posto restano escluse.
- Passano gli eventi reali già registrati in WinTAK: posizione, marker e simboli, con il loro uid, callsign e dettaglio. Il tipo `a-h` non è più scartato. La durata non ha un tetto: un marker con `stale` a 365 giorni passa. Si scarta solo uno `stale` già nel passato, o precedente a `time`. Il dettaglio del marker resta nel messaggio: `status readiness`, icona, più `link`, `precisionlocation` con `???` e `_flow-tags_`.
- Il Diodo trasporta l'evento in una busta esistente con tipo `application/x-wf-cot`. Il ricevitore valida di nuovo.
- Sul PC che trasmette, `tak/cot-sink.mjs` legge il multicast CoT e la pagina TX lo mette nel QR. Sul PC che riceve, lo stesso processo lo rimanda a `127.0.0.1:4242`.
- NFFI 1.4 usa la scheda accanto e `tak/nffi-sink.mjs`. L'ingresso è TCP o UDP `127.0.0.1:5527`; la consegna è TCP `127.0.0.1:5528`. Un messaggio con più track viene diviso, una track per QR. Non viene tradotto in CoT.
- La scheda TAK del Diodo può ancora muovere fino a quattro marker fittizi. Non sono più l'unico traffico.
- Il ponte, con il gateway attivo, ammette solo lo stream `cot` e chiude navigazione e socket di uscita di quella sessione.
- Il Diodo non aggiunge cifratura. Il ponte riusa la sessione ottica già cifrata.
- WinTAK-CIV si installa solo da un file con firma Authenticode valida e thumbprint presente in `lab/tak-civ/official-signers.json`. Nome e SHA-256 non bastano.

## Limiti

- Nessun TAK Server. Sul multicast, i datagrammi TAK Protobuf sono riconosciuti e saltati, con un solo avviso per avvio del ponte. I marker inoltrati devono essere emessi come CoT XML; i controlli `t-` restano esclusi.
- WinTAK-CIV 5.8 ascolta il CoT su `0.0.0.0:4242`. Nel suo URI l'host è un gruppo multicast, non l'indirizzo di bind: `udp://127.0.0.1:4242` fallisce con WSA 10049.
- Il profilo Optical Network porta i marker nei due sensi sullo stesso collegamento: ogni WinTAK riceve quelli dell'altro. Il canale `cot` resta aperto insieme alla navigazione.
- La misura da schermo a fotocamera non è stata eseguita. Il report di laboratorio è `lab/tak-civ/verification-report.md`.
