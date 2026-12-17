<script lang="ts">
	import { swipeHint } from '$lib/actions/swipe-hint';
	import CarouselSwipeHint from '$lib/components/CarouselSwipeHint.svelte';
	import { onMount } from 'svelte';
	import emblaCarouselSvelte from 'embla-carousel-svelte';
	import type { EmblaCarouselType, EmblaOptionsType } from 'embla-carousel';
	import DashboardJobInfoCard from '$lib/components/DashboardJobInfoCard.svelte';
	import DashboardTemperaturePanel from '$lib/components/DashboardTemperaturePanel.svelte';
	import DashboardFlowPanel from '$lib/components/DashboardFlowPanel.svelte';
	import DashboardZHeightPanel from '$lib/components/DashboardZHeightPanel.svelte';
	import DashboardPelletPanel from '$lib/components/DashboardPelletPanel.svelte';
	import DashboardSpeedPanel from '$lib/components/DashboardSpeedPanel.svelte';
	import DashboardCameraPanel from '$lib/components/DashboardCameraPanel.svelte';
	import { cameraSettings, ensureCameraSettings } from '$lib/stores/cameraStore';

	// La telecamera è un accessorio: la sua card c'è solo se è accesa in Settings → Camera.
	// Finché le impostazioni non sono note (`null`) non c'è, così non compare per poi sparire.
	const hasCamera = $derived($cameraSettings?.enabled === true);
	const pageCount = $derived(hasCamera ? 6 : 5);

	// Stessa condizione dell'ultima media query in fondo al file: tutti i pannelli
	// sono tutti a schermo e non c'è niente da far scorrere.
	const allVisibleQuery = '(min-width: 1200px) and (min-height: 600px)';
	// Da qui in su si vedono tre card: allineate a sinistra come prima, senza le vicine ai lati.
	const tabletQuery = '(min-width: 768px) and (min-height: 600px)';

	let emblaApi: EmblaCarouselType | undefined = $state();
	// Vero quando tutte le card sono a schermo e il carosello è spento.
	let allVisible = $state(false);

	// Le slide che si vedono adesso. Embla tiene tutte le slide nel DOM, quindi senza
	// questo elenco i pannelli fuori schermo continuerebbero a interrogare Moonraker:
	// ognuno riceve `visible` e sospende il polling quando esce di scena.
	let slidesInView = $state<number[]>([]);

	const options: EmblaOptionsType = {
		axis: 'x',
		loop: true,
		// Su telefono la card sta al centro e le vicine spuntano ai lati: si vede che si scorre.
		align: 'center',
		startIndex: 2,
		// Una slide che tocca soltanto il bordo (la prima fuori schermo, su tablet) non è in
		// vista: senza soglia risultava visibile e la telecamera apriva lo stream per nessuno.
		inViewThreshold: 0.01,
		// Con tutto a schermo il carosello si spegne: niente trascinamento a vuoto.
		breakpoints: {
			[tabletQuery]: { align: 'start' },
			[allVisibleQuery]: { active: false }
		}
	};

	const onInit = (event: CustomEvent<EmblaCarouselType>): void => {
		emblaApi = event.detail;
		slidesInView = emblaApi.slidesInView();
		emblaApi.on('slidesInView', () => {
			slidesInView = emblaApi!.slidesInView();
		});
		emblaApi.on('reInit', () => {
			slidesInView = emblaApi!.slidesInView();
		});
	};

	// Da spento Embla non tiene più il conto delle slide visibili: lì sono tutte.
	const isInView = (index: number): boolean => allVisible || slidesInView.includes(index);

	// Stessa condizione della media query in fondo al file.
	const updateAllVisible = (): void => {
		allVisible = window.matchMedia(allVisibleQuery).matches;
	};

	onMount(() => {
		ensureCameraSettings();
		updateAllVisible();
		window.addEventListener('resize', updateAllVisible);
		return () => window.removeEventListener('resize', updateAllVisible);
	});
</script>

