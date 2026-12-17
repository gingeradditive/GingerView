/**
 * Tipi della pagina `/settings/matrix` (matrice LED della stampante).
 *
 * La matrice la pilota G2-Service (`g2-matrix`): GingerView sceglie cosa mostrare
 * durante la stampa e a stampante pronta, la luminosità, e può spegnerla fino al
 * prossimo riavvio. I messaggi arrivano da Kalico.
 */

/** Cosa mostrare durante la stampa al posto di "Printing". */
export type MatrixPrintDisplay =
	| 'text'
	| 'percent'
	| 'bar'
	| 'percentBar'
	| 'elapsed'
	| 'remaining';

/** Le voci alternate a stampante pronta. */
export type MatrixIdleItemId = 'ready' | 'ip' | 'serial' | 'custom';

/** Dopo Finish/Cancel: il messaggio, la durata della stampa conclusa, o i due alternati. */
export type MatrixAfterPrintDisplay = 'message' | 'duration' | 'both';

export type MatrixScrollSpeed = 'slow' | 'normal' | 'fast';

export interface MatrixIdleItem {
	id: MatrixIdleItemId;
	enabled: boolean;
	/** Quanto resta sulla matrice prima di passare alla voce successiva. */
	seconds: number;
}

/** Risposta di `GET /service/matrix` e di `POST /service/matrix`. */
export interface MatrixStatus {
	/**
	 * `false` = spenta fino al prossimo riavvio, qualunque messaggio arrivi. Al
	 * riavvio torna `true` da sola: lo spegnimento sta in RAM sull'host.
	 */
	enabled: boolean;
	/** 0–15, i livelli del MAX7219. */
	brightness: number;
	printDisplay: MatrixPrintDisplay;
	/** Nell'ordine del ciclo. Sempre tutte, almeno una attiva. */
	idleItems: MatrixIdleItem[];
	/** Il testo della voce `custom`, 1–40 caratteri. */
	customText: string;
	afterPrintDisplay: MatrixAfterPrintDisplay;
	/** Minuti dopo Finish/Cancel per tornare al ciclo di riposo; 0 = mai. */
	returnToIdleMinutes: number;
	scrollSpeed: MatrixScrollSpeed;
}

/** Risposta di `GET /service/matrix/frame`: quello che la matrice mostra adesso. */
export interface MatrixFrame {
	/** `false` se il servizio della matrice non è attivo. */
	available: boolean;
	width: number;
	height: number;
	/** Una stringa per riga, `'1'` = LED acceso. */
	rows: string[];
	brightness: number;
}

/** Corpo di `POST /service/matrix`: solo i campi da cambiare. */
export type MatrixUpdateRequest = Partial<MatrixStatus>;

export const MATRIX_BRIGHTNESS_MIN = 0;
export const MATRIX_BRIGHTNESS_MAX = 15;
export const MATRIX_IDLE_SECONDS_MIN = 1;
export const MATRIX_IDLE_SECONDS_MAX = 60;
export const MATRIX_CUSTOM_TEXT_MAX = 40;
export const MATRIX_RETURN_TO_IDLE_MAX_MINUTES = 240;
