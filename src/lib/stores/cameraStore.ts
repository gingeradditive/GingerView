import { writable } from 'svelte/store';
import { fetchCameraSettings } from '$lib/services/camera';
import type { CameraSettings } from '$lib/types/camera';

/**
 * Le impostazioni della telecamera, per chi deve sapere se c'è (il dock e la pagina Camera).
 *
 * `null` significa "non ancora noto": finché non si sa, la telecamera non si mostra.
 * È un accessorio, e una voce di menu che compare e sparisce a ogni apertura sarebbe peggio di
 * una che arriva un attimo dopo.
 */
export const cameraSettings = writable<CameraSettings | null>(null);

/** La prima chiamata in volo, per non fare una GET per componente montato. */
let inFlight: Promise<void> | null = null;
let loaded = false;

/**
 * Carica le impostazioni una volta sola per sessione. Un fallimento non viene propagato
 * né memorizzato: la telecamera resta nascosta e il prossimo montaggio riprova.
 */
export function ensureCameraSettings(): Promise<void> {
	if (loaded) return Promise.resolve();
	if (!inFlight) {
		inFlight = fetchCameraSettings()
			.then((settings) => {
				cameraSettings.set(settings);
				loaded = true;
			})
			.catch(() => {
				// Resta null: niente pagina Camera finché non si riesce a leggere.
			})
			.finally(() => {
				inFlight = null;
			});
	}
	return inFlight;
}

/** Le impostazioni appena lette o salvate da `/settings/camera`. */
export function setCameraSettings(settings: CameraSettings): void {
	cameraSettings.set(settings);
	loaded = true;
}
