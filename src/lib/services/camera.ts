import { getMoonrakerApiUrl } from '$lib/services/config';
import { writeConfigFile } from '$lib/services/moonraker-config';
import { getDbItem, setDbItem } from '$lib/services/moonraker-database';
import { getWebcamSnapshotUrl } from '$lib/services/webcam';
import type { CameraRotation, CameraSettings, V4l2Device, VideoDevice } from '$lib/types/camera';

/**
 * La telecamera opzionale: quali webcam sono collegate, come è configurata, e come si
 * applica una configurazione nuova.
 *
 * Passa tutto da Moonraker. L'elenco delle webcam è `/machine/peripherals/video`; lo
 * streamer è Crowsnest, che legge `crowsnest.conf` nella cartella `config` e si riavvia
 * come servizio; le scelte dell'utente stanno nel database, così telefono, tablet e
 * computer vedono le stesse.
 *
 * `crowsnest.conf` è **scritto per intero** da qui: su una G2 non c'è altro modo di
 * configurarlo, e un file generato non va mai a pezzi come uno modificato a mano.
 */

const DB_KEY = 'camera';
const CROWSNEST_CONF = 'config/crowsnest.conf';

/**
 * La porta su cui Crowsnest pubblica lo stream: quella che nginx espone come `/webcam/`
 * (`--webcam-port` di `script/install.sh`).
 */
const STREAM_PORT = 8080;

export const FPS_OPTIONS = [5, 10, 15, 30];
export const ROTATION_OPTIONS: CameraRotation[] = [0, 90, 180, 270];
const DEFAULT_FPS = 15;
const PREFERRED_RESOLUTION = '1280x720';

export const DEFAULT_CAMERA_SETTINGS: CameraSettings = {
	enabled: false,
	device: '',
	resolution: '',
	fps: DEFAULT_FPS,
	flipHorizontal: false,
	flipVertical: false,
	rotation: 0
};

const area = (resolution: string): number => {
	const [width, height] = resolution.split('x').map(Number);
	return (width || 0) * (height || 0);
};

function toVideoDevice(device: V4l2Device): VideoDevice | null {
	// Il Raspberry espone come "video" anche codec e ISP interni: si riconoscono perché non
	// catturano o non dichiarano nessun formato.
	const modes = (device.modes ?? []).filter((mode) => mode.resolutions.length > 0);
	if (!device.capabilities?.includes('VIDEO_CAPTURE') || modes.length === 0) return null;

	// MJPG è quello che lo streamer inoltra senza ricodificare; gli altri solo se manca.
	const mode = modes.find((candidate) => candidate.format === 'MJPG') ?? modes[0];
	const resolutions = [...new Set(mode.resolutions)].sort((a, b) => area(b) - area(a));

	return {
		// Stabile tra un riavvio e l'altro, a differenza di /dev/video0.
		path: device.path_by_id || device.device_path,
		name: device.camera_name || device.device_name,
		resolutions
	};
}

/** `GET /machine/peripherals/video` — le webcam collegate adesso. */
export async function fetchVideoDevices(): Promise<VideoDevice[]> {
	const response = await fetch(`${getMoonrakerApiUrl()}/machine/peripherals/video`);
	if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
	const payload = await response.json();
	const devices: V4l2Device[] = payload?.result?.v4l2_devices ?? [];
	return devices.map(toVideoDevice).filter((device): device is VideoDevice => device !== null);
}

/** La risoluzione proposta per una webcam: 720p se c'è, altrimenti la più grande sotto. */
export function defaultResolution(device: VideoDevice): string {
	if (device.resolutions.includes(PREFERRED_RESOLUTION)) return PREFERRED_RESOLUTION;
	const limit = area(PREFERRED_RESOLUTION);
	return (
		device.resolutions.find((resolution) => area(resolution) <= limit) ??
		device.resolutions[0] ??
		''
	);
}

/** Le impostazioni salvate; quelle di default (spenta) se non sono mai state salvate. */
export async function fetchCameraSettings(): Promise<CameraSettings> {
	const saved = await getDbItem<Partial<CameraSettings>>(DB_KEY);
	return { ...DEFAULT_CAMERA_SETTINGS, ...saved };
}

/** Il `crowsnest.conf` che corrisponde alle impostazioni: senza `[cam]` se è spenta. */
export function renderCrowsnestConf(settings: CameraSettings): string {
	const lines = [
		'#### crowsnest.conf',
		'#### Written by GingerView (Settings > Camera): do not edit, changes are overwritten.',
		'',
		'[crowsnest]',
		'log_path: ~/printer_data/logs/crowsnest.log',
		'log_level: verbose',
		'delete_log: false',
		'no_proxy: true',
		''
	];
	if (settings.enabled) {
		lines.push(
			'[cam 1]',
			'mode: ustreamer',
			`port: ${STREAM_PORT}`,
			`device: ${settings.device}`,
			`resolution: ${settings.resolution}`,
			`max_fps: ${settings.fps}`,
			''
		);
	}
	return lines.join('\n');
}

async function controlCrowsnest(action: 'restart' | 'stop'): Promise<void> {
	const response = await fetch(
		`${getMoonrakerApiUrl()}/machine/services/${action}?service=crowsnest`,
		{ method: 'POST' }
	);
	if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
}

/** Vero se tra le due impostazioni cambia qualcosa che riguarda lo streamer. */
export function needsStreamerRestart(before: CameraSettings, after: CameraSettings): boolean {
	return (
		before.enabled !== after.enabled ||
		before.device !== after.device ||
		before.resolution !== after.resolution ||
		before.fps !== after.fps
	);
}

/**
 * Applica le impostazioni: riscrive `crowsnest.conf` e riavvia (o ferma) Crowsnest solo
 * se serve, poi le salva. Capovolgimento e rotazione sono del browser e non toccano lo streamer.
 *
 * Il database si scrive per ultimo: se qualcosa va storto prima, la dashboard non
 * promette una telecamera che non è stata configurata.
 */
export async function applyCameraSettings(
	before: CameraSettings,
	after: CameraSettings
): Promise<void> {
	if (needsStreamerRestart(before, after)) {
		await writeConfigFile(CROWSNEST_CONF, renderCrowsnestConf(after));
		await controlCrowsnest(after.enabled ? 'restart' : 'stop');
	}
	await setDbItem(DB_KEY, after);
}

/** Vero se la telecamera risponde adesso con un'immagine. */
export function probeCamera(): Promise<boolean> {
	return new Promise((resolve) => {
		const image = new Image();
		image.onload = () => resolve(true);
		image.onerror = () => resolve(false);
		image.src = getWebcamSnapshotUrl();
	});
}

/**
 * Aspetta che lo stream risponda dopo un riavvio di Crowsnest, che ci mette qualche
 * secondo ad aprire la webcam. Falso se allo scadere non risponde ancora.
 */
export async function waitForCamera(timeoutMs = 15000): Promise<boolean> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (await probeCamera()) return true;
		await new Promise((resolve) => setTimeout(resolve, 1000));
	}
	return false;
}
