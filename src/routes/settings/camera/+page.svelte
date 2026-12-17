<script lang="ts">
	import SettingsSheet from '$lib/components/SettingsSheet.svelte';
	import { onMount } from 'svelte';
	import { LoaderCircle, RefreshCw, TriangleAlert, VideoOff } from 'lucide-svelte';
	import {
		applyCameraSettings,
		defaultResolution,
		fetchCameraSettings,
		fetchVideoDevices,
		FPS_OPTIONS,
		needsStreamerRestart,
		waitForCamera
	} from '$lib/services/camera';
	import { getWebcamStreamUrl } from '$lib/services/webcam';
	import { setCameraSettings } from '$lib/stores/cameraStore';
	import { toastActions } from '$lib/stores/toastStore';
	import type { CameraSettings, VideoDevice } from '$lib/types/camera';

	/** Le impostazioni attive sulla stampante, cioè le ultime salvate con successo. */
	let applied = $state<CameraSettings | null>(null);
	/** Quelle a schermo, non ancora salvate. */
	let draft = $state<CameraSettings | null>(null);
	let devices = $state<VideoDevice[]>([]);
	let isLoading = $state(true);
	let isRefreshing = $state(false);
	let isSaving = $state(false);
	let loadError = $state('');
	// Cambia quando lo stream va riaperto: dopo un salvataggio o un "Retry".
	let previewKey = $state(0);
	let previewFailed = $state(false);

	const selectedDevice = $derived(devices.find((device) => device.path === draft?.device) ?? null);
	// La webcam salvata può non essere collegata adesso: resta in elenco, segnata.
	const savedDeviceMissing = $derived(!!draft?.device && !selectedDevice);
	const resolutions = $derived(
		selectedDevice?.resolutions ?? (draft?.resolution ? [draft.resolution] : [])
	);
	const hasChanges = $derived(
		!!applied && !!draft && JSON.stringify(applied) !== JSON.stringify(draft)
	);
	const canSave = $derived(hasChanges && !isSaving && (!draft?.enabled || !!draft.device));
	// L'anteprima è lo stream vero, quindi mostra solo quello che è già salvato.
	const previewUrl = $derived.by(() => {
		void previewKey;
		return applied?.enabled && !previewFailed && !isSaving ? getWebcamStreamUrl() : null;
	});

	onMount(load);

	async function load() {
		isLoading = true;
		loadError = '';
		try {
			const [settings, found] = await Promise.all([fetchCameraSettings(), fetchVideoDevices()]);
			devices = found;
			applied = settings;
			draft = { ...settings };
			setCameraSettings(settings);
		} catch {
			loadError = "Couldn't read the camera settings.";
		} finally {
			isLoading = false;
		}
	}

	async function refreshDevices() {
		isRefreshing = true;
		try {
			devices = await fetchVideoDevices();
			if (draft?.enabled && !draft.device) selectDevice(devices[0]?.path ?? '');
		} catch {
			toastActions.error('moonraker', "Couldn't look for cameras", 'The printer did not answer.');
		} finally {
			isRefreshing = false;
		}
	}

	function selectDevice(path: string) {
		if (!draft) return;
		const device = devices.find((candidate) => candidate.path === path);
		draft.device = path;
		// Ogni webcam ha le sue risoluzioni: quella di prima vale solo se c'è anche qui.
		if (device && !device.resolutions.includes(draft.resolution)) {
			draft.resolution = defaultResolution(device);
		}
	}

	function toggleEnabled() {
		if (!draft) return;
		draft.enabled = !draft.enabled;
		// Alla prima accensione si propone la prima webcam trovata, già pronta da salvare.
		if (draft.enabled && !draft.device && devices.length > 0) selectDevice(devices[0].path);
	}

	async function handleSave() {
		if (!applied || !draft || !canSave) return;
		const before = applied;
		const after = { ...draft };
		const restarts = needsStreamerRestart(before, after);
		isSaving = true;
		try {
			await applyCameraSettings(before, after);
			applied = after;
			draft = { ...after };
			setCameraSettings(after);

			if (!after.enabled) {
				toastActions.success('system', 'Camera turned off', 'It no longer shows on the dashboard.');
			} else if (!restarts || (await waitForCamera())) {
				toastActions.success('system', 'Camera saved!', 'You can see it on the dashboard.');
			} else {
				toastActions.error(
					'system',
					'The camera is not answering',
					'Settings are saved, but no image is coming. Check the cable, or try a lower resolution.'
				);
			}
		} catch {
			toastActions.error('system', "Couldn't save the camera", 'The printer did not answer.');
		} finally {
			isSaving = false;
			previewFailed = false;
			previewKey += 1;
		}
	}

	const retryPreview = (): void => {
		previewFailed = false;
		previewKey += 1;
	};

	/** Svuotare `src` è ciò che chiude davvero la connessione MJPEG (vedi la card). */
	const stream = (node: HTMLImageElement) => ({
		destroy: () => {
			node.removeAttribute('src');
		}
	});
