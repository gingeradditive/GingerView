import { connections } from '../notify';

/**
 * L'host simulato: rete, fuso orario, chiavetta USB e statistiche di sistema.
 * È quello che sulla macchina vera rispondono G2-Service e Moonraker
 * (`/machine/*`).
 */

// --- rete ---------------------------------------------------------------------

const MAC_ETH = 'd8:3a:dd:47:1c:02';
const MAC_WIFI = 'd8:3a:dd:47:1c:03';

const wifiNetworks = [
	{
		ssid: 'Formnext-Exhibitors',
		signalStrength: 82,
		security: 'WPA2',
		frequency: 5180,
		isHidden: false
	},
	{ ssid: 'Ginger-Booth', signalStrength: 74, security: 'WPA2', frequency: 2437, isHidden: false },
	{ ssid: 'Messe-Guest', signalStrength: 61, security: 'open', frequency: 2412, isHidden: false },
	{
		ssid: 'Hall11-Tech',
		signalStrength: 44,
		security: 'WPA1 WPA2',
		frequency: 5240,
		isHidden: false
	},
	{ ssid: '', signalStrength: 30, security: 'WPA2', frequency: 2462, isHidden: true }
];

let wifiConnection: { ssid: string; ip: string } | null = null;

export function networkStatus(): Record<string, unknown> {
	const interfaces = [
		{ device: 'eth0', type: 'ethernet', state: 'connected' },
		{ device: 'wlan0', type: 'wifi', state: wifiConnection ? 'connected' : 'disconnected' }
	];
	// Con entrambe attive vince la rete via cavo, come nel contratto di G2-Service.
	return {
		adapter: {
			device: 'eth0',
			type: 'ethernet',
			state: 'connected',
			connection: 'Wired connection 1'
		},
		ip: { ipv4: '192.168.10.42', ipv6: null, mac: MAC_ETH },
		signalInfo: null,
		interfaces
	};
}

export function listWifi(): Record<string, unknown>[] {
	return wifiNetworks.map((network) => ({
		...network,
		signalStrength: Math.max(
			5,
			Math.min(100, network.signalStrength + Math.round((Math.random() - 0.5) * 6))
		)
	}));
}

type Job = {
	jobId: string;
	type: string;
	status: 'running' | 'succeeded' | 'failed';
	startedAt: string;
	finishedAt: string | null;
	result: Record<string, unknown> | null;
	error: { code: string; message: string } | null;
};

const jobs = new Map<string, Job>();
let nextJob = 1;

type Outcome = { result: Record<string, unknown> } | { error: { code: string; message: string } };

function startJob(type: string, seconds: number, run: () => Outcome): Job {
	const job: Job = {
		jobId: `demo-${type}-${nextJob++}`,
		type,
		status: 'running',
		startedAt: new Date().toISOString(),
		finishedAt: null,
		result: null,
		error: null
	};
	jobs.set(job.jobId, job);
	setTimeout(() => {
		const outcome = run();
		job.finishedAt = new Date().toISOString();
		if ('error' in outcome) {
			job.status = 'failed';
			job.error = outcome.error;
		} else {
			job.status = 'succeeded';
			job.result = outcome.result;
		}
	}, seconds * 1000);
	return job;
}

export function getJob(id: string): Job | undefined {
	return jobs.get(id);
}

/** Qualunque password va bene, tranne una troppo corta: così si vede anche l'errore. */
export function connectWifi(ssid: string, password?: string | null): Job {
	return startJob('wifi.connect', 4, () => {
		const network = wifiNetworks.find((item) => item.ssid === ssid);
		if (!network)
			return { error: { code: 'WIFI_NETWORK_NOT_FOUND', message: 'Network not found' } };
		if (network.security !== 'open' && (!password || password.length < 8)) {
			return { error: { code: 'WIFI_AUTH_FAILED', message: 'Wrong password' } };
		}
		wifiConnection = { ssid, ip: '10.42.0.17' };
		return { result: { ssid, ip: { ipv4: '10.42.0.17', ipv6: null, mac: MAC_WIFI } } };
	});
}

// --- matrice LED ---------------------------------------------------------------

