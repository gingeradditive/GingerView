# 06 — Build e deploy

## Modello di distribuzione

GingerView non ha un server proprio. Il deploy consiste in:

1. compilare la SPA in `build/`;
2. far servire quella cartella da **nginx sulla porta 80** del Raspberry Pi della stampante;
3. far inoltrare a nginx le API di Moonraker sulla **stessa origine**, così che né il browser
   né GingerSlicer debbano indicare una porta.

Il risultato è che aprendo l'IP della stampante si ottiene GingerView, e che
`http://<ip>/server/info` risponde con Moonraker.

## Installazione

```bash
sudo script/install.sh
```

Lo script è idempotente: rieseguirlo converge allo stesso stato invece di accumulare
configurazioni. Non richiede Node, perché `build/` arriva già compilato dal repository.

### Opzioni

| Opzione               | Default                                                             | Descrizione                                                  |
| --------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------ |
| `--src PATH`          | cartella padre dello script                                         | Checkout di GingerView da servire                            |
| `--user NAME`         | `$SUDO_USER`, poi proprietario del checkout, poi primo utente ≥1000 | Proprietario di checkout e `printer_data`                    |
| `--port N`            | `80`                                                                | Porta su cui esporre GingerView                              |
| `--moonraker-host H`  | `127.0.0.1`                                                         | Indirizzo di Moonraker                                       |
| `--moonraker-port N`  | `7125`                                                              | Porta di Moonraker                                           |
| `--webcam-port N`     | `8080`                                                              | Porta dello stream Crowsnest, esposto su `/webcam/`          |
| `--printer-data PATH` | `~USER/printer_data`                                                | Per registrare l'`update_manager`                            |
| `--purge-mainsail`    | off                                                                 | Elimina anche i file Mainsail e la sua voce `update_manager` |
| `--skip-packages`     | off                                                                 | Non installa nginx via apt                                   |
| `--no-reload`         | off                                                                 | Scrive la configurazione senza ricaricare nginx              |
| `--print-config`      | —                                                                   | Stampa il site nginx su stdout ed esce (non richiede root)   |

`--print-config` è utile per ispezionare o diffare la configurazione prima di applicarla:

```bash
script/install.sh --print-config --moonraker-port 7125
```

### Cosa fa lo script

1. Verifica che esista `build/index.html`, altrimenti si ferma con un messaggio esplicito.
2. Installa nginx se manca (`apt-get`, non interattivo).
3. **Libera la porta**: disabilita il site `default` e i site Mainsail che rivendicano la
   porta scelta. Un Mainsail su un'altra porta viene lasciato in funzione (vedi sotto).
