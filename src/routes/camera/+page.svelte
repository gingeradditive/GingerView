<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { LoaderCircle, Maximize, Minimize, Minus, Plus, VideoOff } from 'lucide-svelte';
	import { mdiLightbulb, mdiLightbulbOff } from '@mdi/js';
	import { tooltip } from '$lib/actions/tooltip';
	import { createZoomPan } from '$lib/actions/zoom-pan';
	import CameraStream from '$lib/components/CameraStream.svelte';
	import QuickActionSliderPopup from '$lib/components/QuickActionSliderPopup.svelte';
	import { sendGcode } from '$lib/services/moonraker-gcode';
	import { subscribeWhileVisible } from '$lib/services/panel-subscription.svelte';
	import { getWebcamStreamUrl } from '$lib/services/webcam';
	import { cameraSettings, ensureCameraSettings } from '$lib/stores/cameraStore';

	// Scheda del browser in secondo piano o telefono bloccato: nessuno guarda.
	let pageShown = $state(true);
	let failed = $state(false);
	// Cambia a ogni "Retry": basta a far ricalcolare l'indirizzo e riaprire lo stream.
	let attempt = $state(0);

	const enabled = $derived($cameraSettings?.enabled === true);

	// Un MJPEG è una risposta che non finisce mai: resta aperto solo mentre qualcuno lo
	// guarda. Uscendo dalla pagina il componente dello stream lo chiude.
	const streamUrl = $derived.by(() => {
		void attempt;
		return enabled && pageShown && !failed ? getWebcamStreamUrl() : null;
	});

	const retry = (): void => {
		failed = false;
		attempt += 1;
	};

	// --- zoom digitale -----------------------------------------------------
	// Non si salva: è per guardare un dettaglio adesso, e riaprendo la pagina
	// l'immagine torna intera.
	let zoom = $state(1);
	const zoomPan = createZoomPan((scale) => (zoom = scale));
	const zoomLabel = $derived(`${zoom.toFixed(1)}×`);

	// --- luce (la stessa della dashboard) ------------------------------------
	type LightStatus = { 'led LED_CAMERA'?: { color_data?: number[][] } };
	let lightValue = $state(0);
	let lightPopupOpen = $state(false);

	subscribeWhileVisible<LightStatus>(
		'camera-page',
		() => 'led LED_CAMERA',
		(status) => {
			const white = status['led LED_CAMERA']?.color_data?.[0]?.[3];
			if (typeof white === 'number') lightValue = white;
		},
		() => enabled
	);

	const setLightByPercent = (percent: number): void => {
		const white01 = Math.max(0, Math.min(100, percent)) / 100;
		lightValue = white01;
		sendGcode(`SET_LED LED=LED_CAMERA WHITE=${white01.toFixed(2)}`, "Couldn't change the light");
	};

	// --- schermo intero ------------------------------------------------------
	// A schermo intero va la pagina, non il riquadro: le finestre (la luce) sono
	// figlie di <body> e dentro un riquadro a schermo intero non si vedrebbero.
	// Il riquadro copre il resto con `position: fixed`.
	let canFullscreen = $state(false);
	let isFullscreen = $state(false);

	const toggleFullscreen = (): void => {
		if (document.fullscreenElement) document.exitFullscreen();
		else document.documentElement.requestFullscreen().catch(() => {});
	};

	onMount(() => {
		ensureCameraSettings();
		const onVisibility = (): void => {
			pageShown = document.visibilityState === 'visible';
		};
		onVisibility();
		document.addEventListener('visibilitychange', onVisibility);

		// iPhone non lo consente alle pagine: lì il pulsante non c'è.
		canFullscreen = document.fullscreenEnabled === true;
		const onFullscreen = (): void => {
			isFullscreen = document.fullscreenElement !== null;
		};
		document.addEventListener('fullscreenchange', onFullscreen);

		return () => {
			document.removeEventListener('visibilitychange', onVisibility);
			document.removeEventListener('fullscreenchange', onFullscreen);
			// Cambiando pagina lo schermo intero non deve restare addosso al resto.
			if (document.fullscreenElement) document.exitFullscreen();
		};
	});
</script>

<svelte:head>
	<title>Camera · G2</title>
</svelte:head>