const PRINT_DISPLAYS = ['text', 'percent', 'bar', 'percentBar', 'elapsed', 'remaining'];
const IDLE_IDS = ['ready', 'ip', 'serial', 'custom'];
const AFTER_PRINT = ['message', 'duration', 'both'];
const SCROLL_SPEEDS = ['slow', 'normal', 'fast'];

type IdleItem = { id: string; enabled: boolean; seconds: number };

let matrix = {
	enabled: true,
	brightness: 1,
	printDisplay: 'percentBar',
	idleItems: [
		{ id: 'ready', enabled: true, seconds: 12 },
		{ id: 'ip', enabled: true, seconds: 3 },
		{ id: 'serial', enabled: false, seconds: 5 },
		{ id: 'custom', enabled: false, seconds: 5 }
	] as IdleItem[],
	customText: 'Ginger Additive',
	afterPrintDisplay: 'message',
	returnToIdleMinutes: 0,
	scrollSpeed: 'normal'
};

export function getMatrix(): Record<string, unknown> {
	return structuredClone(matrix);
}

function validIdleItems(value: unknown): IdleItem[] | null {
	if (!Array.isArray(value)) return null;
	const items = value as IdleItem[];
	const ids = items.map((item) => item?.id).sort();
	if (ids.join() !== [...IDLE_IDS].sort().join()) return null;
	const ok = items.every(
		(item) =>
			typeof item.enabled === 'boolean' &&
			Number.isInteger(item.seconds) &&
			item.seconds >= 1 &&
			item.seconds <= 60
	);
	if (!ok || !items.some((item) => item.enabled)) return null;
	return items.map(({ id, enabled, seconds }) => ({ id, enabled, seconds }));
}

/** `null` se un valore non è valido: la route risponde 422 come G2-Service. */
export function setMatrix(body: Record<string, unknown>): Record<string, unknown> | null {
	const next = structuredClone(matrix);
	if (body.enabled !== undefined) {
		if (typeof body.enabled !== 'boolean') return null;
		next.enabled = body.enabled;
	}
	if (body.brightness !== undefined) {
		const level = body.brightness;
		if (typeof level !== 'number' || !Number.isInteger(level) || level < 0 || level > 15) {
			return null;
		}
		next.brightness = level;
	}
	if (body.printDisplay !== undefined) {
		if (!PRINT_DISPLAYS.includes(String(body.printDisplay))) return null;
		next.printDisplay = String(body.printDisplay);
	}
	if (body.idleItems !== undefined) {
		const items = validIdleItems(body.idleItems);
		if (!items) return null;
		next.idleItems = items;
	}
	if (body.customText !== undefined) {
		const text = typeof body.customText === 'string' ? body.customText.trim() : '';
		if (!text || text.length > 40) return null;
		next.customText = text;
	}
	if (body.afterPrintDisplay !== undefined) {
		if (!AFTER_PRINT.includes(String(body.afterPrintDisplay))) return null;
		next.afterPrintDisplay = String(body.afterPrintDisplay);
	}
	if (body.returnToIdleMinutes !== undefined) {
		const minutes = body.returnToIdleMinutes;
		if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 0 || minutes > 240) {
			return null;
		}
		next.returnToIdleMinutes = minutes;
	}
	if (body.scrollSpeed !== undefined) {
		if (!SCROLL_SPEEDS.includes(String(body.scrollSpeed))) return null;
		next.scrollSpeed = String(body.scrollSpeed);
	}
	matrix = next;
	return getMatrix();
}

// --- fuso orario --------------------------------------------------------------

let timezone = 'Europe/Berlin';

export function getTimezone(): Record<string, unknown> {
	return { timezone, ntpSynchronized: true };
}

export function setTimezone(id: string): Record<string, unknown> | null {
	try {
		new Intl.DateTimeFormat('en', { timeZone: id });
	} catch {
		return null;
	}
	timezone = id;
	return getTimezone();
}

// --- USB ----------------------------------------------------------------------

/** La chiavetta: il primo file del catalogo, più una cartella di prova. */
export const usbTree: Record<
	string,
	{ dirs: string[]; files: { name: string; size: number; source: string }[] }
