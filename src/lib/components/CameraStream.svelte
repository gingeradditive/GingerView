<script lang="ts">
	import type { CameraSettings } from '$lib/types/camera';

	/**
	 * L'immagine della telecamera, raddrizzata come dicono le impostazioni. Riempie il
	 * contenitore in cui sta, senza tagliare niente.
	 *
	 * Capovolgimento e rotazione sono del browser (CSS): lo streamer manda sempre
	 * l'immagine così come la vede la webcam.
	 */
	let {
		src,
		alt = '',
		orientation,
		onerror
	}: {
		src: string;
		alt?: string;
		orientation?: Pick<CameraSettings, 'flipHorizontal' | 'flipVertical' | 'rotation'> | null;
		onerror?: () => void;
	} = $props();

	const rotation = $derived(orientation?.rotation ?? 0);
	// Di lato l'immagine va disegnata con larghezza e altezza scambiate, poi girata.
	const sideways = $derived(rotation === 90 || rotation === 270);
	const scale = $derived(
		`${orientation?.flipHorizontal ? -1 : 1} ${orientation?.flipVertical ? -1 : 1}`
	);

	/**
	 * Togliere l'`<img>` dal DOM non basta sempre a chiudere la connessione MJPEG:
	 * svuotare `src` sì. L'handler d'errore è già stato tolto, quindi lo `src` vuoto non
	 * conta come camera assente.
	 */
	const stream = (node: HTMLImageElement) => ({
		destroy: () => {
			node.removeAttribute('src');
		}
	});
</script>

<!-- Uno span: nella card sta dentro un pulsante, dove un div non è ammesso. -->
<span class="camera-stream">
	<img
		{src}
		{alt}
		class:sideways
		style:rotate="{rotation}deg"
		style:scale
		use:stream
		onerror={() => onerror?.()}
	/>
</span>

<style>
	.camera-stream {
		display: block;
		position: relative;
		width: 100%;
		height: 100%;
		overflow: hidden;
		/* Le misure dell'immagine girata si prendono da qui. */
		container-type: size;
	}

	img {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 100cqw;
		height: 100cqh;
		translate: -50% -50%;
		object-fit: contain;
	}

	img.sideways {
		width: 100cqh;
		height: 100cqw;
	}
</style>
