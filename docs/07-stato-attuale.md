# 07 — Stato attuale e limiti noti

Fotografia del progetto al **5 agosto 2026**, branch `graphics-fixes`, dopo la riscrittura
dell'installer, il passaggio a same-origin, l'implementazione di homing/estrusione/avvio
stampa guidati, delle pagine Log, Update, Timezone, Config editor, Statistics e History, e il
passaggio di rete e fuso orario alle API di G2-Service. Serve a evitare che si perda tempo su
cose già note o si scambi un segnaposto per un bug.

## Funzionalità complete

- Dashboard, in sola lettura: temperature, flusso, altezza Z, pellet, info job, avanzamento, ETA.
- Controlli di stampa: pausa, resume, cancel.
- Ventola e luce (`LED_CAMERA`) con popup a slider.
- Telecamera, **opzionale**: spenta di default, si accende da _Settings → Camera_
  ([+page.svelte](../src/routes/settings/camera/+page.svelte)). La pagina elenca le webcam USB
  collegate (una qualsiasi, non solo il modello consigliato), fa scegliere risoluzione e fps,
  capovolge o ruota l'immagine (90°, 180°, 270°) e mostra l'anteprima dal vivo. Salvando,
  GingerView riscrive `crowsnest.conf` e riavvia Crowsnest: vedi
  [04 — Telecamera](04-moonraker.md#telecamera).
- Pagina **Camera** (`/camera`, [+page.svelte](../src/routes/camera/+page.svelte)), con la sua
  voce nel dock subito dopo Dashboard, **solo se la telecamera è accesa**: senza, il dock è
  quello di sempre. Mostra a tutta pagina lo stream MJPEG di Crowsnest, preso da
  `/webcam/?action=stream` sulla stessa origine, aperto solo mentre la pagina è a schermo e la
  scheda del browser è in primo piano. Se la telecamera è accesa ma non risponde (scollegata,
  Crowsnest fermo, proxy `/webcam/` assente) la pagina mostra "Camera not available." con
  **Retry**. I comandi stanno sopra il video, bianchi pieni:
  - in basso a destra (al centro sul telefono) una barra con lo **zoom digitale** fino a 4×, in
    un pezzo solo ([ZoomStepper.svelte](../src/lib/components/ZoomStepper.svelte): meno, livello
    che riporta all'intera, più; anche pizzico, rotella e doppio tocco; da ingrandita si
    trascina, e non si salva) e la **luce** (lo stesso `LED_CAMERA` e lo stesso tasto della
    dashboard);
  - in alto a destra lo **schermo intero**: la pagina copre il dock, quindi funziona anche su
    iPhone; dove il browser lo consente sparisce anche la sua barra. A schermo intero i comandi
    svaniscono dopo 3 secondi e tornano al primo tocco;
  - in alto a sinistra, solo durante una stampa, l'**etichetta di stato**
    ([CameraPrintBadge.svelte](../src/lib/components/CameraPrintBadge.svelte)): percentuale e
    tempo rimanente, con lo stesso conto della dashboard, a cui porta toccandola.

  Zoom e spostamento sono l'azione [zoom-pan.ts](../src/lib/actions/zoom-pan.ts). Le macchine
  installate prima devono rilanciare `install.sh` per avere il proxy: vedi
  [06 — Deploy](06-deploy.md).

- Browser file: navigazione cartelle, thumbnail, metadati, upload, crea cartella, rinomina,
  sposta, elimina.
- Impostazioni rete: stato unificato Wi-Fi/Ethernet, elenco reti e nuova scansione,
  connessione (anche a una rete nascosta) seguita come job asincrono. Parla con G2-Service,
  vedi [04 — G2-Service](04-moonraker.md#g2-service-non-moonraker).
- Console G-code con cronologia comandi.
- Pagina Log (`/settings/log`): download di `klippy.log`, `moonraker.log`, `crowsnest.log` e
  pulsante per pulire (rollover) i log di Klipper e Moonraker in un colpo solo, senza chiedere
  quale — vedi [04 — Moonraker](04-moonraker.md#log). Crowsnest non ha un meccanismo di
  rollover lato Moonraker, quindi il suo log non viene mai pulito da qui.
- Pagina Update (`/settings/update`): elenco dei componenti registrati nell'update manager di
  Moonraker (compreso `system`, cioè i pacchetti del sistema operativo) con versione e stato,
  check update, **Update all**, soft/hard recovery sui repo che Moonraker segnala come rotti, e
  log live dell'operazione in una modale a terminale. Se l'aggiornamento tocca GingerView stesso
  la pagina si ricarica da sola a fine operazione, dopo un countdown di 5 secondi, altrimenti la
  scheda continuerebbe a eseguire il bundle vecchio. Volutamente **non** ci sono aggiornamenti
  per singolo componente, rollback, né un pannello espandibile coi dettagli: vedi
  [04 — Update manager](04-moonraker.md#update-manager).
- Pagina Timezone (`/settings/timezone`): mappa del mondo con la fascia oraria selezionata
  evidenziata e un segnaposto sulla città, orologio e data della zona aggiornati al secondo, e
  tendina con ricerca sulle 419 zone IANA (le 418 di `zone.tab` più `UTC`). Lettura e
  salvataggio passano da `GET`/`POST /service/timezone` di G2-Service. Il fuso scelto **decide
  come si leggono tutti gli orari dell'interfaccia** (ETA in dashboard, timestamp della console,
  ora di reset del rate limit GitHub): sono istanti assoluti scritti nell'ora della macchina, non
  in quella del telefono che guarda — vedi
  [02 — Store](02-architettura.md#store-srclibstores).
- Pagina Config editor (`/settings/config-editor`): equivalente dell'editor dei config di
  Mainsail — albero della root `config` con cartelle e sottocartelle espandibili a richiesta,
  apertura in modifica, salvataggio, crea file, crea cartella, upload, rinomina, elimina,
  download — più i tre riavvii (firmware, host, Moonraker), suggeriti dopo il salvataggio e
  lanciabili a mano. L'editor è **CodeMirror 6** con evidenziazione della sintassi Klipper
  (sezioni, chiavi, commenti, blocchi `gcode:` con G-code e Jinja), numeri di riga, undo e
  ricerca. Vedi [04 — Config editor](04-moonraker.md#config-editor) e
  [04 — Riavvii](04-moonraker.md#riavvii). **È una pagina di sviluppo**, vedi più sotto.
- Sistema di notifiche toast collegato agli eventi Klipper/Moonraker.
- Emergency stop nella dock ([EmergencyStopButton.svelte](../src/lib/components/EmergencyStopButton.svelte)):
  `POST /printer/emergency_stop` senza conferma da qualunque pagina, e a Kalico fermo
  (`shutdown`/`error`) lo stesso tasto si inverte e propone il firmware restart, dietro conferma,
  attendendo il ritorno di Klippy con `waitForKlipperReady()`. Vedi
  [04 — Emergency stop](04-moonraker.md#emergency-stop). **Non ancora provato su hardware reale**
  (`UI-8`).
- Avviso a schermo quando Kalico è fermo
  ([KlipperDownOverlay.svelte](../src/lib/components/KlipperDownOverlay.svelte)): su dashboard,
  file e movimento compare un riquadro **non chiudibile** con lo stato (`shutdown`/`error`/
  `disconnected`) e il `state_message` di Klippy. Si ferma sopra la dock e non compare sotto
  `/settings`, quindi né la navigazione né le pagine diagnostiche vengono bloccate. Vedi
  [04 — Avviso a schermo](04-moonraker.md#avviso-a-schermo-quando-kalico-è-fermo). **Non ancora
  provato su hardware reale** (`UI-8`).
- Avviso di dati non aggiornati
  ([StaleDataBanner.svelte](../src/lib/components/StaleDataBanner.svelte)): quattro secondi dopo
  che la sottoscrizione allo stato è caduta compare una pillola in alto che dice da quanto i
  valori a schermo sono fermi, e sparisce da sola al primo aggiornamento. Sta zitta quando Kalico è
  fermo, perché lì parla già `KlipperDownOverlay`. Vedi
  [04 — Dati non aggiornati](04-moonraker.md#dati-non-aggiornati). **Non ancora provato su
  hardware reale.**
- Avvio stampa dal popup dettagli file: il pulsante **Print** apre
  [PrintStartWizard.svelte](../src/lib/components/PrintStartWizard.svelte), un wizard a 4 step
  (procedi/cancel) — materiale/tubi, ugello/bed, spray protettivo piano, valvola
  dryer — e solo all'ultimo step invia `POST /printer/print/start?filename=...`, poi torna
  sulla dashboard (`goto('/')`).
- Pagina History (`/settings/history`): stesso layout a card di Console/Log — intestazione con
  titolo e pulsante **Clear history**, senza tasto indietro (la navigazione torna a
  Impostazioni dalla dock). Tab **All / Completed / Cancelled / Error** e tabella con
  thumbnail, nome file, stato, data/ora di inizio (nel fuso della stampante), durata e
  filamento usato, a scorrimento infinito su `GET /server/history/list`. Click sulla riga apre
  un popup di dettaglio (stessa struttura di quello del browser file) con **Reprint** — via
  `PrintStartWizard`, disabilitato se il file è stato cancellato — ed **Elimina**; ogni riga ha
  anche un'eliminazione diretta. Volutamente **senza** i totali aggregati, che restano nella
  pagina Statistics: vedi [04 — History](04-moonraker.md#history).
- Pagina Statistics (`/settings/statistics`): stesso layout a card di Console — intestazione con
  titolo e pillola **Refresh**, corpo scorrevole a sezioni. Totali dei job stampati (job totali,
  tempo totale, tempo di stampa, filamento usato, job più lungo, stampa più lunga) da
  `GET /server/history/totals`, con un pulsante **Reset** dietro conferma. Risorse in tempo
  reale (CPU, memoria, temperatura, connessioni WebSocket, banda di rete) da
  `GET /machine/proc_stats`, ripetuta ogni 3 secondi mentre la pagina resta aperta. Informazioni
  hardware (CPU, memoria totale, SD, sistema operativo, interfacce di rete) da
  `GET /machine/system_info` e stato del server (versione Moonraker, stato Klippy, componenti
  caricati, eventuali avvisi) da `GET /server/info`. Vedi
  [04 — Statistics](04-moonraker.md#statistics).

## Segnaposto

### La pagina Movement non muove ancora del tutto

- [ToolheadPosition.svelte](../src/lib/components/ToolheadPosition.svelte) occupa i primi due
  terzi della pagina (Heat & extrude l'ultimo) con quattro card in due colonne: a sinistra lo
  schema isometrico con sotto **Disable motors** e **Home** impilati (grandi come "Heat &
  extrude"), a destra le coordinate X/Y/Z centrate e sotto il jog, con l'avviso "Home all
  axes before moving" in fondo. Sul telefono le card stanno una sotto l'altra nel carosello. Prima
  erano tre card più il popup Move. Il pulsante **Disable motors** invia `M84` (`POST /printer/gcode/script?script=M84`) ed è disabilitato,
  con etichetta "Disabled motors", quando `stepper_enable.steppers` riporta tutti gli stepper
  spenti. Il pulsante **Home** apre prima [HomingWarningModal.svelte](../src/lib/components/HomingWarningModal.svelte)
  (verifica ugello pulito / bed libero) e solo alla conferma invia `G28`; mentre il comando è in
  corso è disabilitato e l'etichetta diventa "Homing...", come fa il pulsante Extrude con le
  proprie fasi. Segnala anche l'homing avviato dalla sequenza di estrusione, perché lo stato è
  condiviso in [movementStore.ts](../src/lib/stores/movementStore.ts).
- [ExtrudeDialog.svelte](../src/lib/components/ExtrudeDialog.svelte) ha tre selettori: quantità
  (Low/Mid/High → 1000/10000/20000 mm³), velocità (Slow/Standard/Boost → 50/150/250 mm³/s) e
  temperatura (PETG/PLA/Custom). I preset temperatura coprono tutte le zone dell'ugello
  (vedi nota sotto) e portano anche un `rotation_distance` non mostrato in interfaccia
  (PETG 450, PLA e Custom 330); una temperatura per zona: PETG 180/220/240/240,
  PLA 170/200/200/200. "Custom" apre un popup con un campo °C **per ciascuna zona che la
  macchina dichiara**. Il pulsante **Extrude** ora esegue davvero una sequenza,
  mostrando la fase in corso come testo del pulsante (disabled nel frattempo): stesso popup di
  avvertimento homing → `G28` → spostamento al centro X, Y0, Z250 → `SET_HEATER_TEMPERATURE` +
  `TEMPERATURE_WAIT` su tutte le zone → `SET_EXTRUDER_ROTATION_DISTANCE` + `G1 E<volume>` relativo.
  L'ultimo passaggio è **non verificato su hardware reale** (Q32 in [Q&A.md](Q&A.md)): presuppone
  che il `rotation_distance` dell'estrusore reale sia calibrato in mm³/rotazione per materiale.
  Parametri selezionati e fase in corso stanno in [movementStore.ts](../src/lib/stores/movementStore.ts),
  non nel componente: si può andare sulla dashboard a controllare le temperature mentre scalda e
  tornare indietro ritrovando "Heating..." e le proprie scelte. Se un comando viene rifiutato la
  sequenza si ferma lì e lo dice con un toast (vedi
  [04 — Comandi G-code](04-moonraker.md#comandi-g-code)); i riscaldatori già impostati restano
  però al target, e a spegnerli è solo l'`idle_timeout` di Kalico.

Il jog sta nella stessa card, sotto lo schema:

- **Jog**: pad XY a croce e colonna Z, con passo 1 / 10 / 100 / 500 mm (il passo scelto
  resta per la sessione). I tocchi ripetuti si sommano senza aspettare la fine del movimento, e
  il bersaglio è limitato a `axis_minimum`/`axis_maximum`: il pulsante di un asse a fine corsa
  si disattiva. Da tastiera: frecce per X/Y, PagSu/PagGiù per Z (su telefono la card è
  duplicata dal carosello: i tasti li gestisce solo la prima istanza visibile).

Il posizionamento a coordinate ("Go to", con "Center XY" e "Current") è stato tolto: resta il jog.

Il jog passa da `moveToolhead()` in `movementStore`, che separa Z e XY in due mosse e le
ordina in modo che l'ugello non attraversi il piano più basso del necessario: salendo prima Z,
scendendo prima XY. Senza homing completo (`homed_axes` senza xyz) i comandi sono spenti e il
un avviso flottante sopra il pad dice di fare Home; durante una stampa (`printing`/`paused`)
il jog è spento con il suo avviso. Il pulsante di emergenza è quello del dock, che con la card
resta sempre visibile: Kalico non annulla mosse già in coda, e con Z a 7 mm/s una corsa di
500 mm dura più di un minuto.

### Il calcolo del pellet non ha fondamento fisico

[DashboardPelletPanel.svelte](../src/lib/components/DashboardPelletPanel.svelte) ricava i
chilogrammi consumati da `print_stats.filament_used` assumendo **filamento da 1.75 mm e
densità PLA 1.24 g/cm³**. La macchina è a pellet: quel calcolo è un segnaposto. Kalico espone
le grandezze in filamento virtuale e serve una formula di riconversione, ancora da definire
(Q1 in [Q&A.md](Q&A.md)).

Anche `maxPelletKg = 5` è hardcoded: è la capienza della G2, e va letta da `gingerview.conf`
(vedi "I parametri della macchina stanno in `gingerview.conf`" più sotto, `MAT-1`).

### Le zone dell'ugello sono presentate come estrusori

`extruder`, `extruder1`, … non sono utensili distinti: sono le **zone riscaldate dell'unico
ugello** (quattro sulla G2, tre sulla G1). Quante siano non è più scritto nel codice —
`DashboardTemperaturePanel`, il popup "Custom temperature" e la sequenza di estrusione partono
tutti dall'elenco che [moonraker-zones.ts](../src/lib/services/moonraker-zones.ts) ricava da
`/printer/objects/list`, quindi una G1 mostra tre zone senza toccare niente (vedi
[04 — Gli "estrusori" sono zone di un solo ugello](04-moonraker.md#gli-estrusori-sono-zone-di-un-solo-ugello)).

Resta la presentazione: le card sono numerate 1..n e non hanno etichette. Su Q27 la risposta è
di **lasciarla così**, perché senza etichette è già leggibile visivamente.

Finché la macchina non risponde le card non vengono disegnate: il numero di zone non si
indovina. Il bed viene letto comunque, quindi il pannello non resta vuoto, e la richiesta viene
ritentata ogni cinque secondi finché la macchina non risponde.

In dashboard restano **in sola lettura**: non c'è un termostato manuale. Il flusso di
estrusione fa eccezione (vedi sopra): imposta e attende le temperature, ma solo come passo
automatico della sua sequenza, non come controllo libero.

## Decisioni prese, ancora da applicare

Queste non sono più questioni aperte: la scelta è fatta, manca l'esecuzione. I task
corrispondenti sono in [TODO.md](TODO.md).

### I parametri della macchina stanno in `gingerview.conf`

Su Q26 la scelta è un **file di configurazione unico, `gingerview.conf`, versionato nel
repository**. Contiene i parametri della stampante che oggi sono sparsi e hardcoded nel codice:
capienza della tramoggia (`maxPelletKg = 5`) e percorso del logo (`/Printers/G2/Logo.svg`,
scritto due volte), più quello che emergerà (`CFG-2`, Q33).

Le tre condizioni della decisione:

- **per ora è fisso**, tarato sulla G2, che è l'unica macchina supportata;
- **resta versionato**, non è un file che l'utente configura né qualcosa da esporre
  nell'interfaccia;
- **in futuro diventerà un template** e sarà G2-OS a popolarlo al momento del deploy, una volta
  per modello — ma quel pezzo è fuori dal perimetro di questo repository e non va anticipato.

Non è quindi in contrasto con "una sola build per tutte le macchine" delle variabili `VITE_*`
(vedi [03 — Configurazione](03-configurazione.md)): non viene compilato dentro il bundle, viene
letto a runtime. I task sono `CFG-1`, `CFG-3` e `MAT-1`.

### Il config editor va disattivato in produzione

`/settings/config-editor` è nato come pagina **di sviluppo**: serve a mettere a punto la
configurazione della macchina dal browser, non è qualcosa che un operatore debba raggiungere.
Modificare `printer.cfg` dal telefono su una macchina consegnata è un modo per romperla.

Per questo non è cablata: la costante `CONFIG_EDITOR_ENABLED` in
[moonraker-config.ts](../src/lib/services/moonraker-config.ts) è l'unico interruttore. A `false`
la voce scompare dall'elenco Impostazioni e la pagina si riduce a un avviso — la rotta resta
raggiungibile scrivendo l'URL a mano, quindi **non è una misura di sicurezza**, solo il modo di
togliere la funzione di mezzo quando non serve più (`SET-10`).

Essendo una pagina da sviluppatore e da PC, l'editor è CodeMirror 6 con evidenziazione della
sintassi Klipper, numeri di riga e ricerca (vedi
[04 — Config editor](04-moonraker.md#config-editor)): è l'unico punto dell'applicazione con
questa dipendenza, e sta tutto nel chunk della rotta. Resta comunque la pagina meno curata del
resto: **nessuna gestione del conflitto** se due client salvano lo stesso file (vince l'ultimo
che scrive), e nessuna validazione del config prima del salvataggio — l'errore si scopre al
riavvio, quando Klippy torna in stato `error`.

## Incoerenze aperte

### Restano 4 vulnerabilità `low` senza fix disponibile

`npm audit fix` è stato eseguito e ha risolto 11 delle 15 vulnerabilità aggiornando il solo
`package-lock.json`, dentro i range di `package.json` (svelte, vite, postcss, rollup, esbuild,
`@sveltejs/kit` e le loro transitive). Le 4 rimaste sono la stessa segnalazione ripetuta lungo
la catena: `cookie < 0.7.0`, dipendenza diretta di `@sveltejs/kit`, che la richiede come
`^0.6.0` anche nell'ultima versione pubblicata (2.70.2). Non c'è quindi una versione di kit che
la risolva: `npm audit fix --force` "risolve" proponendo `@sveltejs/kit@0.0.30`, cioè un
downgrade di sette anni, e va rifiutato.

Sono `low` e non riguardano il browser: `cookie` è usato da kit lato server, mentre la build è
statica (`adapter-static`) e non esegue codice Node in produzione. Vanno rivalutate quando kit
aggiornerà la dipendenza.

## Debito noto sul deploy

Trattato per esteso in [06 — Build e deploy](06-deploy.md):

- `build/` committato nel repository produce diff binari a ogni push su `main`. È mitigato dal
  fatto che la CI ricompila solo su `main`, quindi i diff si concentrano sulle release;
- un `build/` compilato in locale con un `.env` porta l'IP di una stampante nel bundle
  distribuito. È successo due volte (`192.168.1.20`, poi `192.168.1.107` col merge di `dev-2`
  il 12/10/2026). Ora è bloccato: variabili di sviluppo in `.env.development.local`,
  `vite.config.ts` che rifiuta la build "puntata", `script/check-build.sh` in CI, e la build
  di `main` rigenerata a ogni push (vedi [06 — Build e deploy](06-deploy.md)).

Il repository [gingeradditive/g2-os](https://github.com/gingeradditive/g2-os) esiste ma è
ancora il fork MainsailOS non adattato: preinstalla Mainsail e **non ha un modulo GingerView**.
È il pezzo mancante fra questo repository e l'immagine di sistema, ma su Q30 la risposta è che
**se ne occupa Ginger in un altro repository**: non è lavoro di questo progetto e non va
iniziato qui. L'unico impegno da questa parte è tenere `install.sh` invocabile senza
interazione da quel modulo (`DEP-11`).

## Robustezza

- **Pannelli non visibili continuano a interrogare.** Le slide fuori dalla viewport del
  carosello restano montate e mantengono attivo il proprio `setInterval`.
- **Nessun test sul frontend.** L'unico test del progetto è
  [script/test-install.sh](../script/test-install.sh), che copre l'installer in un container.
  Non esistono unit test né test end-to-end sull'applicazione. `check` e `lint` sono imposti
  dalla CI a ogni push (vedi [05 — CI](05-sviluppo.md#ci)), ma nessun hook git li esegue prima
  del commit: l'errore si scopre a push fatto.
