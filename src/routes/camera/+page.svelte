<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { LoaderCircle, Maximize, VideoOff, X } from 'lucide-svelte';
	import { mdiLightbulb, mdiLightbulbOff } from '@mdi/js';
	import { tooltip } from '$lib/actions/tooltip';
	import { createZoomPan } from '$lib/actions/zoom-pan';
	import CameraPrintBadge from '$lib/components/CameraPrintBadge.svelte';
	import CameraStream from '$lib/components/CameraStream.svelte';
	import QuickActionSliderPopup from '$lib/components/QuickActionSliderPopup.svelte';
	import ZoomStepper from '$lib/components/ZoomStepper.svelte';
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
	// È uno stato della pagina, non del browser: la pagina copre il dock con
	// `position: fixed`, e questo funziona ovunque, iPhone compreso. Dove il browser lo
	// consente gli si chiede in più di togliere la sua barra. Ci va il documento, non il
	// riquadro: le finestre (la luce) sono figlie di <body> e da dentro un riquadro a
	// schermo intero non si vedrebbero.
	let isFullscreen = $state(false);

	const toggleFullscreen = (): void => {
		isFullscreen = !isFullscreen;
		if (!document.fullscreenEnabled) return;
		if (isFullscreen) document.documentElement.requestFullscreen().catch(() => {});
		else if (document.fullscreenElement) document.exitFullscreen();
	};

	// A schermo intero i comandi si tolgono di mezzo dopo qualche secondo e tornano al
	// primo tocco o movimento. Mai mentre si regola la luce.
	const HIDE_AFTER_MS = 3000;
	let controlsHidden = $state(false);
	let hideTimer: ReturnType<typeof setTimeout> | undefined;

	const wakeControls = (): void => {
		controlsHidden = false;
		clearTimeout(hideTimer);
		if (isFullscreen && !lightPopupOpen)
			hideTimer = setTimeout(() => (controlsHidden = true), HIDE_AFTER_MS);
	};

	$effect(() => {
		void isFullscreen;
		void lightPopupOpen;
		wakeControls();
		return () => clearTimeout(hideTimer);
	});

	onMount(() => {
		ensureCameraSettings();
		const onVisibility = (): void => {
			pageShown = document.visibilityState === 'visible';
		};
		onVisibility();
		document.addEventListener('visibilitychange', onVisibility);

		// Uscita decisa dal browser (Esc, gesto di sistema): la pagina la segue.
		const onFullscreen = (): void => {
			if (!document.fullscreenElement) isFullscreen = false;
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

<div class="camera-page" class:fullscreen={isFullscreen} class:controls-hidden={controlsHidden}>
	<section
		class="camera-view"
		aria-label="Camera"
		onpointerdown={wakeControls}
		onpointermove={wakeControls}
	>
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

		{#if showControls}
			<div class="overlay top-left"><CameraPrintBadge /></div>

			<button
				type="button"
				class="overlay top-right fullscreen-btn"
				aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
				use:tooltip
				onclick={toggleFullscreen}
			>
				{#if isFullscreen}
					<X size={24} strokeWidth={3} />
				{:else}
					<Maximize size={22} strokeWidth={3} />
				{/if}
			</button>

			<div class="overlay camera-bar" role="toolbar" aria-label="Camera controls">
				<ZoomStepper
					value={zoom}
					onZoomIn={zoomPan.zoomIn}
					onZoomOut={zoomPan.zoomOut}
					onReset={zoomPan.reset}
				/>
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

	/* Sopra il dock (1000), sotto le finestre (3000): la luce si apre anche da qui. */
	.camera-page.fullscreen {
		position: fixed;
		inset: 0;
		/* Nel simulatore il nastro della demo resta in cima: la pagina parte da sotto. */
		top: var(--demo-header-height, 0px);
		width: auto;
		height: auto;
		z-index: 2000;
		padding: 0;
		background: var(--color-black);
	}

	.camera-page.fullscreen .camera-view {
		border-radius: 0;
		box-shadow: none;
	}

	.camera-view {
		position: relative;
		height: 100%;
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

	/* --- comandi sopra il video: bianchi pieni, come le card ----------------- */

	.overlay {
		position: absolute;
		z-index: 1;
		transition: opacity 0.25s ease;
	}

	.top-left {
		top: 12px;
		left: 12px;
	}

	.top-right {
		top: 12px;
		right: 12px;
	}

	.fullscreen-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 44px;
		padding: 0;
		border: none;
		border-radius: 12px;
		background: var(--color-white);
		box-shadow: var(--shadow-panel);
		color: var(--color-red);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.camera-bar {
		right: 12px;
		bottom: 12px;
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 8px 10px;
		border-radius: 19.2px;
		background: var(--color-white);
		box-shadow: var(--shadow-panel);
	}

	/* A schermo intero il bordo dello schermo può essere tacca o barra di sistema. */
	.camera-page.fullscreen .top-left,
	.camera-page.fullscreen .top-right {
		top: calc(12px + env(safe-area-inset-top, 0px));
	}

	.camera-page.fullscreen .camera-bar {
		bottom: calc(12px + var(--safe-bottom));
	}

	.camera-page.controls-hidden .overlay {
		opacity: 0;
		pointer-events: none;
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

	/* Sul telefono la barra sta al centro, a portata di pollice. */
	@media (max-width: 767.98px) {
		.camera-bar {
			right: auto;
			left: 50%;
			translate: -50% 0;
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
