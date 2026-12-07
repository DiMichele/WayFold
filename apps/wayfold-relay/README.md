# WayFold Relay

PWA dell’ecosistema WayFold per **trasferire file tra due dispositivi vicini** usando solo schermo e fotocamera: QR animati con *fountain codes*, senza upload su server e senza rete tra mittente e ricevente.

Produzione: [https://transfer.wayfold.xyz](https://transfer.wayfold.xyz)

## Sviluppo locale

**Requisiti:** Node.js ≥ 18.

```bash
cd apps/wayfold-relay
npm ci
npm run dev
```

- **Mittente** (ideale su PC): `https://localhost:5173/send/` — scegli il file, luminosità al massimo.
- **Ricevente** (telefono): URL di rete che stampa Vite, es. `https://<ip-lan>:5173/receive/` — accetta il certificato autofirmato, avvia la fotocamera.

Il dev server è **solo HTTPS** perché `getUserMedia` su telefono richiede un contesto sicuro.

```bash
npm run typecheck
npm test
npm run build          # output in dist/
npm run build:portable      # WayFold Transfer.html (doppio clic, senza script)
npm run build:offline-zip   # WayFold-Relay-offline.zip (Windows, include Node portatile)
```

## Pen drive (un solo file)

`npm run build:portable` crea `WayFold-Transfer-Portable/WayFold Transfer.html`. Si apre con un doppio clic nel browser: niente script, niente server.

Invio del QR in qualsiasi browser. La ricezione con fotocamera, da file locale, funziona in Firefox; Chrome ed Edge la bloccano. Dettagli in `portable/LEGGIMI.txt`.

## Pacchetto offline (senza internet)

`npm run build:offline-zip` crea `WayFold-Relay-offline.zip` con `WayFold Transfer.html`, `Avvia-Relay.bat` e `runtime/`.

- **Solo file:** apri l'HTML su entrambi i dispositivi, senza BAT. Per la ricezione da file locale usa Firefox.
- **CoT XML live tra due WinTAK:** avvia `Avvia-Relay.bat` su entrambi i PC e usa la pagina che si apre. Il ponte del mittente legge gli eventi e quello del ricevente li consegna. L'HTML aperto dal disco non può avviare il ponte.
- **NFFI 1.4 live:** lo stesso BAT avvia anche il ponte NFFI. Il sistema locale invia le tracce a `127.0.0.1:5527` (TCP o UDP). L'altro PC le consegna su TCP `127.0.0.1:5528`. Scegli la scheda NFFI, come per il CoT.

Lascia `runtime/` accanto al BAT. La guida è in `runtime/LEGGIMI.txt`.

## Deploy produzione

Nginx serve file statici da `/var/www/transfer/current`. Sul server Hetzner il checkout può essere la cartella standalone `/home/wayfold/apps/transfer` oppure, dopo migrazione al monorepo, `…/WayFold/apps/wayfold-relay`.

Dalla macchina con il sorgente aggiornato:

```bash
cd apps/wayfold-relay   # oppure /home/wayfold/apps/transfer
./redeploy.sh
```

Configurazione nginx di riferimento: [`deploy/nginx-transfer.conf`](deploy/nginx-transfer.conf).

## Struttura

| Percorso | Ruolo |
|----------|--------|
| `send/`, `receive/` | Pagine mittente e ricevente |
| `shared/` | Protocollo, UI, i18n, service worker |
| `public/` | Manifest PWA, icone, asset statici |
| `offline/` | Server HTTPS locale per uso senza rete |
| `scripts/` | Build, service worker, zip offline |

## Licenza

MIT — vedi [LICENSE](LICENSE). Basato su tecniche di trasferimento ottico open source (QR, fountain codes, zxing-wasm, node-qrcode).