<div class="dashboard-carousel" style:--slide-count={pageCount}>
	<div
		class="embla"
		use:emblaCarouselSvelte={{ options, plugins: [] }}
		use:swipeHint={{ embla: emblaApi }}
		onemblaInit={onInit}
	>
		<div class="embla__container">
			<div class="embla__slide">
				<DashboardZHeightPanel visible={isInView(0)} />
			</div>
			<div class="embla__slide">
				<DashboardSpeedPanel visible={isInView(1)} />
			</div>
			<!-- Al centro il job e, sotto, il feeding: metà altezza ciascuno. -->
			<div class="embla__slide">
				<div class="slide-stack">
					<div class="stack-half">
						<DashboardJobInfoCard visible={isInView(2)} />
					</div>
					<div class="stack-half">
						<DashboardPelletPanel visible={isInView(2)} />
					</div>
				</div>
			</div>
			<div class="embla__slide">
				<DashboardFlowPanel visible={isInView(3)} />
			</div>
			<div class="embla__slide">
				<DashboardTemperaturePanel visible={isInView(4)} />
			</div>
			{#if hasCamera}
				<div class="embla__slide">
					<DashboardCameraPanel visible={isInView(5)} />
				</div>
			{/if}
		</div>
	</div>
	<div class="hint-slot">
		<CarouselSwipeHint />
	</div>
</div>

<style>
	.dashboard-carousel {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		width: 100%;
		height: 100%;
		min-height: 0;
	}

	.embla {
		width: 100%;
		flex: 1;
		min-height: 0;
		overflow: hidden;
		padding: 10px 0;
		box-sizing: border-box;
	}

	.embla__container {
		display: flex;
		height: 100%;
		margin-left: -1.5rem;
	}

	.embla__slide {
		flex: 0 0 100%;
		min-width: 0;
		height: 100%;
		padding-left: 1.5rem;
		box-sizing: border-box;
		/* Il riferimento per i testi delle card: il contenuto della slide è la card intera. */
		container-type: size;
	}

	/* Testi delle card della dashboard: titolo come "FLOW", sottotitolo come "Let me extrude!".
	   Registrate come <length>, le unità cq si risolvono qui, sulla slide, e le card ereditano
	   già i px; senza registrazione si risolverebbero sul container più vicino a chi le usa,
	   diverso in ogni card (la colonna di Z HEIGHT, il cerchio di FLOW). Stanno qui e non in
	   app.css perché Tailwind ci aggiunge un fallback per Safari che le riporta al valore
	   iniziale su ogni elemento. Il valore iniziale non può essere in rem. */
	@property --dashboard-title-size {
		syntax: '<length>';
		inherits: true;
		initial-value: 32px;
	}

	@property --dashboard-subtitle-size {
		syntax: '<length>';
		inherits: true;
		initial-value: 27.2px;
	}

	/* Stessa misura del cerchio di FLOW (il quadrato più grande dentro la card, tolti i
	   16px di padding): ogni card scrive titolo e sottotitolo con le stesse dimensioni. */
	.embla__slide > :global(*) {
		--dashboard-title-size: min(2rem, calc((min(100cqw, 100cqh) - 32px) * 0.12));
		--dashboard-subtitle-size: min(1.7rem, calc((min(100cqw, 100cqh) - 32px) * 0.09));
	}

	/* Colonna centrale: due card una sopra l'altra, metà altezza ciascuna. */
	.slide-stack {
		display: flex;
		flex-direction: column;
		/* Lo stesso spazio che c'è tra le slide: 1.5rem, 12px sul telefono (vedi sotto). */
		gap: 1.5rem;
		height: 100%;
	}

	/* Ogni metà ha le sue misure di titolo e sottotitolo: con quelle della slide intera
	   "FEEDING" non starebbe nell'anello, che qui è grande la metà. */
	.stack-half {
		flex: 1 1 0;
		min-height: 0;
		container-type: size;
	}

	/* Sulla card dentro la metà, non sulla metà: le unità cq di un container si riferiscono
	   al container sopra di lui, qui la slide intera. */
	.stack-half > :global(*) {
		--dashboard-title-size: min(2rem, calc((min(100cqw, 100cqh) - 32px) * 0.12));
		--dashboard-subtitle-size: min(1.7rem, calc((min(100cqw, 100cqh) - 32px) * 0.09));
	}

	/* Lo spazio tra le due card è lo stesso che c'è tra le slide: 1.5rem, 12px sul
	   telefono (vedi sotto). */
	@media (min-width: 768px) and (max-width: 1199.98px) and (min-height: 600px) {
		.embla__slide {
			flex: 0 0 calc(100% / 3);
		}
	}

	@media (min-width: 1200px) and (min-height: 600px) {
		.embla__slide {
			flex: 0 0 calc(100% / var(--slide-count));
		}
	}

	/* Telefono, una card alla volta: la card al centro all'84% e le vicine che spuntano ai lati,
	   così si vede che si scorre. Il carosello esce dai 16px di margine della pagina e arriva al
	   bordo dello schermo; tra le card 12px invece di 24, divisi a metà sui due lati. */
	@media (max-width: 767.98px), (max-height: 599.98px) {
		.embla {
			width: calc(100% + 32px);
			margin-inline: -16px;
		}

		.embla__container {
			margin-left: 0;
		}

		.embla__slide {
			flex: 0 0 84%;
			padding: 0 6px;
		}

		.slide-stack {
			gap: 12px;
		}
	}

	/* Con tutte le card a schermo non c'è niente da scorrere: niente scritta. */
	.hint-slot {
		flex-shrink: 0;
	}

	@media (min-width: 1200px) and (min-height: 600px) {
		.hint-slot {
			display: none;
		}
	}
</style>
