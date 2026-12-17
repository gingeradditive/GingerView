<script lang="ts">
	import { onMount } from 'svelte';
	import { Maximize2, VideoOff } from 'lucide-svelte';
	import Sheet from '$lib/components/ui/Sheet.svelte';
	import { getWebcamStreamUrl } from '$lib/services/webcam';
	import { cameraSettings } from '$lib/stores/cameraStore';

	/** Falso quando la slide è fuori dalla viewport del carosello: lo stream si chiude. */
	let { visible = true }: { visible?: boolean } = $props();

	// Una camera montata capovolta o a specchio si raddrizza qui, nel browser.
	const flipH = $derived($cameraSettings?.flipHorizontal === true);
	const flipV = $derived($cameraSettings?.flipVertical === true);

	// Scheda del browser in secondo piano o telefono bloccato: nessuno guarda.
	let pageShown = $state(true);
	let expanded = $state(false);
	let failed = $state(false);
	// Cambia a ogni "Retry": basta a far ricalcolare l'indirizzo e riaprire lo stream.
	let attempt = $state(0);

	// Un MJPEG è una risposta che non finisce mai: resta aperto solo mentre qualcuno lo
	// guarda, e mai due volte (a tutto schermo la card cede lo stream alla finestra).
	const streamUrl = $derived.by(() => {
		void attempt;
		return visible && pageShown && !failed ? getWebcamStreamUrl() : null;
	});

	const retry = (): void => {
		failed = false;
		attempt += 1;
	};

	/**
	 * Togliere l'`<img>` dal DOM non basta sempre a chiudere la connessione: svuotare
	 * `src` sì. L'handler d'errore è già stato tolto, quindi lo `src` vuoto non conta
	 * come camera assente.
	 */
	const stream = (node: HTMLImageElement) => ({
		destroy: () => {
			node.removeAttribute('src');
		}
	});

	onMount(() => {
		const onVisibility = (): void => {
			pageShown = document.visibilityState === 'visible';
		};
		onVisibility();
		document.addEventListener('visibilitychange', onVisibility);
		return () => document.removeEventListener('visibilitychange', onVisibility);
	});
</script>

<section class="camera-panel" aria-label="Camera">
	{#if failed}
		<div class="camera-off">
			<VideoOff size={40} />
			<p>Camera not available.</p>
			<button type="button" class="btn btn-secondary" onclick={retry}>Retry</button>
		</div>
	{:else}
		<button
			type="button"
			class="camera-view"
			aria-label="Open the camera full screen"
			onclick={() => (expanded = true)}
		>
			{#if streamUrl && !expanded}
				{#key streamUrl}
					<img
						src={streamUrl}
						alt=""
						class:flip-h={flipH}
						class:flip-v={flipV}
						use:stream
						onerror={() => (failed = true)}
					/>
				{/key}
			{/if}
			<span class="expand-icon" aria-hidden="true"><Maximize2 size={20} /></span>
		</button>
	{/if}
	<div class="camera-info">
		<span class="camera-label">CAMERA</span>
	</div>
</section>

{#if expanded}
	<Sheet label="Camera" size="xl" tall showClose onClose={() => (expanded = false)}>
		{#snippet header()}<h3>Camera</h3>{/snippet}
		<div class="camera-full">
			{#if failed}
				<div class="camera-off">
					<VideoOff size={40} />
					<p>Camera not available.</p>
					<button type="button" class="btn btn-secondary" onclick={retry}>Retry</button>
				</div>
			{:else if streamUrl}
				{#key streamUrl}
					<img
						src={streamUrl}
						alt="Live view of the printer"
						class:flip-h={flipH}
						class:flip-v={flipV}
						use:stream
						onerror={() => (failed = true)}
					/>
				{/key}
			{/if}
		</div>
	</Sheet>
{/if}

<style>
	.camera-panel {
		display: flex;
		flex-direction: column;
		height: 100%;
		box-sizing: border-box;
		background: var(--color-white);
		border-radius: 19.2px;
		box-shadow: var(--shadow-panel);
		overflow: hidden;
	}

	.camera-view {
		position: relative;
		flex: 1;
		min-height: 0;
		padding: 0;
		border: none;
		background: var(--color-black);
		cursor: pointer;
	}

	.camera-view img,
	.camera-full img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: contain;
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

	.expand-icon {
		position: absolute;
		right: 12px;
		bottom: 12px;
		display: inline-flex;
		padding: 8px;
		border-radius: 50%;
		background: rgba(var(--rgb-black), 0.55);
		color: var(--color-white);
	}

	.camera-off {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 12px;
		padding: 16px;
		color: var(--color-text-soft);
		text-align: center;
	}

	.camera-off p {
		margin: 0;
		font-size: var(--dashboard-subtitle-size, 1rem);
		font-weight: 500;
	}

	.camera-info {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 12px 16px;
	}

	/* Dimensioni comuni a tutte le card, calcolate in DashboardCarousel. */
	.camera-label {
		font-size: var(--dashboard-title-size);
		font-weight: 700;
		color: var(--color-black);
		line-height: 1.1;
		letter-spacing: 0.02em;
	}

	.camera-full {
		display: flex;
		height: 100%;
		border-radius: 12px;
		overflow: hidden;
		background: var(--color-black);
	}

	/* Nella finestra lo sfondo è scuro: il testo dello stato d'errore si schiarisce. */
	.camera-full .camera-off {
		color: var(--color-gray-light);
	}

	.camera-full .camera-off p {
		font-size: 1rem;
	}
</style>
