<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { LoaderCircle, VideoOff } from 'lucide-svelte';
	import CameraStream from '$lib/components/CameraStream.svelte';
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

	onMount(() => {
		ensureCameraSettings();
		const onVisibility = (): void => {
			pageShown = document.visibilityState === 'visible';
		};
		onVisibility();
		document.addEventListener('visibilitychange', onVisibility);
		return () => document.removeEventListener('visibilitychange', onVisibility);
	});
</script>

<svelte:head>
	<title>Camera · G2</title>
</svelte:head>

<div class="camera-page">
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
			{#key streamUrl}
				<CameraStream
					src={streamUrl}
					alt="Live view of the printer"
					orientation={$cameraSettings}
					onerror={() => (failed = true)}
				/>
			{/key}
		{/if}
	</section>
</div>

<style>
	.camera-page {
		width: 100%;
		height: 100%;
		padding: 16px 16px var(--dock-clearance);
		box-sizing: border-box;
	}

	.camera-view {
		height: 100%;
		border-radius: 19.2px;
		box-shadow: var(--shadow-panel);
		overflow: hidden;
		background: var(--color-black);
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
