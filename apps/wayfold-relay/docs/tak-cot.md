# TAK Laboratory

Modulo applicativo per eventi CoT sintetici di laboratorio. Non è un tunnel IP. Vive nella scheda TAK del Diodo e non usa Optical Network, WFL1, il mux `cot` né un canale di ritorno.

## Decisioni

- Si accetta solo XML CoT versione 0, un evento per messaggio, al massimo 1536 byte.
- I tipi di default sono `b-m-p`, `a-f-G` e `a-n-G`. Un tipo `a-h` è sempre rifiutato.
- L'uid inizia con `lab-`. Il callsign inizia con `LAB-`. La remark contiene `FICTIONAL`.
- Le coordinate sintetiche di default sono `0.100000, 0.100000`. Se il punto porta `hae`, `ce` e `le`, il gateway li conserva. Un attributo di punto diverso da questi cinque è rifiutato.
- Il Diodo trasporta l'evento in una busta esistente con tipo `application/x-wf-cot`. Il ricevitore valida di nuovo.
- La scheda TAK del Diodo può muovere fino a quattro marker fittizi. Ogni aggiornamento ha un `time` nuovo, quindi non è un duplicato. `hae`, `ce` e `le` restano quelli autorizzati. Il contatore «nel QR» cresce solo quando il simbolo è dipinto; «ricostruiti» e la velocità solo sul RX.
- Il ponte, con il gateway attivo, ammette solo lo stream `cot` e chiude navigazione e socket di uscita di quella sessione.
- Il Diodo non aggiunge cifratura. Il ponte riusa la sessione ottica già cifrata.
- WinTAK-CIV si installa solo da un file con firma Authenticode valida e thumbprint presente in `lab/tak-civ/official-signers.json`. Nome e SHA-256 non bastano.

## Limiti

- Nessun protobuf e nessun TAK Server. L'allowlist di default resta `b-m-p`, `a-f-G`, `a-n-G`.
- WinTAK-CIV 5.8 ascolta il CoT su `0.0.0.0:4242`. Nel suo URI l'host è un gruppo multicast, non l'indirizzo di bind: `udp://127.0.0.1:4242` fallisce con WSA 10049.
- Il profilo Optical Network ha un mux `cot` bidirezionale. Non è il trasporto di questo laboratorio.
- La misura da schermo a fotocamera non è stata eseguita. Il report di laboratorio è `lab/tak-civ/verification-report.md`.
