/**
 * Lo stream della telecamera.
 *
 * Crowsnest lo pubblica sulla stampante e nginx lo espone sulla stessa origine di
 * GingerView, sotto `/webcam/` (vedi `script/install.sh`): come per Moonraker, nel
 * bundle non c'è nessun indirizzo. È un MJPEG, quindi basta un `<img>`.
 */

const STREAM_PATH = '/webcam/?action=stream';
const SNAPSHOT_PATH = '/webcam/?action=snapshot';

let override: string | null = null;

/**
 * Sostituisce lo stream con un'immagine fissa. Lo usa solo il simulatore: un `<img>`
 * non passa da `fetch`, quindi lì la richiesta non si può intercettare.
 */
export function setWebcamStreamOverride(url: string | null): void {
	override = url;
}

/**
 * L'indirizzo da mettere in `src`. Ogni chiamata ne dà uno nuovo: senza, dopo un errore
 * o una pausa il browser riuserebbe la risposta di prima invece di riaprire lo stream.
 */
export function getWebcamStreamUrl(): string {
	return override ?? `${STREAM_PATH}&t=${Date.now()}`;
}

/** Un fotogramma solo: per sapere se la telecamera risponde senza aprire lo stream. */
export function getWebcamSnapshotUrl(): string {
	return override ?? `${SNAPSHOT_PATH}&t=${Date.now()}`;
}
