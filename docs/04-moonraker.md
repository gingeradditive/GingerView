# 04 — Integrazione Moonraker

GingerView parla con Moonraker in due modi: **HTTP** per interrogazioni e comandi puntuali,
**WebSocket** per lo stato della stampante, per le notifiche push e per la console. Lo stato
degli oggetti Klipper arriva dalla sottoscrizione `printer.objects.subscribe`, non dal polling
di `/printer/objects/query` (vedi [Stato in push](#stato-in-push)).

In produzione tutti i percorsi elencati qui sotto sono **relativi all'origine della pagina** e
vengono inoltrati a Moonraker da nginx (vedi [03 — Configurazione](03-configurazione.md)).
Le tabelle riportano quindi il percorso, non un URL assoluto.

## Endpoint HTTP usati

### Stato della stampante

| Endpoint                         | Usato da                             | Scopo                                                    |
| -------------------------------- | ------------------------------------ | -------------------------------------------------------- |
| `GET /printer/objects/query?...` | `movementStore`, pagine Impostazioni | Letture puntuali, fuori dalla sottoscrizione             |
| `GET /printer/objects/list`      | `moonraker-zones.ts`                 | Quali oggetti esistono, per ricavare le zone dell'ugello |
| `GET /printer/info`              | `moonraker-notifier.ts`              | Dettaglio dello stato in caso di errore/shutdown         |
| `GET /server/info`               | `moonraker-notifier.ts`              | Warning, componenti falliti, stato di Klippy             |

I pannelli non compaiono qui: il loro stato arriva dalla sottoscrizione WebSocket. Restano su
HTTP le letture **una tantum** o di pagine che hanno un ciclo proprio:

| Componente                                    | Oggetti interrogati                                                                                                                                                             |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `movementStore` (sequenza di `ExtrudeDialog`) | `toolhead=homed_axes` (una tantum, per saltare il `G28` se X, Y e Z sono già in home) e `toolhead=axis_maximum` (una tantum, per calcolare il centro X prima dello spostamento) |
| `/settings/update`                            | `print_stats` (polling, solo per sapere se c'è una stampa in corso)                                                                                                             |

Oggetti sottoscritti per componente:

| Componente                   | Oggetti sottoscritti                                                                                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DashboardControlPanel`      | `print_stats`, `virtual_sdcard`, `fan`, `led LED_CAMERA`                                                                                                             |
| `DashboardPrintJobPanel`     | `print_stats`, `virtual_sdcard`                                                                                                                                      |
| `DashboardJobInfoCard`       | `print_stats`                                                                                                                                                        |
| `DashboardPelletPanel`       | `print_stats`                                                                                                                                                        |
| `DashboardTemperaturePanel`  | le zone dell'ugello ricavate da `/printer/objects/list` + `heater_bed` — vedi nota sulle zone                                                                        |
| `DashboardFlowPanel`         | `gcode_move`, `motion_report`, `print_stats`                                                                                                                         |
| `DashboardZHeightPanel`      | `toolhead=position,axis_maximum`, `gcode_move=gcode_position`, `print_stats=state`                                                                                   |
| `DashboardQuickActionsPanel` | `fan`, `led LED_CAMERA`                                                                                                                                              |
| `/camera`                    | `led LED_CAMERA`                                                                                                                                                     |
| `ToolheadPosition`           | `toolhead=position,homed_axes,axis_minimum,axis_maximum`, `gcode_move=gcode_position`, `stepper_enable=steppers`, `motion_report=live_position`, `print_stats=state` |

**La testina a schermo segue la posizione reale.** `toolhead.position` è la posizione _comandata_:
salta al punto di arrivo appena il movimento entra in coda, e la card Position mostrava la testina
già ferma lì mentre la macchina ancora si muoveva. `ToolheadPosition` segue invece
`motion_report.live_position`, campionata da Kalico circa quattro volte al secondo, con
un'interpolazione lineare lunga quanto un campione (280 ms): il punto scorre con un ritardo di
mezzo secondo al massimo. Senza `motion_report` ripiega su un'animazione verso il punto comandato,
lunga quanto ci metterebbe la testina a 50 mm/s (tra 0,6 e 8 s).

> Gli oggetti `fan` e `led LED_CAMERA` sono definiti su **tutte** le macchine Ginger, quindi
> si possono dare per scontati senza controlli difensivi.

### Gli "estrusori" sono zone di un solo ugello

`extruder`, `extruder1`, `extruder2`, `extruder3` **non sono quattro utensili**: sono le
quattro zone riscaldate dell'unico ugello della G2 (la G1 ne ha tre). Kalico non supporta
nativamente un ugello multi-zona, quindi la configurazione le dichiara come estrusori distinti
usati contemporaneamente.

Due conseguenze pratiche:

- l'interfaccia non deve presentarli come strumenti selezionabili né permettere di attivarne
  uno alla volta;
- quante sono dipende dalla macchina, quindi **l'elenco non è scritto nel codice**: lo ricava
  [moonraker-zones.ts](../src/lib/services/moonraker-zones.ts) da `/printer/objects/list`,
  tenendo gli oggetti che si chiamano `extruder` o `extruderN` (non `extruder_stepper …` né gli
  `heater_generic`) e ordinandoli con `extruder` per primo, che è la zona 1 dell'interfaccia.

L'elenco viene chiesto una volta e tenuto in cache, perché cambia solo con `printer.cfg`; un
errore invece **non** viene messo in cache, così un Klippy irraggiungibile o in avvio viene
ritentato dal chiamante. `requestRestart()` in
[moonraker-printer.ts](../src/lib/services/moonraker-printer.ts) svuota la cache: dopo un
riavvio Klipper riparte con la configurazione che c'è adesso, che il config editor può avere
appena cambiato.

Chi consuma l'elenco:

| Consumatore                                  | Cosa succede se l'elenco non si riesce a leggere                                              |
| -------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `DashboardTemperaturePanel`                  | nessuna card estrusore (il bed viene letto lo stesso), riprovato ogni 5 secondi               |
| `ExtrudeDialog` (popup "Custom temperature") | il popup non si apre e lo dice con un toast: non saprebbe quanti campi mostrare               |
| `movementStore` (sequenza di estrusione)     | la sequenza si ferma in fase `heating` con un toast, invece di indovinare quali zone scaldare |

### `print_stats.filename` sopravvive alla fine della stampa

Kalico **non** azzera `print_stats.filename` quando un lavoro finisce: negli stati `complete`,
`cancelled` ed `error` il campo contiene ancora il nome dell'ultimo file, e si svuota solo con
una nuova stampa o con `SDCARD_RESET_FILE`. Un componente che si fidi del solo `filename`
continua quindi a mostrare la stampa appena conclusa come se fosse in corso — è il motivo per
cui `DashboardJobInfoCard` guarda prima `print_stats.state` e considera "in corso" soltanto
`printing` e `paused`, come già fanno `DashboardZHeightPanel`, `DashboardFlowPanel` e
`DashboardPelletPanel`.

### Le misure di materiale sono in filamento, non in pellet

Le macchine sono a pellet ma Kalico ragiona a filamento: `print_stats.filament_used` e i
metadati dello slicer sono millimetri lineari di un **filamento virtuale**. Per mostrare
chilogrammi di pellet serve una riconversione, che oggi
[DashboardPelletPanel.svelte](../src/lib/components/DashboardPelletPanel.svelte) approssima
assumendo filamento da 1.75 mm e densità PLA — un calcolo senza fondamento fisico su questa
macchina. La formula corretta è ancora da definire (Q1 in [Q&A.md](Q&A.md)).

### Comandi G-code

```
POST /printer/gcode/script?script=<comando urlencoded>
```

I pannelli in uso passano da [moonraker-gcode.ts](../src/lib/services/moonraker-gcode.ts): `runGcode()`
lancia un errore con il messaggio di Kalico se il comando è rifiutato, `sendGcode(script, titolo)`
lo trasforma in un toast di errore e restituisce `true`/`false`. Nessun pulsante ignora più un
rifiuto in silenzio. **Stop** (`CANCEL_PRINT`) chiede sempre conferma; l'emergency stop del dock no,
apposta. Lo slider ventola/luce invia il comando al rilascio, non a ogni movimento.

Comandi effettivamente inviati dall'interfaccia:

| Comando                                                                                                                                 | Origine                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PAUSE`                                                                                                                                 | `DashboardControlPanel`                                                                                                                                                                           |
| `RESUME`                                                                                                                                | `DashboardControlPanel`                                                                                                                                                                           |
| `CANCEL_PRINT`                                                                                                                          | `DashboardControlPanel`, dopo conferma                                                                                                                                                            |
| `M106 S<0-255>`                                                                                                                         | `DashboardControlPanel` / `DashboardQuickActionsPanel` — velocità ventola                                                                                                                         |
| `SET_LED LED=LED_CAMERA WHITE=<0.00-1.00>`                                                                                              | `DashboardControlPanel` / `DashboardQuickActionsPanel` / `/camera` — luce                                                                                                                         |
| `G28`                                                                                                                                   | `movementStore` — `startHoming()` (pulsante Home di `ToolheadPosition`, dietro conferma `HomingWarningModal`) e primo passo di `startExtrudeSequence()`, saltato se `homed_axes` contiene già xyz |
| `M84`                                                                                                                                   | `ToolheadPosition` — pulsante Disable motors                                                                                                                                                      |
| `G90` + `G1 Z<z> F420` / `G1 X<x> Y<y> F6000`                                                                                           | `movementStore` — `moveToolhead()` del jog di `ToolheadPosition`; salendo prima Z, scendendo prima XY                                                                                             |
| `G90` + `G1 X<centro> Y0 Z250 F3000`                                                                                                    | `movementStore` — spostamento in posizione di purge dopo l'homing                                                                                                                                 |
| `SET_HEATER_TEMPERATURE HEATER=<zona> TARGET=<°C>` + `TEMPERATURE_WAIT SENSOR=<stessa> MINIMUM=<°C>`                                    | `movementStore` — una coppia per zona dell'ugello, sulle zone lette da `/printer/objects/list`, preset PETG/PLA/Custom                                                                            |
| `SET_EXTRUDER_ROTATION_DISTANCE EXTRUDER=<prima zona> DISTANCE=<rotationVolume>` + `M83` + `G1 E<volumeMm3> F<speedMm3PerS*60>` + `M82` | `movementStore` — ultimo passo, estrusione vera e propria: la prima zona (`extruder`) è l'unica con uno stepper. **Non verificato su hardware reale**, vedi Q32 in [Q&A.md](Q&A.md)               |

Ognuno di questi script multi-linea viene inviato in **una sola chiamata**: `printer/gcode/script`
accetta più comandi separati da `\n` nello stesso `script` urlencoded, eseguiti in sequenza da
Klipper prima che la risposta HTTP torni al browser (per `TEMPERATURE_WAIT` questo significa che
la richiesta resta in attesa finché la temperatura non è raggiunta).

Proprio perché la risposta arriva a comandi eseguiti, uno status non-2xx significa che la macchina
**non** ha fatto quel che le è stato chiesto: `movementStore` lo tratta come errore e interrompe la
sequenza, invece di passare al passo successivo. Senza quel controllo un `G28` rifiutato (ugello
sporco, Kalico in `shutdown`) veniva ignorato e si andava comunque a spostare, scaldare ed estrudere
da una posizione sconosciuta. Il messaggio mostrato è quello di Kalico, letto da
`{"error": {"message": ...}}`, in un toast intitolato con il passo fallito.

La console (`/settings/console`) invia G-code arbitrario, ma via WebSocket (vedi sotto).

### Emergency stop

```
POST /printer/emergency_stop
```

È l'unica chiamata del **pulsante rosso nella dock**
([EmergencyStopButton.svelte](../src/lib/components/EmergencyStopButton.svelte)), la stessa che fa
il pulsante di Mainsail. Klipper spegne riscaldatori e motori e passa in stato `shutdown`: **non
torna operativo da solo**, l'unico modo è un firmware restart (vedi [Riavvii](#riavvii)). Per
questo il tasto è uno solo con due comportamenti — a macchina in marcia la ferma, a macchina ferma
la fa ripartire.

Il pulsante di emergenza **fisico** sulla macchina resta il dispositivo di sicurezza: questo è una
comodità per chi ha in mano il telefono, non un suo sostituto.

A differenza dei riavvii, `emergency_stop` **non uccide Moonraker**: la risposta è affidabile e un
fallimento è un fallimento vero, quindi `emergencyStop()` in
[moonraker-printer.ts](../src/lib/services/moonraker-printer.ts) controlla `res.ok` e in caso di
errore mostra un toast persistente che rimanda al pulsante fisico.

Lo stop **non chiede conferma** — come in Mainsail: un dialogo davanti a un arresto di emergenza
annulla il senso del pulsante. Il riavvio invece la chiede, perché rimette riscaldatori e motori
sotto il controllo di Kalico su una macchina che qualcuno ha fermato apposta. Non serve invece la
guardia "stampa in corso" del config editor: il riavvio compare solo quando Kalico è già fermo,
quindi non c'è più un lavoro da perdere.

Quale dei due comportamenti mostrare lo decide lo stato di Klippy letto dallo store `klippyState`
di [moonraker-notifier.ts](../src/lib/services/moonraker-notifier.ts) — nessun polling aggiuntivo,
vedi [WebSocket](#1-moonraker-notifierts--notifiche-globali). Il tasto diventa "riavvia" solo su
`shutdown` e `error`, cioè quando Klippy è vivo ma fermo; su `disconnected` il processo host non
c'è e `/printer/firmware_restart` verrebbe rifiutato, quindi resta un pulsante di stop.

### Avviso a schermo quando Kalico è fermo

Lo stesso stato che comanda il pulsante alimenta
[KlipperDownOverlay.svelte](../src/lib/components/KlipperDownOverlay.svelte): quando `klippyState`
è `shutdown`, `error` o `disconnected` (`isKlippyDown()`), le pagine operative vengono coperte da
un avviso **non chiudibile** al centro dello schermo, con il motivo riportato da Klippy
(`state_message`, nello store `klippyMessage`).

Non è un dialogo di conferma ma una constatazione: a firmware fermo i valori in dashboard sono
congelati e i comandi non fanno niente, quindi non c'è nulla da confermare e nulla da chiudere.

Due cose però non devono finirci sotto, ed è la parte che conta:

- **la dock**, per geometria — l'overlay si ferma a `bottom: 96px`, sopra la barra (alta 88px dal
  bordo inferiore). Non dipende dallo `z-index`: navigazione ed emergency stop restano cliccabili
  comunque, ed è così che si lancia il firmware restart che toglie l'avviso;
- **Settings e le sue sottopagine**, per rotta — l'overlay non compare se il percorso inizia con
  `/settings`. Log, Update e Console sono esattamente i posti in cui si va a capire _perché_
  Kalico si è fermato.

Lo `z-index` è `2900`: sopra il contenuto delle pagine, sotto le modali (`3000`) — compresa la
conferma del riavvio, che nasce dalla dock — e sotto i toast (`9999`).

### Avvio stampa

```
POST /printer/print/start?filename=<percorso urlencoded relativo a gcodes/>
```

Inviato da [PrintStartWizard.svelte](../src/lib/components/PrintStartWizard.svelte) solo
all'ultimo step del wizard aperto dal pulsante **Print** nel popup dettagli file. `filename` è
`item.filepath`, già relativo alla root `gcodes` (vedi sezione File più sotto).

### File

Tutto in [moonraker-files.ts](../src/lib/services/moonraker-files.ts):

| Operazione           | Chiamata                                                                               |
| -------------------- | -------------------------------------------------------------------------------------- |
| Elenco directory     | `GET /server/files/directory?path=<path>`                                              |
| Metadati file        | `GET /server/files/metadata?filename=<path>`                                           |
| Download / thumbnail | `GET /server/files/<path>`                                                             |
| Upload               | `POST /server/files/upload` (multipart: `file`, `root=gcodes`, `path=<sottocartella>`) |
| Sposta / rinomina    | `POST /server/files/move` (JSON: `source`, `dest`)                                     |
| Elimina file         | `DELETE /server/files/<path>`                                                          |
| Elimina cartella     | `DELETE /server/files/directory?path=<path>&force=true`                                |
| Crea cartella        | `POST /server/files/directory?path=<path>`                                             |

Nota su rinomina e spostamento: usano entrambi `/server/files/move`, perché per Moonraker
rinominare è spostare verso un nome diverso nella stessa cartella.

I percorsi vengono codificati **segmento per segmento** (`split('/')` + `encodeURIComponent`
su ogni parte), per non trasformare gli slash in `%2F` e conservare la struttura del path.

### Log

Tutto in [moonraker-logs.ts](../src/lib/services/moonraker-logs.ts), usato da
[`/settings/log`](../src/routes/settings/log/+page.svelte):

| Operazione             | Chiamata                                  |
| ---------------------- | ----------------------------------------- |
| Download log Klipper   | `GET /server/files/klippy.log`            |
| Download log Moonraker | `GET /server/files/moonraker.log`         |
| Download log Crowsnest | `GET /server/files/logs/crowsnest.log`    |
| Pulisci log            | `POST /server/logs/rollover` (JSON: `{}`) |

Klipper e Moonraker usano il percorso "legacy" **senza** prefisso `logs/`: è un alias che
Moonraker risolve verso il file di log realmente configurato, qualunque sia il suo nome su
disco. Necessario perché su questo parco macchine Kalico scrive `kalico.log`, non `klippy.log`
— la rotta "moderna" `GET /server/files/logs/klippy.log` risponde **404** perché nella
directory non esiste alcun file con quel nome esatto (verificato con `GET
/server/files/list?root=logs` su una macchina reale). Crowsnest non ha un alias legacy
(Moonraker non lo gestisce), quindi va letto dalla root `logs` con il suo nome letterale.

Il download passa da `fetch` + `Blob` + link temporaneo (non un semplice `<a href>`), per poter
mostrare un toast d'errore se il file non esiste invece di far navigare il browser su una
pagina d'errore.

Il pulsante "Clear logs" non chiede quale log pulire: chiama sempre `rollover` **senza** il
campo `application`, che di default ruota **Klipper e Moonraker**. Passare
`{"application": "all"}` sembrerebbe l'opzione esplicita corretta stando alla documentazione
Moonraker, ma su Moonraker v0.10.x viene rifiutato con `400 Unknown application all`: omettere
il campo è l'unico modo verificato per ottenere il rollover di entrambi. Crowsnest resta fuori
in entrambi i casi — Moonraker non ha un meccanismo di rollover per log di terze parti, quindi
il file `crowsnest.log` resta intatto dopo la pulizia.

Effetto collaterale osservato su hardware reale: il rollover di Klipper fa ripartire il
servizio systemd di Kalico per rilasciare l'handle sul file di log, quindi durante la pulizia
compare per un istante un toast "Kalico disconnected" — non è un errore. Moonraker rifiuta
comunque il rollover se una stampa è in corso.

### History

Tutto in [moonraker-history.ts](../src/lib/services/moonraker-history.ts), usato da
[`/settings/history`](../src/routes/settings/history/+page.svelte):

| Operazione                  | Chiamata                                            |
| --------------------------- | --------------------------------------------------- |
| Elenco job (paginato)       | `GET /server/history/list?limit=&start=&order=desc` |
| Elimina un job              | `DELETE /server/history/job?uid=<job_id>`           |
| Elimina tutta la cronologia | `DELETE /server/history/job?all=true`               |

Elenco a scorrimento infinito, pagine da 20 job più recenti prima (`order=desc`), stesso
pattern dell'`IntersectionObserver` già usato dal browser file
([PrintList.svelte](../src/lib/components/PrintList.svelte)): il sentinel in fondo alla lista
carica la pagina successiva quando entra in viewport. Il filtro per stato (**All / Completed /
Cancelled / Error**) è lato client sui job già scaricati, non un parametro della chiamata —
Moonraker non offre un filtro server-side su `status`, quindi cambiare tab non rifà la
richiesta, allarga solo l'elenco già in mano se l'utente scorre oltre.

Lo stato di ogni job (`status`) è uno fra `completed`, `cancelled`, `error`,
`klippy_shutdown`, `klippy_disconnect`, `interrupted`, `server_exit`, `in_progress`. La
sottopagina raggruppa tutto ciò che non è `completed` o `cancelled` sotto **Error**;
`in_progress` non appartiene a nessuna tab (compare solo nella tab **All**, se una stampa è a
metà mentre la pagina è aperta) perché una stampa in corso non è ancora storia.

**Thumbnail.** Ogni job porta il proprio `metadata` (stessa forma di
`GET /server/files/metadata`, vedi [Thumbnail: due strategie](#thumbnail-due-strategie)), quindi
il thumbnail si costruisce con lo stesso `getThumbnailUrl()` di
[moonraker-files.ts](../src/lib/services/moonraker-files.ts), usando come directory quella del
file del job (`gcodes/<cartella-del-file>`). Se il job non ha metadati (file mai scansionato o
già cancellato) o non ha thumbnail, si ricade sull'immagine d'errore generica, senza tentare
l'estrazione dal G-code come fa invece il browser file — qui il file spesso non esiste più.

**Reprint.** Il popup dettaglio riusa lo stesso
[PrintStartWizard.svelte](../src/lib/components/PrintStartWizard.svelte) del browser file, sul
`filename` del job. Il pulsante è disabilitato se `job.exists` è `false`, cioè se il file
sorgente è stato cancellato dopo la stampa.

**Cronologia e totali sono due cose separate in Moonraker.** Cancellare job da qui non tocca i
totali aggregati (`total_jobs`, `total_print_time`, …) mostrati in
[Statistics](#statistics), e viceversa il **Reset** di quella pagina non svuota questo elenco.

### Preferenze di GingerView

| Endpoint                                                                 | Usato da                  | Scopo                                        |
| ------------------------------------------------------------------------ | ------------------------- | -------------------------------------------- |
| `GET /server/database/item?namespace=gingerview&key=temperature_presets` | `temperaturePresetsStore` | Legge i preset di temperatura personalizzati |
| `POST /server/database/item`                                             | `temperaturePresetsStore` | Salva l'elenco intero, a ogni modifica       |

Le preferenze stanno nel database di Moonraker, namespace `gingerview`, e non nel browser: sono
della macchina, quindi ogni telefono, tablet o computer che si collega vede la stessa.

La modalità Simple/Advanced è stata tolta: l'interfaccia è sempre quella che prima era la
modalità advanced. La chiave `ui_mode`, se una stampante l'ha già salvata, non viene più letta.

- **Dashboard, card temperature**: il disegno dell'estrusore (zone, ugello e piatto) diventa un
  pulsante. Il tocco apre `TemperaturePresetsSheet`, l'elenco dei preset: un tocco su un preset lo **applica subito**
  (un `SET_HEATER_TEMPERATURE` per zona più il piatto, `applyHeaterTargets`) e chiude; **Turn all
  off** spegne tutto. L'ultima voce, **Custom**, apre `ExtruderTemperatureModal`: target libero per
  ogni zona (0–300 °C, vuoto o 0 = spenta) e per il piatto (0–110 °C), applicato solo con
  **Apply**.

**Scalda o si raffredda.** Ogni banda della card (zona dell'ugello o piatto) mostra dove sta
andando, con
[heater-trend.ts](../src/lib/utils/heater-trend.ts) e
[HeaterTrendIcon.svelte](../src/lib/components/HeaterTrendIcon.svelte). Si decide dal target e non
dalla variazione nel tempo, così le oscillazioni a regime non fanno tremolare l'icona:

| Stato     | Quando                                                        | Banda                                      |
| --------- | ------------------------------------------------------------- | ------------------------------------------ |
| `heating` | target > 0, temperatura sotto di più di 5 °C                  | bordo e numero rossi, freccia su che sale  |
| `ready`   | target > 0, entro ±5 °C                                       | piena rossa, nessuna icona                 |
| `cooling` | target > 0 più basso di oltre 5 °C, o spenta ma sopra i 50 °C | bordo e numero blu, freccia giù che scende |
| `idle`    | spenta e sotto i 50 °C                                        | grigia, nessuna icona                      |

Con "riduci movimento" le frecce restano ferme. L'`aria-label` di ogni banda dice lo stato
("Zone 3: 189°, cooling down to 150°").

**Preset di temperatura.** Nell'elenco del primo popup il preset che coincide con i target
attuali della macchina è segnato **Active**; sotto c'è il link "Manage presets" verso Settings.

- **Di base**: PLA (Z1 170 °C, Z2–Z4 200 °C, piatto 50 °C) e PETG (Z1 180 °C, Z2 220 °C,
  Z3–Z4 240 °C, piatto 80 °C). Le zone vengono dai `materialPresets` di Heat & Extrude in
  `movementStore.ts` (`zonesC`, una per zona), che hanno anche `bedC`; non si salvano né si
  modificano.
- **Personalizzati**: si creano solo da Settings. Chiave `temperature_presets`, un array di
  `{ id, name, zones: { extruder: 230, extruder1: 240, … }, bed }` (0 = spenta), riletto a ogni
  apertura del popup e della pagina. Si gestiscono da
  [`/settings/temperature-presets`](../src/routes/settings/temperature-presets/+page.svelte):
  nuovo, modifica, elimina. Nomi unici senza distinguere maiuscole (PLA/PETG compresi). Se il
  salvataggio fallisce l'elenco torna com'era e compare un toast.
- Un preset salvato su una macchina con meno zone spegne quelle che non conosce.

Il database si legge e si scrive con
[moonraker-database.ts](../src/lib/services/moonraker-database.ts) (`getDbItem` / `setDbItem`).

### Telecamera

La telecamera è un accessorio e passa tutta da Moonraker
([camera.ts](../src/lib/services/camera.ts)); G2-Service non c'entra.

| Endpoint                                                    | Chi lo chiama                     | Scopo                                                          |
| ----------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------- |
| `GET /machine/peripherals/video`                            | `/settings/camera`                | Le webcam collegate, con formati e risoluzioni                 |
| `GET /server/database/item?namespace=gingerview&key=camera` | `cameraStore`, `/settings/camera` | Le impostazioni salvate                                        |
| `POST /server/database/item` (chiave `camera`)              | `/settings/camera`                | Salva le impostazioni                                          |
| `POST /server/files/upload` (`config/crowsnest.conf`)       | `/settings/camera`                | Riscrive la configurazione di Crowsnest                        |
| `POST /machine/services/restart?service=crowsnest`          | `/settings/camera`                | Riavvia lo streamer dopo una modifica (`stop` se la si spegne) |

- **Quali dispositivi sono webcam.** Il Raspberry espone come V4L2 anche codec e ISP interni
  (`bcm2835-*`): si tengono solo i dispositivi con `VIDEO_CAPTURE` e almeno un formato con
  risoluzioni. Le risoluzioni proposte sono quelle del formato `MJPG`, che lo streamer inoltra
  senza ricodificare. In `crowsnest.conf` finisce `path_by_id`, stabile tra un riavvio e
  l'altro a differenza di `/dev/video0`.
- **`crowsnest.conf` è generato per intero**, mai modificato a pezzi: `[crowsnest]` e, se la
  telecamera è accesa, un solo `[cam 1]` in `ustreamer` sulla porta 8080 (quella del proxy
  `/webcam/`). Spenta, il file non ha nessuna `[cam]` e Crowsnest viene fermato.
- **Chiave `camera`**: `{ enabled, device, resolution, fps, flipHorizontal, flipVertical, rotation }`.
  È quella che decide se il dock ha la pagina Camera. Si scrive per ultima: se la scrittura
  del file o il riavvio falliscono, il menu non promette una telecamera che non c'è.
- **Capovolgimento e rotazione sono del browser** (CSS sull'`<img>`, in
  [CameraStream.svelte](../src/lib/components/CameraStream.svelte)): cambiarli non riavvia
  Crowsnest. `rotation` è in gradi orari (0, 90, 180, 270); di lato l'immagine viene disegnata
  con larghezza e altezza scambiate e poi girata, così resta intera nel suo riquadro.
- Dopo un riavvio lo streamer impiega qualche secondo ad aprire la webcam: la pagina prova
  `/webcam/?action=snapshot` per 15 secondi prima di dire che non risponde.
- Crowsnest non si accorge di una webcam collegata a caldo: dopo averla collegata serve un
  salvataggio dalla pagina (che lo riavvia) o un riavvio della stampante.

### Statistics

Tutto in [moonraker-statistics.ts](../src/lib/services/moonraker-statistics.ts), usato da
[`/settings/statistics`](../src/routes/settings/statistics/+page.svelte):

| Operazione                      | Chiamata                            |
| ------------------------------- | ----------------------------------- |
| Totali dei job stampati         | `GET /server/history/totals`        |
| Reset dei totali                | `POST /server/history/totals/reset` |
| Informazioni hardware/sistema   | `GET /machine/system_info`          |
| Utilizzo risorse in tempo reale | `GET /machine/proc_stats`           |
| Stato del server                | `GET /server/info`                  |

Quattro chiamate indipendenti, lette in `Promise.all` e mai fallite insieme: ogni sezione della
pagina mostra `--` sui propri campi se la sua chiamata va storta, senza bloccare le altre. Il
pulsante **Refresh** in testata rilancia tutte e quattro; `/machine/proc_stats` viene inoltre
ripetuta da sola ogni 3 secondi mentre la pagina resta aperta, perché è l'unica sezione
realmente "live" (uso CPU, memoria, temperatura, banda di rete) — le altre tre (totali job,
hardware, stato server) cambiano solo su eventi che l'utente stesso innesca (una stampa finita,
un riavvio), quindi non serve pollarle.

`total_memory`, `system_memory` e le cifre di memoria dei processi Moonraker arrivano in **kB**
(non KiB nonostante il nome, è la convenzione di Moonraker), formattate da `formatKib()`. Le
cifre di banda di rete (`rx_bytes`/`tx_bytes`) sono invece byte veri, formattate da
`formatBytes()`. I tipi in [types/statistics.ts](../src/lib/types/statistics.ts) hanno quasi
tutti i campi opzionali perché `system_info` e `proc_stats` cambiano struttura fra piattaforme
(un host non-Raspberry Pi non ha `throttled_state` né `cpu_temp`, per dire).

Il pulsante **Reset** (sopra la sezione "Print jobs") chiama `history/totals/reset` dietro
conferma: azzera `total_jobs`, `total_time`, `total_print_time`, `total_filament_used`,
`longest_job` e `longest_print`, senza toccare la cronologia dei singoli job in
`/settings/history`, che restano due cose separate in Moonraker.

### Update manager

Tutto in [moonraker-update.ts](../src/lib/services/moonraker-update.ts), usato da
[`/settings/update`](../src/routes/settings/update/+page.svelte):

| Operazione                        | Chiamata                                                                |
| --------------------------------- | ----------------------------------------------------------------------- |
| Stato di tutti i componenti       | `GET /machine/update/status`                                            |
| Check update (interroga i remoti) | `POST /machine/update/refresh` (JSON: `{name?}`)                        |
| **Update all**                    | `POST /machine/update/upgrade` (JSON: `{}`, cioè `name` omesso = tutto) |
| Soft / hard recovery              | `POST /machine/update/recover` (JSON: `{name, hard}`)                   |

**L'aggiornamento è solo totale, per scelta.** `upgrade` accetta un `name` per aggiornare un
singolo componente, ma l'interfaccia non lo usa: c'è un unico pulsante **Update all** e
`startUpgrade()` viene sempre chiamata senza argomenti. Il parametro resta supportato dal
servizio per non chiudere la porta, ma nessuna riga dell'elenco ha un proprio pulsante Update.

**Il rollback non è esposto.** `POST /machine/update/rollback` esiste in Moonraker ma non viene
chiamato da nessuna parte, e nell'interfaccia non c'è alcun modo di tornare alla versione
precedente. Il campo `rollback_version` viene ricevuto e ignorato.

**L'aggiornamento di sistema non è un endpoint a parte.** I pacchetti del sistema operativo
sono l'elemento `system` dentro `version_info`, un updater che incapsula apt: "aggiorna il
sistema" e "aggiorna un programma" sono la stessa `upgrade` con un `name` diverso. Gli endpoint
storici dedicati (`/machine/update/full`, `/system`, `/klipper`, `/moonraker`, `/client`) sono
deprecati dall'API 1.5.0 e non vengono usati.

`status` legge lo stato in cache e non contatta GitHub; `refresh` invece sì, e consuma il rate
limit anonimo (60 richieste/ora), motivo per cui è legato solo al pulsante **Check for updates**
e non a un polling. Restituisce **503** se un update o una stampa sono in corso, o se
l'update manager non ha finito di inizializzarsi.

`version_info` contiene una voce per componente, di tipo diverso a seconda di come è configurato
in `moonraker.conf` (`system`, `git_repo`, `web`, `zip`, `python`). I campi non sono gli stessi
per tutti, quindi [types/update.ts](../src/lib/types/update.ts) li modella come un'unica
interfaccia con tutto opzionale tranne `name` — funziona anche con versioni di Moonraker più
vecchie, che semplicemente omettono le chiavi recenti.

Su una macchina reale (Moonraker v0.10.0) le voci presenti sono `system`, `klipper`,
`moonraker`, `mainsail`, `mainsail-config`, `crowsnest` e `GingerView`.

**Le operazioni sono richieste lunghe.** `upgrade` e `recover` rispondono solo a
lavoro concluso — minuti, per un aggiornamento di sistema. Per questo il proxy nginx alza
`proxy_read_timeout` (vedi [06 — Il proxy](06-deploy.md#il-proxy)) e la pagina non tratta mai
una richiesta fallita come un aggiornamento fallito: se `status.busy` è ancora `true`, continua
a seguire l'operazione in polling finché non si esaurisce.

**Se ad aggiornarsi è GingerView, la pagina si ricarica da sola.** L'update sostituisce i file
che nginx serve, ma la scheda aperta continua a eseguire il bundle caricato prima: senza reload
si resterebbe sulla versione vecchia fino al successivo refresh manuale. A fine operazione la
pagina guarda quali componenti hanno mandato `complete: true` e, se fra questi c'è la voce
`GingerView` (il nome della sezione `[update_manager GingerView]` scritta da `install.sh`,
confrontato senza distinzione di maiuscole), fa partire un conto alla rovescia di 5 secondi
nella modale del log e poi chiama `location.reload()`; il pulsante della modale diventa
**Reload now** e ricarica subito. Il countdown serve solo a non far sparire il log da sotto gli
occhi di chi lo sta leggendo. Basta un reload normale perché il site nginx serve `index.html`
con `no-store` (vedi [06 — Il proxy](06-deploy.md#il-proxy)), quindi l'entry point viene
riscaricato e con lui gli asset con hash nuovo. In questo caso il ricaricamento dello stato a
fine operazione viene saltato: aggiornerebbe dei numeri dentro un bundle già obsoleto.

**La recovery è derivata, non sempre offerta.** È l'unica azione presente sulla singola riga, e
compare solo quando Moonraker segnala `is_valid: false`, `corrupt`, `detached` o `is_dirty` —
cioè quando `Update all` da solo non può risolvere. Passa da una modale di conferma che dice
cosa si perde.

L'elenco mostra **solo nome, versione e stato**: non c'è un pannello espandibile con i dettagli.
`commits_behind` (il changelog), `package_list` (i pacchetti apt in attesa), `warnings` e
`anomalies` vengono ricevuti ma non visualizzati. I tipi in
[types/update.ts](../src/lib/types/update.ts) restano completi perché descrivono il payload, non
l'interfaccia.

Attenzione a non confondere i flag con i messaggi: sulla macchina di prova `klipper` riporta
`warnings: ["Repo is corrupt"]` pur avendo `corrupt: false` e `is_valid: true` — è un residuo
testuale, dovuto al fatto che il repo è Kalico (`KalicoCrew/kalico` su `main`) e non il Klipper
ufficiale, come dicono le `anomalies`. Le decisioni si prendono **sui flag** e mai sulle
stringhe: fidarsi di quel `warnings` significherebbe proporre una recovery su un repo sano.

### Config editor

Tutto in [moonraker-config.ts](../src/lib/services/moonraker-config.ts), usato da
[`/settings/config-editor`](../src/routes/settings/config-editor/+page.svelte):

| Operazione                         | Chiamata                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------- |
| Elenco di una cartella             | `GET /server/files/directory?path=config[/sottocartella]`                              |
| Lettura di un file                 | `GET /server/files/config/<percorso>?t=<timestamp>`                                    |
| Scrittura di un file               | `POST /server/files/upload` (multipart: `file`, `root=config`, `path=<sottocartella>`) |
| Download                           | `GET /server/files/config/<percorso>`                                                  |
| Crea cartella / rinomina / elimina | le funzioni generiche di [moonraker-files.ts](../src/lib/services/moonraker-files.ts)  |

**Non esiste un endpoint "config".** La cartella di configurazione della stampante è
semplicemente la **root `config`** del file manager, quindi sfogliarla e modificarla usa le
stesse chiamate dei G-code: leggere un file è un download, salvarlo è un upload che sovrascrive.
`config` e `gcodes` sono le uniche due root scrivibili, e `config` può essere configurata in
sola lettura: la pagina legge `root_info.permissions` e se non contiene `w` si blocca da sola
invece di far fallire il salvataggio.

Nell'upload `root` e `path` sono **due campi separati**, e `path` è la sottocartella _relativa
alla root_: `config/macros/park.cfg` si scrive come `root=config`, `path=macros`, nome file
`park.cfg`. Moonraker crea le sottocartelle mancanti.

La lettura porta un `?t=<timestamp>`: per il browser è il download di un file statico, quindi
senza cache-buster una riapertura subito dopo il salvataggio può legittimamente essere servita
dalla cache restituendo la versione appena sostituita.

**L'albero è pigro.** `fetchConfigDirectory()` elenca **una cartella per volta**: una cartella
mai aperta non costa niente. È il contrario di `fetchDirectoriesRecursive()` per i G-code, che
all'apertura del dialogo "sposta" scarica l'albero intero perché la tendina delle destinazioni
le deve elencare tutte: lì la ricorsione visita **i figli di ogni livello in parallelo**, quindi
il costo in attesa è la profondità dell'albero, non il numero di cartelle. Le voci che iniziano
con `.` (i backup `.moonraker_backup`,
`.git`) vengono nascoste: sono bookkeeping di Moonraker, non file da modificare a mano.

**L'editor è CodeMirror 6**, come in Mainsail e Fluidd, incapsulato in
[CodeEditor.svelte](../src/lib/components/CodeEditor.svelte): numeri di riga, undo/redo,
ricerca (`Ctrl`/`Cmd`+`F`), piegatura del codice e parentesi abbinate. Il tasto Tab indenta di
4 spazi invece di spostare il fuoco, e `Ctrl`/`Cmd`+`S` salva — quest'ultimo resta gestito
dalla pagina, CodeMirror non intercetta la combinazione.

La dipendenza è ammessa proprio perché la pagina è **di sviluppo e da PC**: i ~145 kB gzip di
CodeMirror stanno tutti nel chunk della rotta, che il resto dell'applicazione non carica mai
(vedi [Il config editor va disattivato in produzione](07-stato-attuale.md#il-config-editor-va-disattivato-in-produzione)).
Quando la pagina verrà rimossa se ne va anche la dipendenza.

#### Evidenziazione della sintassi

Il modo per i `.cfg` è scritto a mano in
[klipper-config-language.ts](../src/lib/editor/klipper-config-language.ts) perché **il formato
Klipper non è un INI** e nessun modo pronto lo copre:

- oltre a `[sezione]`, `chiave: valore` e commenti `#` / `;`, ogni opzione lasciata **senza
  valore apre un blocco indentato** (`gcode:`, `points:`), che finisce alla prima riga con del
  contenuto indentata quanto o meno dell'opzione che l'ha aperto — le righe vuote restano dentro;
- i blocchi delle opzioni che contengono G-code (`gcode`, `*_script`, i template) prendono
  l'evidenziazione dei comandi: nome del comando, parametri `HEATER=` e la forma `X10` / `F3000`;
- dentro c'è **Jinja2 con le delimitazioni di Klipper**, che usa la graffa singola
  (`{ params.X }`) invece della doppia: il tokenizer riconosce `{% %}`, `{{ }}` e `{ }`, le
  parole di controllo (`if`, `for`, `set`, …) e i nomi che Klipper inietta (`printer`, `params`).

Nell'intestazione `[gcode_macro START_PRINT]` il **tipo** e il **nome dell'istanza** sono
colorati diversamente. I valori vengono presi come token interi e non carattere per carattere:
altrimenti le cifre dentro un nome di pin (`PF13`) o dentro un percorso (`/dev/serial/...`)
verrebbero lette come numeri.

`.conf` (il config di Moonraker) condivide lo stesso modo, `.json` usa `@codemirror/lang-json`,
tutto il resto (`.md`, `.txt`) resta testo semplice.

### Riavvii

| Operazione        | Chiamata                         | Effetto                                                                         |
| ----------------- | -------------------------------- | ------------------------------------------------------------------------------- |
| Firmware restart  | `POST /printer/firmware_restart` | Riavvia Klipper **e gli MCU**, ricaricando la configurazione della stampante    |
| Host restart      | `POST /printer/restart`          | Ricarica solo Klippy sull'host, senza resettare gli MCU                         |
| Moonraker restart | `POST /server/restart`           | Riavvia il servizio Moonraker, necessario dopo aver modificato `moonraker.conf` |

Sono le stesse tre opzioni di Mainsail, con lo stesso default: **`firmware_restart`**, l'unico
che ricarica anche la configurazione degli MCU e quindi applica davvero la maggior parte delle
modifiche a `printer.cfg`.

I tre riavvii **non stanno in `moonraker-config.ts`** ma in
[moonraker-printer.ts](../src/lib/services/moonraker-printer.ts), insieme all'emergency stop:
sono comandi della stampante, non del config editor, e il firmware restart è anche il modo in cui
il pulsante nella dock recupera una macchina fermata (vedi
[Emergency stop](#emergency-stop)).

Il riavvio è **suggerito al salvataggio e attivabile a mano**. Dopo un salvataggio la pagina
mostra un banner con il riavvio adatto al file salvato — `moonraker.conf` chiede il riavvio di
Moonraker, un `.cfg` il firmware restart — ma non lo esegue: decidere _quando_ riavviare spetta
all'operatore. In cima alla pagina ci sono comunque una tendina e un pulsante **Restart** per
lanciare uno qualsiasi dei tre in qualunque momento, dietro conferma.

**I riavvii sono bloccati durante una stampa.** Klipper accetta `FIRMWARE_RESTART` anche a
stampa in corso e perde il lavoro, e Moonraker non lo impedisce: il divieto sta
nell'interfaccia. La pagina interroga `print_stats.state` insieme a `/printer/info` e, se è
`printing` o `paused`, disabilita la tendina, il pulsante **Restart** e **Save & restart**
mostrando il motivo — è la stessa guardia della pagina Update. Il **salvataggio** resta
permesso: scrivere un file non tocca la stampa in corso, è il riavvio che la interrompe.

**La richiesta di riavvio non ha una risposta affidabile.** Tutti e tre gli endpoint uccidono la
connessione che sta servendo la richiesta: la `fetch` può fallire, o restare appesa e poi
fallire, anche se il riavvio è stato accettato. `requestRestart()` quindi **ignora l'esito**
della richiesta, e l'esito vero si legge dopo, con `waitForKlipperReady()` che interroga
`GET /printer/info` ogni 2 secondi (fino a 90) finché Klippy esce da `startup`. È lì che emerge
una configurazione rotta: Klippy torna in stato `error` con l'errore di parsing in
`state_message`, che la pagina mostra in un toast.

### Thumbnail: due strategie

1. **Percorso dai metadati** — se il file dichiara `thumbnails`, `getThumbnailUrl()` sceglie
   quella di area maggiore e ne compone l'URL.
2. **Estrazione dal G-code** — `extractThumbnailFromGcode()` scarica **solo i primi 32 KB**
   del file con un header `Range: bytes=0-32767`, cerca il blocco
   `; thumbnail begin WxH N ... ; thumbnail end`, ripulisce i prefissi `;` e ricompone il
   base64 in un data URI PNG.

Se entrambe falliscono si usa il placeholder [static/error-thumbnail.png](../static/error-thumbnail.png).

## WebSocket

Ci sono **quattro** utilizzi distinti del WebSocket, che non condividono una connessione comune.

### 1. `moonraker-notifier.ts` — notifiche globali

Attivato da `<MoonrakerNotifier />` nel layout, quindi sempre attivo.

All'apertura si identifica con:

```json
{
	"jsonrpc": "2.0",
	"method": "server.connection.identify",
	"params": { "client_name": "GingerView", "version": "0.0.1", "type": "web", "url": "..." },
	"id": 1234567890
}
```

Notifiche gestite:

| Metodo                       | Azione                                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `notify_klippy_ready`        | toast di successo, `klippyState = 'ready'`                                                                      |
| `notify_klippy_shutdown`     | recupera `state_message` da `/printer/info` e mostra un toast di errore persistente, `klippyState = 'shutdown'` |
| `notify_klippy_disconnected` | toast di errore persistente, `klippyState = 'disconnected'`                                                     |
| `notify_proc_stat_update`    | estrae `moonraker_stats.warnings`, deduplicati tramite un `Set`                                                 |

Riconnessione a 1, 2, 3, 5 secondi (l'ultima si ripete), senza limite di tentativi. Il socket è
anche la **sentinella della stampante**: vedi [Stampante offline](#stampante-offline).

### Stampante offline

Il WebSocket del notifier è aperto su ogni pagina per tutta la sessione, quindi è lui a dire se la
stampante — il Raspberry, non Kalico — risponde. Lo store `printerOnline` (con
`nextRetryAt`) passa a `false` quando la connessione resta giù per più di **5 secondi**: la
tolleranza assorbe i riavvii di Moonraker (aggiornamenti, cambi di config), che fanno cadere il
socket per un secondo o due.

Tre modi in cui la connessione si perde, tre modi di accorgersene:

- **spegnimento pulito** (il Pi si spegne, Moonraker chiude il socket): `onclose` immediato;
- **spina staccata o rete caduta**: il socket resta "aperto" finché TCP non si arrende, anche per
  minuti. Il notifier manda un `server.info` ogni 5 secondi e, se per 12 secondi non arriva niente
  (né risposta né notifica), considera la stampante sparita da quando è arrivato l'ultimo messaggio;
- **host spento al momento del tentativo**: un `new WebSocket` verso un indirizzo muto può restare
  in CONNECTING per oltre un minuto, quindi ogni tentativo ha un timeout di 5 secondi.

Al ritorno in primo piano di una tab (telefono sbloccato) il controllo è immediato, senza aspettare
il battito successivo.

Quando la stampante va offline, `klippyState` torna a `''` e i toast `klipper` vengono tolti: valevano
per una macchina che non c'è più (lo spegnimento annuncia sempre un `notify_klippy_disconnected`).
Alla riconnessione `refreshKlippyState()` racconta lo stato attuale.

[PrinterOfflineOverlay.svelte](../src/lib/components/PrinterOfflineOverlay.svelte), montato nel
layout, mostra una schermata **bloccante** che copre tutto — dock, Settings e toast compresi
(`z-index: 10100`). A differenza di `KlipperDownOverlay` qui non c'è una via d'uscita da lasciare
scoperta: ogni pagina parla con Moonraker. Il pulsante "Try now" serve a non aspettare il
prossimo tentativo; la schermata sparisce da sola appena la connessione torna. Finché è a schermo, `KlipperDownOverlay` e `StaleDataBanner` tacciono.

**Simularla in sviluppo.** Con `npm run dev` la console del browser espone `gingerview.offline()`
(stampante spenta: schermata dopo ~5 s), `gingerview.offline('unplug')` (spina staccata: il socket
resta aperto ma muto, schermata dopo 12–17 s) e `gingerview.online()`. Il guasto finto passa dagli
stessi percorsi di quello vero: i tentativi falliscono finché non si chiama `online()`. Nella build
di produzione i comandi non ci sono.

All'avvio, `fetchAndDisplayWarnings()` legge `/server/info` e mostra come toast persistenti
i `warnings`, i `failed_components` e l'eventuale stato `error`/`shutdown` di Klippy.

**Toast che si chiudono da soli quando la condizione rientra.** I toast persistenti che descrivono
uno stato, e non un evento, hanno una chiave (`key` in
[toastStore.ts](../src/lib/stores/toastStore.ts)). Un toast nuovo con la stessa chiave sostituisce
il vecchio invece di accumularsi, e `toastActions.resolve(key)` lo chiude:

| Chiave                           | Toast                                                                    | Si chiude quando                                                       |
| -------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `klippy-state`                   | Kalico error / shut down / disconnected, "non è tornato" dopo un riavvio | `klippyState` torna `ready`                                            |
| `moonraker-warning:<testo>`      | avviso di `/server/info`                                                 | sparisce da `/server/info`, riletto a ogni riconnessione del WebSocket |
| `moonraker-component:<nome>`     | componente che non si è caricato                                         | come sopra (di solito dopo un riavvio di Moonraker)                    |
| `moonraker-stat-warning:<testo>` | avviso in `notify_proc_stat_update`                                      | esce dalla lista nella notifica successiva                             |

Un avviso chiuso a mano mentre la condizione persiste non viene riproposto alla riconnessione. Gli
errori legati a un'azione (comando rifiutato, upload fallito, …) restano eventi singoli e si chiudono
dopo 8 secondi.

**Gli store `klippyState` e `klippyMessage`.** Oltre ai toast, il notifier tiene lo stato di Klippy
in uno store esportato (`'' | 'ready' | 'startup' | 'shutdown' | 'error' | 'disconnected'`) e, se
Klippy è fermo, il suo `state_message` in un secondo store. Servono al pulsante di
[emergency stop](#emergency-stop) — fermare o far ripartire — e all'
[avviso a schermo](#avviso-a-schermo-quando-kalico-è-fermo), e stanno qui perché il notifier è
montato nel layout e riceve già le notifiche: nessuna seconda connessione, nessun polling in più.
Vengono riallineati con `refreshKlippyState()` all'avvio e a **ogni (ri)connessione** del
WebSocket — quello che è successo mentre la socket era giù non è stato annunciato a nessuno.

Il motivo (`state_message`) si legge da `/printer/info`, quindi solo negli stati `shutdown` ed
`error`: se il processo host è `disconnected` non c'è nessuno a cui chiederlo.

### 2. `/settings/console` — terminale G-code

Apre una connessione propria su `config.moonrakerWsUrl` e invia:

```json
{ "jsonrpc": "2.0", "method": "printer.gcode.script", "params": { "script": "<comando>" }, "id": ... }
```

Le risposte arrivano come `notify_gcode_response`; le righe vengono ripulite dai prefissi
`//` e `;` e gli `ok` vengono scartati. Massimo **3 tentativi** di connessione, timeout di
5 secondi, riconnessione manuale tramite pulsante. Cronologia comandi navigabile con le frecce.

### 3. `/settings/update` — output degli aggiornamenti

Aperta da `connectUpdateSocket()` in
[moonraker-update.ts](../src/lib/services/moonraker-update.ts) e viva solo finché la pagina
Update è montata. Si identifica come il notifier e ascolta due notifiche:

| Metodo                    | Payload                                         | Azione                                                                                   |
| ------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `notify_update_response`  | `application`, `proc_id`, `message`, `complete` | Aggiunge la riga al log della modale; `complete: true` segna la fine per quel componente |
| `notify_update_refreshed` | lo stesso oggetto di `/machine/update/status`   | Aggiorna l'elenco in pagina, ma **solo se non c'è un'operazione in corso**               |

Non riusa la connessione del notifier perché quella non espone un meccanismo di
sottoscrizione, e l'output degli aggiornamenti interessa solo a questa pagina. Riconnessione a
5 secondi, senza limite di tentativi — serve perché aggiornare Moonraker lo fa riavviare, e la
connessione cade a metà operazione.

### 4. `moonraker-subscription.ts` — stato della stampante

Aperta al primo pannello che si iscrive e viva per tutta la sessione. Si identifica come il
notifier, poi manda `printer.objects.subscribe` e riceve `notify_status_update`. È l'argomento
della sezione [Stato in push](#stato-in-push).

Non riusa la connessione del notifier per la stessa ragione della `/settings/update`: la
sottoscrizione è una proprietà della connessione, e una connessione che serve a due padroni —
uno che ascolta e basta, uno che sottoscrive e va riallineato a ogni cambio di pannelli — è più
difficile da tenere corretta di due connessioni che fanno una cosa ciascuna.

## Stato in push

Lo stato degli oggetti Klipper non si interroga: si sottoscrive. `printer.objects.subscribe`
sul WebSocket dichiara una volta cosa interessa, e da lì in poi Moonraker manda un
`notify_status_update` **solo quando qualcosa cambia**, con dentro i soli campi cambiati. Con la
macchina ferma il traffico è quasi nullo; mentre stampa i numeri si muovono al passo di Klipper
invece che a quello di un timer.

La sottoscrizione è una proprietà della **connessione**: Moonraker ne tiene una sola per
WebSocket e ogni `subscribe` sostituisce la precedente.
[moonraker-subscription.ts](../src/lib/services/moonraker-subscription.ts) è quindi il registro
unico dei pannelli attivi — tiene l'unione di quello che chiedono, la rimanda a ogni cambio di
scena e ridistribuisce a ciascuno la sua fetta:

| Elemento              | Ruolo                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------- |
| registro dei pannelli | un'iscrizione per nome (`dashboard-flow`, `movement-toolhead`, …), con gli oggetti che vuole  |
| unione                | quello che si chiede davvero a Moonraker; chi vuole un oggetto intero vince sui campi singoli |
| cache dello stato     | l'ultimo valore noto di ogni oggetto, campo per campo                                         |

La cache è ciò che rende compatibili notifiche **differenziali** e pannelli che vogliono lo
stato intero: `onStatus` riceve sempre tutti gli oggetti chiesti, così il pannello scrive i suoi
valori senza distinguere il primo aggiornamento dai successivi. È anche ciò che permette a un
pannello che monta ora — o che rientra nella viewport — di disegnarsi subito, senza aspettare
che la macchina si muova.

I pannelli fuori dalla viewport del carosello si disiscrivono e rientrando si riscrivono: Embla
li tiene montati, ma la sottoscrizione segue quello che si vede. Il ciclo è
`subscribeWhileVisible()` in
[panel-subscription.svelte.ts](../src/lib/services/panel-subscription.svelte.ts); i caroselli
decidono chi si vede con `slidesInView()` di Embla.

La connessione si apre al primo pannello e resta aperta; senza pannelli in ascolto si manda una
sottoscrizione vuota — che per Moonraker è la disdetta — invece di chiuderla, perché la pagina
successiva la ritrova pronta. Riconnessione a 1, 2, 5, 10 secondi, senza limite di tentativi. Un
`subscribe` rifiutato perché Klippy non è pronto (riavvio, shutdown, errore di configurazione)
viene ritentato ogni 5 secondi, e comunque subito quando `klippyState` torna `ready`.

Restano in polling HTTP le pagine di Impostazioni, che hanno un ciclo proprio:

| Pagina                                                                     | Intervallo |
| -------------------------------------------------------------------------- | ---------- |
| `/settings/network` (stato rete)                                           | 5000 ms    |
| `/settings/update` (stato stampa, per bloccare gli update)                 | 5000 ms    |
| `/settings/config-editor` (`/printer/info` + `print_stats`, due richieste) | 5000 ms    |

## Dati non aggiornati

Quando lo stato smette di arrivare il pannello non ha niente da scrivere e lascia a schermo
l'ultima lettura riuscita. È il comportamento giusto — quei numeri sono spesso ancora
l'informazione più utile disponibile — ma da solo è disonesto: un valore fermo da dieci minuti e
uno appena arrivato si assomigliano.

Con lo stato in push la freschezza non è più una proprietà del singolo pannello ma **della
connessione**, che è una sola: [moonraker-subscription.ts](../src/lib/services/moonraker-subscription.ts)
esporta `dataStale` e `staleSince` accanto alla sottoscrizione che li determina.

| Evento                                              | Effetto                                           |
| --------------------------------------------------- | ------------------------------------------------- |
| `notify_status_update`, o risposta al `subscribe`   | dati freschi                                      |
| WebSocket chiuso, o `subscribe` rifiutato da Klippy | dati vecchi dopo **4 secondi**                    |
| ultimo pannello disiscritto                         | l'avviso si spegne: non c'è più niente da fermare |

I quattro secondi di grazia esistono perché una riconnessione riuscita al primo tentativo è un
singhiozzo (un riavvio di Moonraker, il wifi che sfarfalla) e l'avviso non deve lampeggiare.
`staleSince` registra l'istante in cui la connessione è caduta, non quello in cui l'abbiamo
dichiarata persa: il contatore dell'avviso conta da quando i numeri hanno smesso di aggiornarsi.

[StaleDataBanner.svelte](../src/lib/components/StaleDataBanner.svelte), montato nel layout,
mostra allora una pillola in alto — _"Data not updating — the printer stopped answering, showing
the last reading (1m)"_ — con il tempo trascorso che avanza ogni secondo. Non copre niente, non
si chiude e non offre un pulsante di ritentativo: la riconnessione ritenta già da sé e la
pillola sparisce da sola al primo aggiornamento che arriva.

Non compare quando Kalico è `shutdown`/`error`/`disconnected`: lì la sottoscrizione fallisce per un
motivo che [KlipperDownOverlay](#avviso-a-schermo-quando-kalico-è-fermo) spiega già per esteso,
con la via d'uscita. Due avvisi per lo stesso guasto sono uno di troppo. Resta invece visibile —
ed è il caso che prima passava sotto silenzio — quando è **Moonraker** a non rispondere: lì il
notifier non riceve nulla e continua a riportare l'ultimo stato noto di Kalico.

Le pagine di Impostazioni che interrogano per conto proprio (`network`, `update`,
`config-editor`) non passano di qui: hanno un dominio e un'interfaccia propri, e i loro
fallimenti sono già visibili in pagina.

## Calcolo del tempo residuo

`DashboardControlPanel` stima il tempo rimanente con due strategie in cascata:

1. **Estrapolazione dall'avanzamento reale** — se `virtual_sdcard.progress > 0.001` e
   `print_duration > 0`, allora `totale ≈ print_duration / progress` e il residuo è la
   differenza. È la stima più affidabile a stampa avviata.
2. **Metadati dello slicer** — altrimenti usa `estimated_time` dai metadati del file, caricato
   una sola volta per nome file e memorizzato in `estimatedTotalSeconds`.

Se nessuna delle due è disponibile, l'interfaccia mostra `--:--:--`.

## G2-Service (non Moonraker)

Rete e fuso orario non sono funzioni della stampante ma dell'host, e Moonraker non se ne occupa.
Stanno in [G2-Service](https://github.com/gingeradditive/G2-Service), sulla porta `8000`, con
**tutti** gli endpoint sotto il prefisso `/service/` — scelto per non collidere con i namespace
di Moonraker (`/api/`, `/printer/`, `/machine/`, `/server/`, `/access/`). Attenzione a non
confondere `/service/` con `/server/`, che è di Moonraker.

Il contratto completo è in
[G2-Service `docs/03`](https://github.com/gingeradditive/G2-Service/blob/main/docs/03-proposta-api-rete-timezone.md).
Qui interessa quello che GingerView usa davvero:

| Endpoint                         | Metodo   | Uso                                                                                      | Client           |
| -------------------------------- | -------- | ---------------------------------------------------------------------------------------- | ---------------- |
| `/service/network/status`        | GET      | Stato unificato: `adapter`, `ip`, `signalInfo`, `interfaces`                             | `network-api.ts` |
| `/service/network/wifi/networks` | GET      | Ultima scansione nota, risponde subito                                                   | `network-api.ts` |
| `/service/network/wifi/rescan`   | POST     | Forza una scansione e aspetta i risultati                                                | `network-api.ts` |
| `/service/network/wifi/connect`  | POST     | `{ ssid, password? }` → `202` + job                                                      | `network-api.ts` |
| `/service/jobs/{jobId}`          | GET      | Avanzamento ed esito di un'operazione asincrona                                          | `g2-service.ts`  |
| `/service/timezone`              | GET/POST | `{ timezone, ntpSynchronized }`                                                          | `timezone.ts`    |
| `/service/usb`                   | GET      | `{ mounted }`: c'è una chiavetta montata su `/media`                                     | `usb-api.ts`     |
| `/service/usb/files?path=`       | GET      | Cartelle e `.gcode` della chiavetta                                                      | `usb-api.ts`     |
| `/service/usb/import`            | POST     | `{ source, destDir, onConflict }` → `202` + job; `409` `FILE_EXISTS` / `USB_NOT_MOUNTED` | `usb-api.ts`     |

Tre cose valgono per tutti e stanno in
[g2-service.ts](../src/lib/services/g2-service.ts), non nei singoli client:

- **`camelCase`** in tutti i corpi JSON, richieste comprese.
- **Due forme di errore**, entrambe sotto `detail`: `{ code, message }` per gli errori
  applicativi (`SYSTEM_TOOL_UNAVAILABLE`, `INVALID_INPUT`, ...) e la lista di FastAPI per i
  `422` di validazione. `ServiceError` le normalizza in un `code` unico su cui il chiamante può
  ramificare, aggiungendo i propri per i casi che non hanno una risposta:
  `SERVICE_UNREACHABLE` e `JOB_TIMEOUT`.
- **I job asincroni**: `connect` risponde `202` con un `jobId` e l'esito si legge da
  `/service/jobs/{jobId}`. Non è una questione di durata — connettersi **cambia l'indirizzo IP
  della macchina**, quindi la risposta a una chiamata sincrona non avrebbe dove tornare.
  `waitForJob()` continua a interrogare il job anche mentre il servizio non risponde, perché
  perdere la connessione a metà è il decorso _normale_ dell'operazione che sta seguendo.

Gli esiti negativi previsti **non sono errori HTTP**: una password sbagliata arriva come
`status: "failed"` del job con `WIFI_AUTH_FAILED` (o `WIFI_NETWORK_NOT_FOUND`, `WIFI_TIMEOUT`).

I messaggi mostrati all'utente si scelgono in base al **`code`**, non al `message`: il primo è
la parte stabile del contratto, e i messaggi di G2-Service sono in italiano mentre
l'interfaccia è in inglese. Le traduzioni stanno in `SERVICE_MESSAGES` nella pagina di rete e
in `TIMEZONE_MESSAGES` in `timezone.ts`; il messaggio del servizio resta come ultima risorsa
per un codice imprevisto.

### Endpoint disponibili ma non usati

G2-Service ne espone altri, che oggi nessuna pagina chiama: `GET /service/health`,
`POST /service/network/wifi/disconnect`, `GET`/`DELETE /service/network/wifi/saved[/{ssid}]` e
`GET /service/network/ethernet/status`. Vedi `NET-6`…`NET-9` in [TODO.md](TODO.md).

**L'interfaccia non segnala che il salvataggio è finto** — l'avviso c'era ed è stato tolto per
scelta. Chi salva vede il toast "Timezone saved" e nient'altro, quindi finché `SET-9` non è
fatto la pagina promette più di quanto mantenga.

L'elenco delle zone accettate non viene chiesto all'host: è compilato dentro l'applicazione a
partire da `zone.tab` di tzdata, che è lo stesso file da cui `timedatectl list-timezones` legge
il proprio (vedi [05 — Dati generati](05-sviluppo.md#dati-generati-fusi-orari-e-mappa)).

## Autenticazione

**Non c'è.** Moonraker su G2-OS è configurato senza autenticazione, e GingerView non invia mai
credenziali né usa gli endpoint `/access/*`. Moonraker però non si fida di chiunque: accetta
solo i client nei `trusted_clients` di `moonraker.conf` (range IPv4 privati, link-local,
loopback) e risponde **401** agli altri.

Il proxy nginx inoltra l'indirizzo del client in `X-Real-IP`, ed è **quello** che Moonraker
valuta, non `127.0.0.1` da cui arriva la connessione. Su IPv4 non è un problema; su una rete
con prefisso IPv6 globale (la maggior parte dei provider) `g2.local` risolve anche in AAAA, e
browser e GingerSlicer arrivano da un indirizzo pubblico che nessun range fisso può coprire,
perché il prefisso lo assegna il provider e cambia. Per questo `install.sh` installa
`gingerview-lan-prefixes.service` (vedi [06 — nginx](06-deploy.md#installazione)): i client
sul prefisso della stampante vengono presentati a Moonraker come `127.0.0.1`, tutti gli altri
con il loro indirizzo.

Se in futuro l'autenticazione venisse abilitata, andrebbero toccati tutti i punti che fanno
`fetch` — non esiste oggi un layer centralizzato che possa aggiungere un header in un colpo solo.

## CORS

**In produzione non serve alcuna configurazione CORS**: interfaccia e API stanno sulla stessa
origine grazie al proxy nginx installato da [script/install.sh](../script/install.sh).

Il tema si pone solo in sviluppo, quando si imposta `VITE_MOONRAKER_HOST` e le chiamate
diventano cross-origin. In quel caso va autorizzata l'origine del dev server in
`moonraker.conf`:

```ini
[authorization]
cors_domains:
    http://localhost:5173
trusted_clients:
    192.168.0.0/16
```
