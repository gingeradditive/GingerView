import { getMoonrakerApiUrl } from './config';

/**
 * Il `filament_diameter` dell'estrusore, letto da `configfile.settings`: è quello che
 * Kalico ha caricato da `printer.cfg`. Sulla G2 a pellet vale 1.1284, cioè 1 mm² di
 * sezione. Non cambia senza un riavvio del firmware, quindi si chiede una volta sola.
 */
let cached: Promise<number | null> | null = null;

export const fetchFilamentDiameter = (): Promise<number | null> => {
	cached ??= (async () => {
		try {
			const response = await fetch(
				`${getMoonrakerApiUrl()}/printer/objects/query?configfile=settings`
			);
			if (!response.ok) return null;
			const payload = await response.json();
			const diameter = payload?.result?.status?.configfile?.settings?.extruder?.filament_diameter;
			return typeof diameter === 'number' && diameter > 0 ? diameter : null;
		} catch {
			return null;
		}
	})().then((diameter) => {
		// Se non è arrivato, la prossima volta si riprova.
		if (diameter === null) cached = null;
		return diameter;
	});
	return cached;
};