</script>

<svelte:head>
	<title>Camera · G2</title>
</svelte:head>

<SettingsSheet title="Camera" size="md">
	{#if isLoading}
		<div class="state"><LoaderCircle class="spin" /> Looking for cameras…</div>
	{:else if loadError || !draft}
		<div class="state error">
			<TriangleAlert />
			{loadError}
		</div>
	{:else}
		<button
			type="button"
			class="switch-row"
			role="switch"
			aria-checked={draft.enabled}
			disabled={isSaving}
			onclick={toggleEnabled}
		>
			<span class="row-text">
				<span class="row-title">Camera</span>
				<span class="row-hint">
					The camera is optional. Turn it on to watch the print from the dashboard.
				</span>
			</span>
			<span class="track" class:on={draft.enabled} aria-hidden="true"
				><span class="thumb"></span></span
			>
		</button>

		{#if draft.enabled}
			{#if applied?.enabled}
				<div class="preview">
					{#if isSaving}
						<span class="preview-note"><LoaderCircle class="spin" /> Starting the camera…</span>
					{:else if previewFailed}
						<span class="preview-note">
							Camera not available.
							<button type="button" class="btn btn-secondary" onclick={retryPreview}>Retry</button>
						</span>
					{:else if previewUrl}
						{#key previewUrl}
							<img
								src={previewUrl}
								alt="Live view of the printer"
								class:flip-h={draft.flipHorizontal}
								class:flip-v={draft.flipVertical}
								use:stream
								onerror={() => (previewFailed = true)}
							/>
						{/key}
					{/if}
				</div>
			{/if}

			<section class="card">
				{#if devices.length === 0 && !draft.device}
					<p class="empty">
						<VideoOff />
						No camera found. Plug a USB camera into the printer, then tap Refresh.
					</p>
				{:else}
					<label class="field">
						<span class="field-label">Camera</span>
						<select
							value={draft.device}
							disabled={isSaving}
							onchange={(event) => selectDevice(event.currentTarget.value)}
						>
							{#if savedDeviceMissing}
								<option value={draft.device}>Saved camera (not connected)</option>
							{/if}
							{#each devices as device (device.path)}
								<option value={device.path}>{device.name}</option>
							{/each}
						</select>
					</label>
					<div class="pair">
						<label class="field">
							<span class="field-label">Resolution</span>
							<select bind:value={draft.resolution} disabled={isSaving}>
								{#each resolutions as resolution (resolution)}
									<option value={resolution}>{resolution.replace('x', ' × ')}</option>
								{/each}
							</select>
						</label>
						<label class="field">
							<span class="field-label">Frame rate</span>
							<select bind:value={draft.fps} disabled={isSaving}>
								{#each FPS_OPTIONS as fps (fps)}
									<option value={fps}>{fps} fps</option>
								{/each}
							</select>
						</label>
					</div>
					<span class="field-hint"> Lower them if the image stutters or the Wi-Fi is weak. </span>
				{/if}
				<button
					type="button"
					class="btn btn-secondary refresh"
					disabled={isRefreshing || isSaving}
					onclick={refreshDevices}
				>
					<RefreshCw class={isRefreshing ? 'spin' : ''} size={18} />
					Refresh
				</button>
			</section>

			<section class="card">
				{#each [{ key: 'flipHorizontal', title: 'Flip horizontally' }, { key: 'flipVertical', title: 'Flip vertically' }] as const as flip (flip.key)}
					<button
						type="button"
						class="switch-row"
						role="switch"
						aria-checked={draft[flip.key]}
						disabled={isSaving}
						onclick={() => draft && (draft[flip.key] = !draft[flip.key])}
					>
						<span class="row-text"><span class="row-title">{flip.title}</span></span>
						<span class="track small" class:on={draft[flip.key]} aria-hidden="true"
							><span class="thumb"></span></span
						>
					</button>
				{/each}
				<span class="field-hint">For a camera mounted upside down or mirrored.</span>
			</section>
		{/if}
	{/if}

	{#snippet footer()}
		{#if !isLoading && !loadError}
			<button type="button" class="btn btn-primary" onclick={handleSave} disabled={!canSave}>
				{#if isSaving}
					<LoaderCircle class="spin" />
				{/if}
				{isSaving ? 'Saving…' : 'Save'}
			</button>
		{/if}
	{/snippet}
</SettingsSheet>

<style>
	.state {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		padding: 40px 0;
		color: var(--color-text-soft);
		font-size: 0.95rem;
	}
	.state.error {
		color: var(--color-red);
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: 14px;
		margin-top: 16px;
		padding: 16px;
		border: 1px solid var(--color-border-light);
		border-radius: 14px;
		background: var(--color-white);
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}
	.pair {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
	}
	.field-label {
		font-size: 0.9rem;
		font-weight: 700;
		color: var(--color-text-secondary);
	}
	.field-hint {
		font-size: 0.8rem;
		color: var(--color-text-subtle);
	}
	select {
		width: 100%;
		min-height: 48px;
		box-sizing: border-box;
		border: 1px solid var(--color-gray);
		border-radius: 12px;
		padding: 0 12px;
		font-family: inherit;
		font-size: 0.95rem;
		font-weight: 600;
		color: var(--color-text-muted);
		background: var(--color-white);
		cursor: pointer;
	}
	select:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.empty {
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 0;
		font-size: 0.9rem;
		color: var(--color-text-soft);
	}
	.empty :global(svg) {
		flex-shrink: 0;
	}
	.refresh {
		align-self: flex-start;
	}

	/* --- interruttori (stessi di /settings/matrix) --------------------------- */

	.switch-row {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 0;
		border: none;
		background: none;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.switch-row:disabled {
		cursor: not-allowed;
	}
	.row-text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.row-title {
		font-size: 0.95rem;
		font-weight: 700;
		color: var(--color-black);
	}
	.row-hint {
		font-size: 0.8rem;
		font-weight: 500;
		color: var(--color-text-subtle);
	}
	.track {
		flex-shrink: 0;
		position: relative;
		width: 52px;
		height: 30px;
		border-radius: 15px;
		background: var(--color-text-subtle);
		transition: background 0.2s ease;
	}
	.track.on {
		background: var(--color-red);
	}
	.switch-row:disabled .track.on {
		opacity: 0.6;
	}
	.thumb {
		position: absolute;
		top: 3px;
		left: 3px;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: var(--color-white);
		box-shadow: 0 1px 3px rgba(var(--rgb-black), 0.3);
		transition: transform 0.2s ease;
	}
	.track.on .thumb {
		transform: translateX(22px);
	}
	.track.small {
		width: 40px;
		height: 24px;
		border-radius: 12px;
	}
	.track.small .thumb {
		width: 18px;
		height: 18px;
	}
	.track.small.on .thumb {
		transform: translateX(16px);
	}

	/* --- anteprima ----------------------------------------------------------- */

	.preview {
		position: relative;
		margin-top: 16px;
		aspect-ratio: 16 / 9;
		border-radius: 14px;
		overflow: hidden;
		background: var(--color-black);
	}
	.preview img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: contain;
	}
	.preview-note {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 12px;
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--color-gray-light);
	}
	.flip-h {
		scale: -1 1;
	}
	.flip-v {
		scale: 1 -1;
	}
	.flip-h.flip-v {
		scale: -1 -1;
	}
</style>
