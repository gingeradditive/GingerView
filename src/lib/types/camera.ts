/** Una voce di `GET /machine/peripherals/video` → `result.v4l2_devices`. */
export interface V4l2Device {
	device_name: string;
	device_path: string;
	camera_name: string;
	capabilities?: string[];
	path_by_id?: string | null;
	modes?: { format: string; resolutions: string[] }[];
}

/** Una webcam collegata alla stampante, come la mostra la pagina Camera. */
export interface VideoDevice {
	/** Il percorso da scrivere in `crowsnest.conf`: quello stabile se esiste. */
	path: string;
	name: string;
	/** `<larghezza>x<altezza>`, dalla più grande alla più piccola. */
	resolutions: string[];
}

/**
 * Le impostazioni della telecamera, salvate nel database di Moonraker (chiave `camera`).
 * La telecamera è un accessorio: finché `enabled` è falso il dock non ha la sua pagina.
 */
export interface CameraSettings {
	enabled: boolean;
	device: string;
	resolution: string;
	fps: number;
	flipHorizontal: boolean;
	flipVertical: boolean;
	/** Gradi in senso orario, per una camera montata di lato. */
	rotation: CameraRotation;
}

export type CameraRotation = 0 | 90 | 180 | 270;
