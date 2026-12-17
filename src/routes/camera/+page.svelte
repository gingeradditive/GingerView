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

	// I comandi hanno senso solo con l'immagine a schermo.
	const showControls = $derived(streamUrl !== null);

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
	// L'anello attorno alla lampadina, come in dashboard: pieno a luce al massimo.
	const ringLength = 2 * Math.PI * 16;
	const lightDash = $derived(`${lightValue * ringLength} ${ringLength}`);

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
	// La pagina Camera (video e comandi) copre il resto con `position: fixed`.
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

<div class="camera-page" class:fullscreen={isFullscreen}>
	<section class="camera-view" aria-label="Camera">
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
		{/if}
	</section>

	{#if showControls}
		<!-- Stessa card e stessi pulsanti dei comandi di stampa in dashboard. -->
		<section class="camera-controls" aria-label="Camera controls">
			<button
				type="button"
				class="square-btn"
				aria-label="Zoom out"
				use:tooltip
				disabled={zoom <= 1}
				onclick={zoomPan.zoomOut}
			>
				<Minus size={28} strokeWidth={3} />
			</button>
			<button
				type="button"
				class="square-btn zoom-level"
				aria-label="Reset zoom"
				use:tooltip
				disabled={zoom <= 1}
				onclick={zoomPan.reset}
			>
				{zoomLabel}
			</button>
			<button
				type="button"
				class="square-btn"
				aria-label="Zoom in"
				use:tooltip
				disabled={zoom >= 4}
				onclick={zoomPan.zoomIn}
			>
				<Plus size={28} strokeWidth={3} />
			</button>
			<button
				type="button"
				class="round-btn"
				aria-label="Light"
				use:tooltip
				onclick={() => (lightPopupOpen = true)}
			>
				<svg viewBox="0 0 36 36" class="circular-progress">
					<circle class="circle-bg" cx="18" cy="18" r="16" />
					<circle class="circle" cx="18" cy="18" r="16" stroke-dasharray={lightDash} />
				</svg>
				<svg viewBox="0 0 24 24" class="round-icon" aria-hidden="true"
					><path d={lightValue > 0 ? mdiLightbulb : mdiLightbulbOff} fill="#d72e28" /></svg
				>
			</button>
			{#if canFullscreen}
				<button
					type="button"
					class="square-btn"
					aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
					use:tooltip
					onclick={toggleFullscreen}
				>
					{#if isFullscreen}
						<Minimize size={26} strokeWidth={3} />
					{:else}
						<Maximize size={26} strokeWidth={3} />
					{/if}
				</button>
			{/if}
		</section>
	{/if}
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
		display: flex;
		flex-direction: column;
		gap: 16px;
		width: 100%;
		height: 100%;
		padding: 16px 16px var(--dock-clearance);
		box-sizing: border-box;
	}

	/* Sopra il dock (1000), sotto le finestre (3000): la luce si apre anche da qui. */
	.camera-page.fullscreen {
		position: fixed;
		inset: 0;
		z-index: 2000;
		padding: 16px 16px calc(16px + var(--safe-bottom));
		background: var(--color-background);
	}

	.camera-view {
		position: relative;
		flex: 1;
		min-height: 0;
		border-radius: 19.2px;
		box-shadow: var(--shadow-panel);
		overflow: hidden;
		background: var(--color-black);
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

	/* --- comandi: card e pulsanti di DashboardControlPanel -------------------- */

	.camera-controls {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 1.25rem;
		padding: 16px 20px;
		box-sizing: border-box;
		background: var(--color-white);
		border-radius: 19.2px;
		box-shadow: var(--shadow-panel);
	}

	.square-btn {
		flex-shrink: 0;
		width: var(--square, 56px);
		height: var(--square, 56px);
		border-radius: 12px;
		border: 3px solid var(--color-red);
		background: transparent;
		color: var(--color-red);
		font: inherit;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0;
		-webkit-tap-highlight-color: transparent;
	}

	.square-btn:hover:not(:disabled) {
		background: var(--color-danger-bg);
	}

	.square-btn:disabled {
		cursor: default;
		opacity: 0.5;
	}

	.zoom-level {
		width: calc(var(--square, 56px) * 1.2);
		font-size: 1rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.round-btn {
		position: relative;
		flex-shrink: 0;
		width: 48px;
		height: 48px;
		border-radius: 50%;
		border: none;
		background: transparent;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0;
	}

	.circular-progress {
		width: 48px;
		height: 48px;
		transform: rotate(-90deg);
	}

	.circle-bg {
		stroke: var(--color-text-subtle);
		stroke-width: 4;
		fill: none;
	}

	.circle {
		stroke: var(--color-red);
		stroke-width: 4;
		fill: none;
		stroke-linecap: round;
		transition: stroke-dasharray 0.3s ease;
	}

	.round-icon {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 24px;
		height: 24px;
		margin: -12px 0 0 -12px;
	}

	/* Sul telefono cinque pulsanti con 1.25rem di spazio non ci stanno. */
	@media (max-width: 767.98px) {
		.camera-controls {
			/* Come nel dock: pulsanti in proporzione alla larghezza, pieni sui telefoni larghi. */
			--square: clamp(44px, 13vw, 56px);
			gap: clamp(6px, 2.5vw, 1.25rem);
			padding: 16px 12px;
		}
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