<div class="camera-page">
	<section class="camera-view" class:fullscreen={isFullscreen} aria-label="Camera">
		{#if $cameraSettings === null}
			<div class="camera-state"><LoaderCircle class="spin" /></div>
		{:else if !enabled}
			<!-- Ci si arriva solo dall'indirizzo: senza telecamera il dock non ha questa voce. -->
			<div class="camera-state">
				<VideoOff size={40} />
				<p>The camera is off.</p>
				<a class="btn btn-secondary" href={resolve('/settings/camera')}>Set up the camera</a>
			</div>
		{:else if failed}
			<div class="camera-state">
				<VideoOff size={40} />
				<p>Camera not available.</p>
				<button type="button" class="btn btn-secondary" onclick={retry}>Retry</button>
			</div>
		{:else if streamUrl}
			<div class="zoom-viewport" use:zoomPan.action>
				<div class="zoom-content">
					{#key streamUrl}
						<CameraStream
							src={streamUrl}
							alt="Live view of the printer"
							orientation={$cameraSettings}
							onerror={() => (failed = true)}
						/>
					{/key}
				</div>
			</div>
			<div class="toolbar">
				<div class="tool-group">
					<button
						type="button"
						class="tool"
						aria-label="Zoom out"
						use:tooltip
						disabled={zoom <= 1}
						onclick={zoomPan.zoomOut}
					>
						<Minus size={22} />
					</button>
					<button
						type="button"
						class="tool zoom-level"
						aria-label="Reset zoom"
						use:tooltip
						disabled={zoom <= 1}
						onclick={zoomPan.reset}
					>
						{zoomLabel}
					</button>
					<button
						type="button"
						class="tool"
						aria-label="Zoom in"
						use:tooltip
						disabled={zoom >= 4}
						onclick={zoomPan.zoomIn}
					>
						<Plus size={22} />
					</button>
				</div>
				<button
					type="button"
					class="tool"
					class:lit={lightValue > 0}
					aria-label="Light"
					use:tooltip
					onclick={() => (lightPopupOpen = true)}
				>
					<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
						<path d={lightValue > 0 ? mdiLightbulb : mdiLightbulbOff} fill="currentColor" />
					</svg>
				</button>
				{#if canFullscreen}
					<button
						type="button"
						class="tool"
						aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
						use:tooltip
						onclick={toggleFullscreen}
					>
						{#if isFullscreen}<Minimize size={22} />{:else}<Maximize size={22} />{/if}
					</button>
				{/if}
			</div>
		{/if}
	</section>
</div>

<QuickActionSliderPopup
	isOpen={lightPopupOpen}
	title="Light"
	ariaLabel="LED light control"
	value={lightValue * 100}
	onClose={() => (lightPopupOpen = false)}
	onChange={setLightByPercent}
	leftIconPath={mdiLightbulbOff}
	rightIconPath={mdiLightbulb}
/>

<style>
	.camera-page {
		width: 100%;
		height: 100%;
		padding: 16px 16px var(--dock-clearance);
		box-sizing: border-box;
	}

	.camera-view {
		position: relative;
		height: 100%;
		border-radius: 19.2px;
		box-shadow: var(--shadow-panel);
		overflow: hidden;
		background: var(--color-black);
	}

	/* Sopra il dock (1000), sotto le finestre (3000): la luce si apre anche da qui. */
	.camera-view.fullscreen {
		position: fixed;
		inset: 0;
		z-index: 2000;
		height: auto;
		border-radius: 0;
		box-shadow: none;
	}

	/* I gesti sono dello zoom (azione `zoom-pan`): il browser non deve usarli per la pagina. */
	.zoom-viewport {
		position: absolute;
		inset: 0;
		overflow: hidden;
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
	}

	.zoom-content {
		width: 100%;
		height: 100%;
		will-change: transform;
	}

	.zoom-content :global(img) {
		-webkit-user-drag: none;
		pointer-events: none;
	}

	/* Stesso aspetto del dock (vedi +layout.svelte): barra bianca sfocata, pulsanti bianchi
	   ad angoli arrotondati, icone grigie, rosso per ciò che è acceso. */
	.toolbar {
		--tool: 44px;
		position: absolute;
		right: 12px;
		bottom: 12px;
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 6px;
		border-radius: 16px;
		background: rgba(var(--rgb-white), 0.85);
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
		box-shadow: 0 4px 20px rgba(var(--rgb-black), 0.15);
	}

	.camera-view.fullscreen .toolbar {
		bottom: calc(12px + var(--safe-bottom));
	}

	/* Lo zoom è un gruppo solo, staccato dagli altri comandi come Settings nel dock. */
	.tool-group {
		display: flex;
		align-items: center;
		gap: 2px;
		margin-right: 8px;
	}

	.tool {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: var(--tool);
		height: var(--tool);
		padding: 0;
		box-sizing: border-box;
		border: 3px solid transparent;
		border-radius: 12px;
		background: var(--color-white);
		color: var(--color-text-subtle);
		font: inherit;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition:
			color 0.15s,
			border-color 0.15s,
			transform 0.1s;
	}

	.tool:hover:not(:disabled) {
		color: var(--color-text-muted);
	}

	.tool:active:not(:disabled) {
		transform: scale(0.95);
	}

	.tool:disabled {
		cursor: default;
		color: var(--color-divider);
	}

	/* Luce accesa: bordo e icona rossi, come la voce attiva del dock. */
	.tool.lit {
		border-color: var(--color-red);
		color: var(--color-red);
	}

	.zoom-level {
		min-width: 52px;
		font-size: 0.9rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		color: var(--color-black);
	}

	.zoom-level:hover:not(:disabled) {
		color: var(--color-red);
	}

	.zoom-level:disabled {
		color: var(--color-text-subtle);
	}

	.camera-state {
		height: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 12px;
		padding: 16px;
		box-sizing: border-box;
		color: var(--color-gray-light);
		text-align: center;
	}

	.camera-state p {
		margin: 0;
		font-size: 1rem;
		font-weight: 500;
	}

	.camera-state a {
		text-decoration: none;
	}
</style>