> = {
	'': {
		dirs: ['Prototypes'],
		files: [
			{
				name: 'Exhaust Flange v2.2.gcode',
				size: 14_029_373,
				source: 'Exhaust Flange v2.2.gcode'
			}
		]
	},
	Prototypes: {
		dirs: [],
		files: [
			{
				name: 'Dryer cap v0.3.gcode',
				size: 2_911_050,
				source: 'Dryer cap v0.2.gcode'
			},
			{
				name: '2nd Ring Gear v2.gcode',
				size: 12_115_897,
				source: 'Turbine/2nd Ring Gear.gcode'
			}
		]
	}
};

export function usbDirectory(path: string): Record<string, unknown> | null {
	const dir = usbTree[path.replace(/^\/+|\/+$/g, '')];
	if (!dir) return null;
	const modified = new Date(Date.now() - 3 * 86400_000).toISOString();
	return {
		path,
		dirs: dir.dirs.map((name) => ({ name })),
		files: dir.files.map((file) => ({ name: file.name, size: file.size, modified }))
	};
}

export function findUsbFile(
	source: string
): { name: string; size: number; source: string } | undefined {
	const slash = source.lastIndexOf('/');
	const dir = usbTree[slash === -1 ? '' : source.slice(0, slash)];
	return dir?.files.find((file) => file.name === source.slice(slash + 1));
}

export function startUsbImport(run: () => Outcome): Job {
	return startJob('usb-import', 3, run);
}

// --- sistema ------------------------------------------------------------------

export function systemInfo(): Record<string, unknown> {
	return {
		system_info: {
			cpu_info: {
				cpu_count: 4,
				bits: '64bit',
				processor: 'aarch64',
				cpu_desc: 'Cortex-A76',
				hardware_desc: 'BCM2712',
				model: 'Raspberry Pi 5 Model B Rev 1.0',
				total_memory: 8_245_396,
				memory_units: 'kB'
			},
			sd_info: {
				manufacturer: 'SanDisk',
				product_name: 'SN64G',
				capacity: '59.5 GiB',
				total_bytes: 63_864_569_856
			},
			distribution: {
				name: 'G2-OS (Debian GNU/Linux 12)',
				id: 'debian',
				version: '12',
				codename: 'bookworm'
			},
			available_services: ['klipper', 'moonraker', 'g2-service', 'nginx'],
			network: {
				eth0: {
					mac_address: MAC_ETH,
					ip_addresses: [{ family: 'ipv4', address: '192.168.10.42', is_link_local: false }]
				},
				wlan0: { mac_address: MAC_WIFI, ip_addresses: [] }
			}
		}
	};
}

const bootTime = Date.now() / 1000 - 620;
let rx = 18_400_000;
let tx = 6_100_000;

export function procStats(): Record<string, unknown> {
	const now = Date.now() / 1000;
	rx += 40_000 + Math.random() * 20_000;
	tx += 15_000 + Math.random() * 10_000;
	const cpu = 6 + Math.random() * 8;
	return {
		moonraker_stats: Array.from({ length: 10 }, (_, i) => ({
			time: now - (9 - i),
			cpu_usage: 1.5 + Math.random() * 2,
			memory: 48_200 + Math.round(Math.random() * 400),
			mem_units: 'kB'
		})),
		throttled_state: { bits: 0, flags: [] },
		cpu_temp: 48 + Math.random() * 3,
		network: {
			eth0: {
				rx_bytes: Math.round(rx),
				tx_bytes: Math.round(tx),
				bandwidth: 2400 + Math.random() * 800
			},
			wlan0: { rx_bytes: 0, tx_bytes: 0, bandwidth: 0 }
		},
		system_cpu_usage: { cpu, cpu0: cpu + 2, cpu1: cpu - 1, cpu2: cpu + 1, cpu3: cpu - 2 },
		system_memory: {
			total: 8_245_396,
			available: 6_912_000 - Math.round(Math.random() * 20_000),
			used: 1_333_396
		},
		system_uptime: now - bootTime,
		websocket_connections: connections.size
	};
}