4. Scrive `/etc/nginx/conf.d/gingerview-common.conf` (la `map` per l'upgrade WebSocket) e il
   site GingerView.
5. Corregge i permessi di traversata verso la web root.
6. Esegue `nginx -t` e ricarica nginx se systemd è attivo.
7. Registra GingerView nell'`update_manager` di Moonraker.

### Layout nginx

Lo script usa `sites-available`/`sites-enabled` quando `nginx.conf` li include davvero,
altrimenti ricade su `conf.d`, che ogni distribuzione include. La `map` per l'upgrade
WebSocket sta sempre in `conf.d` perché deve stare nel contesto `http`, e usa una variabile
namespaced (`$gingerview_connection_upgrade`) per non collidere con il
`$connection_upgrade` che le immagini MainsailOS definiscono in `conf.d/common_vars.conf`.

### Il proxy

```nginx
location /websocket                            → 127.0.0.1:7125/websocket
location /webcam/                              → 127.0.0.1:8080/
include /etc/nginx/g2-locations.d/*.conf;      → le location degli altri servizi G2
location ~ ^/(printer|api|access|machine|server)/ → 127.0.0.1:7125$request_uri
location /                                     → try_files … /index.html
```

Quattro dettagli non ovvi:

- **`/webcam/` è lo stream di Crowsnest** (porta 8080, `--webcam-port` per cambiarla), senza
  buffering perché è un MJPEG che non finisce mai. La porta deve coincidere con `port:` in
  `crowsnest.conf`, che è **scritto da GingerView** (_Settings → Camera_) sempre con 8080: non
  va modificato a mano, perché al salvataggio successivo viene riscritto. `update.sh` non tocca nginx: una macchina installata prima che la location
  esistesse deve rilanciare `install.sh`, e fino ad allora la card Camera mostra "Camera not
  available.".
- **Le altre location arrivano da una `include`.** Ogni servizio G2 deposita la propria in
  `/etc/nginx/g2-locations.d/`: G2-Service ci mette `location ^~ /service/ → 127.0.0.1:8000`
  dal proprio installer, così cambiare un suo path non richiede di toccare un file che vive in
  un altro repository. Il `^~` serve perché la regex di Moonraker qui sotto non gliela porti
  via; una `include` con wildcard che non trova file **non è un errore**, quindi il site
  funziona anche su una macchina dove G2-Service non è installato.
- **`/api/` va a Moonraker** perché è il suo livello di compatibilità OctoPrint, che gli
  slicer interrogano (`/api/version`).
- **`X-Real-IP` non è sempre l'indirizzo del client.** Moonraker si fida solo dei range nei
  `trusted_clients` e valuta l'indirizzo che nginx gli inoltra. Su reti con prefisso IPv6
  globale i client arrivano da un indirizzo pubblico e prenderebbero **401** su tutto (vedi
  [04 — Autenticazione](04-moonraker.md#autenticazione)). Una `geo` in
  `conf.d/gingerview-common.conf` riconosce i client sui prefissi a cui la stampante è
  collegata direttamente e li inoltra come `127.0.0.1`; gli altri passano col loro indirizzo,
  e `X-Forwarded-For` porta comunque quello vero. I prefissi stanno in
  `/etc/nginx/gingerview/lan-prefixes.conf`, scritto da
  [script/lan-prefixes.sh](../script/lan-prefixes.sh): gira come
  `gingerview-lan-prefixes.service`, segue la tabella di routing (`ip -6 monitor route`) e
  ricarica nginx quando il provider cambia prefisso. È la stessa fiducia dei range IPv4
  privati: stare sulla LAN della stampante. Disattivare IPv6 in avahi non è un'alternativa:
  macOS aspetta 5 secondi un AAAA che non arriva a **ogni** risoluzione di `g2.local`.
- **La location di Moonraker imposta `proxy_read_timeout`/`proxy_send_timeout` a 3600s.**
  Il default di nginx è **60 secondi**, ma alcune chiamate rispondono solo a lavoro finito e
  lo superano regolarmente: `/machine/update/*` (un `apt upgrade` dura minuti, vedi
  [04 — Update manager](04-moonraker.md#update-manager)) e ogni script G-code che contenga
  `TEMPERATURE_WAIT`, come la sequenza di `ExtrudeDialog`. Senza il timeout allungato il
  browser riceve un 504 mentre l'operazione prosegue indisturbata sulla stampante, cioè il
  caso peggiore: l'interfaccia dice che è fallito, la macchina sta ancora lavorando.

Sono impostati anche `client_max_body_size 0` e `proxy_request_buffering off`, perché gli
upload di G-code sono grandi e non vanno né limitati né bufferizzati su disco.

`index.html` è servito con `no-store`, mentre `/_app/immutable/` è marcato `immutable` con
scadenza a un anno: senza la prima direttiva un aggiornamento continuerebbe a servire il
vecchio entry point.

### Permessi

nginx deve poter attraversare ogni cartella superiore alla web root. Le immagini Raspberry Pi
OS recenti creano le home con permessi `750`, il che produce un 403 silenzioso: lo script
rileva la situazione leggendo direttamente i bit di permesso e aggiunge `o+x` solo dove serve,
segnalando ogni modifica. Il controllo non usa `sudo` né `runuser`, che possono mancare in un
chroot di build.

### Cosa lo script non fa

**Non crea `.env`.** Sarebbe inutile: i valori `VITE_*` sono già compilati dentro il bundle
(vedi [03 — Configurazione](03-configurazione.md)), quindi un `.env` scritto in fase di
installazione non avrebbe alcun effetto.

**Non installa Mainsail, e non lo rimuove senza motivo.** Che su G2-OS non ci sia Mainsail è
compito dell'immagine, non dell'installer: l'unica cosa che questo script deve fare è liberare
la porta che sta per occupare.

Quindi un site Mainsail viene toccato **solo se rivendica la stessa porta**, e in quel caso
viene _disabilitato_ (rimosso il symlink da `sites-enabled`), non cancellato: la configurazione
in `sites-available` resta al suo posto. Un Mainsail su un'altra porta — **8081 è il caso
tipico di una macchina di sviluppo** — viene lasciato in funzione, e lo script lo dice.

Il riconoscimento guarda le direttive `listen`: conta solo un ascolto _wildcard_ sulla porta in
questione. Un site legato a un indirizzo specifico, tipo `listen 192.168.4.1:80` di un portale
access point, può convivere con `listen 80 default_server` e non viene toccato.

`--purge-mainsail` è la rimozione esplicita: cancella i site, i file e la voce
`[update_manager mainsail]`.

## Build

```bash
npm ci
npm run build      # output in build/
```

L'adapter statico produce `index.html` più gli asset. Con `fallback: 'index.html'` il
risultato è una SPA: qualunque percorso deve essere servito da `index.html`.

## Build artifacts committati nel repo

La pipeline [build-commit-push.yml](../.github/workflows/build-commit-push.yml) si attiva a ogni
push su `main` (e a mano, da Actions):

1. checkout, Node dalla versione in `.nvmrc`, `npm ci`;
2. `npm run build`;
3. [script/check-build.sh](../script/check-build.sh): fallisce se nel bundle c'è un indirizzo;
4. commit e push della cartella `build/` con messaggio `chore: update build artifacts [skip ci]`.

Fino al 12/10/2026 partiva solo a mano: dopo il merge di `dev-2` è rimasto su `main` il
`build/` compilato in locale con `VITE_MOONRAKER_HOST=192.168.1.107`, e le stampanti cercavano
Moonraker su quell'host.

`build/` è quindi **committato nel repository**. È una scelta deliberata e confermata: permette
all'installazione sulla stampante di non richiedere Node né una toolchain di build — basta
un `git clone` o un `git pull` — ed è il motivo per cui `install.sh` si aspetta di trovare
`build/` già presente.

Il modello di lavoro che la rende sostenibile è: **si sviluppa su branch e si fa merge su
`main` a ogni release**. La CI ricompila e committa `build/` solo sui push a `main`, quindi i
diff binari si concentrano sulle release invece di accumularsi a ogni commit.

Poiché `.env` è gitignorato, la CI compila **sempre** senza variabili, e il bundle risultante
non contiene alcun indirizzo. È esattamente ciò che serve perché la stessa build funzioni su
tutte le macchine.

Tre controlli impediscono che un indirizzo finisca nel bundle distribuito:

- le variabili di sviluppo stanno in `.env.development.local`, che `vite build` non legge;
- [vite.config.ts](../vite.config.ts) rifiuta una build di produzione con `VITE_MOONRAKER_*` o
  `VITE_G2_SERVICE_*` impostate, a meno di `GINGERVIEW_PINNED_BUILD=1`;
- la CI esegue `script/check-build.sh` su ogni push fuori da `main` e prima di committare la
  build su `main`.

Resta valido il consiglio: lascia che sia la CI a produrre gli artefatti.

## Altri script

Tutti condividono `script/_common.sh` (messaggi, prompt, bootstrap di Node da `.nvmrc`).
`install.sh` è l'eccezione: resta autonomo perché deve girare nella pipeline G2-OS, anche
lontano dai suoi fratelli.

| Script                                              | A cosa serve                                                         |
| --------------------------------------------------- | -------------------------------------------------------------------- |
| [script/build.sh](../script/build.sh)               | Build di produzione locale. Normalmente non serve: ci pensa la CI    |
| [script/update.sh](../script/update.sh)             | Aggiorna un'installazione esistente. Niente Node, niente root        |
| [script/rundev.sh](../script/rundev.sh)             | Server di sviluppo. `./rundev.sh` nella root è un forwarder a questo |
| [script/check-build.sh](../script/check-build.sh)   | Fallisce se `build/` contiene un indirizzo compilato dentro (CI)     |
| [script/test-install.sh](../script/test-install.sh) | Test di integrazione dell'installer in container                     |

### build.sh

```bash
script/build.sh [--ci] [--no-env]
```

Usa la versione di Node dichiarata in `.nvmrc`, installa le dipendenze, compila e verifica
l'output. Alla fine **ispeziona il bundle** e dice se contiene indirizzi compilati dentro:

```
✓ Same-origin bundle: no addresses compiled in, works on any printer
```

Questo è il punto importante. Se hai un `.env` locale, i suoi valori finiscono nel bundle e
quella build funziona solo contro la tua stampante: lo script avvisa prima e dopo. Con
`--no-env` mette temporaneamente da parte il `.env` e produce lo stesso bundle della CI; il
file viene ripristinato anche se interrompi con Ctrl-C.

`--ci` usa `npm ci` invece di `npm install`, per una installazione esatta da lockfile.

### update.sh

```bash
script/update.sh [--build] [--reload-nginx]
```

Aggiornare è **solo un fast-forward**: la CI compila e committa `build/`, e nginx serve
direttamente quella cartella. Quindi lo script non richiede Node, non ricompila, non riavvia
nginx e **non ha bisogno di root** — esattamente come l'`update_manager` di Moonraker, che è
registrato con `is_system_service: False`.

Differenze rispetto alla versione precedente, che erano veri e propri difetti:

- **aggiorna il branch su cui sei**, invece di forzare `git checkout main` buttando via quello
  che avevi in mano;
- **si ferma se il working tree è sporco**, invece di rischiare di sovrascrivere modifiche non
  committate;
- **rifiuta un merge non fast-forward** con un messaggio esplicito, invece di creare un merge
  commit a sorpresa;
- non ricompila e non tocca nginx, perché per un aggiornamento di file statici non serve
  (`index.html` è servito con `no-store`).

Dopo il pull mostra i commit applicati e riallinea i permessi dentro `build/`, che i file
appena scaricati ereditano dalla umask.

`--build` ricompila in locale, per una macchina di sviluppo o un branch senza artefatti.
`--reload-nginx` ricarica nginx, utile solo se hai toccato anche la sua configurazione.

### rundev.sh

```bash
script/rundev.sh [--install|--no-install] [--sim] [argomenti per Vite]
```

Chiede se reinstallare le dipendenze prima di partire:

```
Reinstall dependencies? (s/N)
```

Accetta sia `s`/`si` sia `y`/`yes`. Il default cambia da solo in base alla situazione:

- `node_modules` assente → installa senza chiedere, non è una scelta;
- `package-lock.json` più recente dell'ultima installazione (tipicamente dopo un `git pull`)
  → avvisa e propone **S** come default;
- altrimenti → default **N**.

Il confronto usa `node_modules/.package-lock.json`, che npm 7+ tiene allineato a ogni
installazione: è un marcatore più affidabile della data di modifica della cartella, che si
muove anche per scritture non correlate.

`--sim` avvia l'app con la stampante simulata nel browser invece di una vera (vedi
[05 — Stampante simulata](05-sviluppo.md#stampante-simulata)).

Gli argomenti in più passano a Vite, quindi `./rundev.sh --host` espone il dev server sulla
rete locale — comodo per aprirlo dal telefono, che è il dispositivo di destinazione reale.

Senza terminale interattivo (pipeline, `< /dev/null`) non si blocca mai ad aspettare: usa il
default.

## Aggiornamento di una macchina installata

`install.sh` registra GingerView nell'`update_manager` di Moonraker:

```ini
[update_manager GingerView]
type: git_repo
path: /home/<utente>/GingerView
origin: https://github.com/gingeradditive/GingerView.git
primary_branch: main
is_system_service: False
```

L'aggiornamento diventa così disponibile dall'interfaccia di Moonraker: `git pull` sul repo, e
poiché `build/` è committato **e nginx serve direttamente quella cartella**, il nuovo bundle è
attivo subito, senza ricompilare né riavviare nginx.

## Come si raggiunge la macchina

L'indirizzo è **mDNS**: `g2.local`. Il QR/NFC applicato alla stampante porta lì, e non a un IP,
che con DHCP cambierebbe rendendo il codice inutile.

Perché funzioni, l'hostname di sistema dev'essere `g2` e `avahi-daemon` dev'essere attivo:
sono entrambi compiti dell'immagine G2-OS, non di `install.sh`. Vale la pena verificarlo
esplicitamente quando si scrive il modulo, perché è l'unico modo previsto per arrivare
all'interfaccia.

> Un limite da conoscere: il supporto mDNS su Android è storicamente incostante fra versioni e
> produttori. iOS lo risolve nativamente. Se in campo emergessero telefoni che non risolvono
> `g2.local`, l'alternativa è un access point della macchina con un captive portal, oppure un
> IP fisso stampato accanto al QR.

## GingerSlicer

GingerSlicer (fork di OrcaSlicer) ha un solo tipo di print host, **OctoPrint**, e parla col
livello di compatibilità OctoPrint di Moonraker (`[octoprint_compat]` in `moonraker.conf`).
Nel profilo stampante:

- **host**: `http://g2.local` (o l'IP), **senza porta**: lo slicer non ne aggiunge una di
  default, quindi va sulla 80 e passa dal proxy;
- **API key**: vuota. Lo slicer manda comunque l'header `X-Api-Key`, Moonraker lo ignora
  per i client fidati.

Le chiamate sono due:

| Azione                      | Richiesta                                                  | Note                                                                                         |
| --------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Test / prima di ogni upload | `GET /api/version`                                         | Il campo `text` deve iniziare con "OctoPrint": Moonraker risponde `OctoPrint (Moonraker vX)` |
| Upload                      | `POST /api/files/local`, multipart `file`, `path`, `print` | `path` è la sottocartella di `gcodes`, creata se manca                                       |

**"Upload and Print" avvia la stampa subito** (`print=true`), senza la checklist di
`PrintStartWizard` in GingerView: nessuna conferma prima che la macchina parta. GingerView mostra la stampa
in corso dalla sottoscrizione a `print_stats` e aggiorna la lista file da sola
(`notify_filelist_changed`). Copiare la checklist nello slicer è `PRN-3` in
[TODO.md](TODO.md).

Due comportamenti da conoscere, verificati su macchina:

- **Stampante già occupata**: l'upload riesce (201) ma la stampa non parte
  (`print_started: false`). Lo slicer non legge quel campo e mostra comunque successo.
- **Sovrascrivere il file in stampa** viene rifiutato con 403.

Il profilo G2 di GingerSlicer non esiste ancora (il bundle ha solo la G1, con
`print_host: G1OS.local`). Quando verrà scritto, lo start G-code deve chiamare `START_PRINT`
con `ZONE_1_TEMPERATURE` … `ZONE_4_TEMPERATURE`: la G2 ha quattro zone e ogni parametro
mancante vale **200 °C**.

## G2-OS

**G2-OS** è l'immagine di sistema Ginger, fork di
[MainsailOS](https://github.com/mainsail-crew/MainsailOS), che al posto di Mainsail installa
GingerView. Il repository esiste: [gingeradditive/g2-os](https://github.com/gingeradditive/g2-os).

Il modulo `modules/generic/52-gingerview` clona GingerView ed esegue `install.sh`; Mainsail
resta solo nell'immagine di sviluppo, sulla porta 81 (`modules/special/58-mainsail-debug`).

G2-OS include già **Crowsnest**: `install.sh` ne espone lo stream su `/webcam/`. La telecamera
è un accessorio: resta spenta finché non la si accende da _Settings → Camera_, e solo allora
la dashboard mostra la card Camera.

Lo script è pensato per essere eseguito dalla pipeline durante la costruzione dell'immagine,
non a mano su una macchina già avviata:

- **nessun prompt**: non usa `read`, quindi non blocca una pipeline non presidiata;
- **nessuna dipendenza da `$SUDO_USER`**, che in un chroot non è definito: l'utente si passa
  con `--user` o viene dedotto dal proprietario del checkout;
- **nessuna dipendenza da systemd attivo**: se `/run/systemd/system` non esiste, lo script
  scrive la configurazione, tenta `systemctl enable` ignorando l'esito e lascia l'avvio al
  primo boot;
- **niente `sudo`/`runuser`**, che possono mancare in un'immagine minimale;
- **nessun prefisso IPv6 scritto in build**: nel chroot `ip route` descriverebbe la macchina
  di build, quindi `lan-prefixes.conf` nasce vuoto e lo riempie il servizio al primo boot.

## Test dell'installer

[script/test-install.sh](../script/test-install.sh) esegue `install.sh` dentro un container
Debian usa e getta, con finti Moonraker e G2-Service, e verifica che:

- la SPA venga servita e che il fallback funzioni su una rotta client-side;
- `/server/`, `/printer/`, `/machine/`, `/api/version` e `/websocket` finiscano a Moonraker,
  query string inclusa;
- una `location` depositata in `g2-locations.d/` venga inclusa e vinca sulla regex di
  Moonraker, e che il site resti valido quando quella cartella è vuota;
- un client su un prefisso on-link arrivi a Moonraker come `127.0.0.1` (HTTP e WebSocket),
  uno sconosciuto col suo indirizzo, e che `lan-prefixes.sh` tenga solo le rotte senza
  gateway e non link-local;
- un site Mainsail preesistente venga rimosso e la porta 80 resti a GingerView;
- `index.html` non sia cacheato e `/_app/immutable/` lo sia;
- l'`update_manager` venga registrato una sola volta anche rieseguendo lo script;
- `--purge-mainsail` elimini file e voce `update_manager`.

Serve solo Docker:

```bash
script/test-install.sh
```

Il container riproduce anche la home a permessi `750` delle immagini Raspberry Pi OS recenti,
che è la causa più comune di 403 dopo l'installazione.

## Verifica su una macchina reale

```bash
curl -sS http://<ip>/                 # deve restituire l'HTML di GingerView
curl -sS http://<ip>/settings/network # stessa pagina: fallback SPA
curl -sS http://<ip>/server/info      # deve rispondere Moonraker
curl -sS http://<ip>/service/health   # deve rispondere G2-Service
```

Se `nginx -t` fallisce con _duplicate default server_, un altro site sta ancora reclamando la
porta 80:

```bash
grep -rl default_server /etc/nginx/sites-enabled /etc/nginx/conf.d
```
