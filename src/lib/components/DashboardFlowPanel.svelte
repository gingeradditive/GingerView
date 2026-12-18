<script lang="ts">
	import { onMount } from 'svelte';
	import { subscribeWhileVisible } from '$lib/services/panel-subscription.svelte';
	import { fetchFilamentDiameter } from '$lib/services/moonraker-extruder';

	/** Falso quando la slide è fuori dalla viewport del carosello: l'iscrizione si ferma. */
	let { visible = true }: { visible?: boolean } = $props();

	type FlowStatus = {
		print_stats?: { state?: string };
		motion_report?: { live_extruder_velocity?: number };
		gcode_move?: { speed?: number; extrude_factor?: number };
	};

	const dataSource = 'dashboard-flow';
	const dataQuery = 'gcode_move&motion_report&print_stats';
	const minValue = 0;
	const maxValue = 800;
	const radius = 88;
	const circumference = 2 * Math.PI * radius;

	// Sezione del filamento in mm², da `filament_diameter` della config: finché non arriva
	// il flusso resta a zero piuttosto che mostrare un numero calcolato su un diametro inventato.
	let filamentArea = $state<number | null>(null);
	// Velocità del filamento in mm/s da motion_report; null se l'oggetto non c'è.
	let extruderVelocity = $state<number | null>(null);
	let fallbackFlow = $state(0);
	let isIdle = $state(true);

	let flowValue = $derived(
		extruderVelocity === null
			? fallbackFlow
			: filamentArea === null
				? 0
				: Math.abs(extruderVelocity) * filamentArea
	);

	onMount(() => {
		void fetchFilamentDiameter().then((diameter) => {
			if (diameter !== null) filamentArea = Math.PI * (diameter / 2) ** 2;
		});
	});

	let clampedValue = $derived(Math.min(maxValue, Math.max(minValue, flowValue)));
	let progress = $derived(isIdle ? 0 : (clampedValue - minValue) / (maxValue - minValue));
	// Mai lungo zero: col tratto arrotondato resta almeno un pallino pieno, anche a 0 mm³/s.
	let strokeDasharray = $derived(`${Math.max(progress * circumference, 0.01)} ${circumference}`);
	// A stampa ferma il flusso è zero: il ripiego su gcode_move darebbe la velocità
	// dell'ultimo movimento anche a macchina ferma.
	let shownValue = $derived(isIdle ? 0 : clampedValue);

	const updateFlow = (status: FlowStatus): void => {
		const printState = status.print_stats?.state ?? 'standby';
		isIdle = printState !== 'printing' && printState !== 'paused';

		const motionReport = status.motion_report;
		if (motionReport && typeof motionReport.live_extruder_velocity === 'number') {
			// mm/s di filamento: diventano mm³/s moltiplicati per la sezione (vedi flowValue).
			extruderVelocity = motionReport.live_extruder_velocity;
			return;
		}
		extruderVelocity = null;

		const gcodeMove = status.gcode_move;
		if (gcodeMove) {
			// Fallback: use speed (mm/s) * extrude_factor as approximate flow indicator
			const speed = typeof gcodeMove.speed === 'number' ? gcodeMove.speed / 60 : 0; // speed is in mm/min
			const extrudeFactor =
				typeof gcodeMove.extrude_factor === 'number' ? gcodeMove.extrude_factor : 1;
			fallbackFlow = speed * extrudeFactor;
		}
	};

	subscribeWhileVisible<FlowStatus>(
		dataSource,
		() => dataQuery,
		updateFlow,
		() => visible
	);
</script>

<section class="flow-panel" aria-label="Flow Rate">
	<div class="flow-gauge">
		<svg
			viewBox="0 0 220 220"
			class="circular-progress"
			role="img"
			aria-label={`Flow ${Math.round(shownValue)} mm³/s`}
		>
			<circle class="circle-bg" cx="110" cy="110" r={radius} />
			<circle class="circle" cx="110" cy="110" r={radius} stroke-dasharray={strokeDasharray} />
		</svg>
		<div class="gauge-content">
			<div class="flow-label">FLOW</div>
			<div class="flow-value">{Math.round(shownValue)} mm³/s</div>
		</div>
	</div>
</section>

<style>
	.flow-panel {
		background: var(--color-white);
		border-radius: 19.2px;
		padding: 16px;
		width: 100%;
		height: 100%;
		box-sizing: border-box;
		box-shadow: var(--shadow-panel);
		display: flex;
		align-items: center;
		justify-content: center;
		/* The gauge and its text are sized off the panel, not the viewport: the
		   card's height depends on the screen, and fixed text overflowed the circle
		   on short ones (13" laptops). */
		container-type: size;
	}

	.flow-gauge {
		/* Side of the gauge: the largest square that fits the panel. */
		--gauge: min(100cqw, 100cqh);
		position: relative;
		width: var(--gauge);
		height: var(--gauge);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.circular-progress {
		width: 100%;
		height: 100%;
		transform: rotate(90deg);
	}

	.circle-bg {
		stroke: var(--color-text-subtle);
		stroke-width: 10;
		fill: none;
		stroke-dasharray: none;
		stroke-linecap: round;
	}

	.circle {
		stroke: var(--color-red);
		stroke-width: 14;
		fill: none;
		stroke-linecap: round;
		transition: stroke-dasharray 0.3s ease;
	}

	.gauge-content {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: calc(var(--dashboard-title-size) * 0.25);
		/* Keeps the text inside the ring (inner diameter ≈ 74% of the gauge). */
		padding: 0 calc(var(--gauge) * 0.2);
		text-align: center;
		pointer-events: none;
	}

	/* Dimensioni comuni a tutte le card, calcolate in DashboardCarousel. */
	.flow-label {
		font-size: var(--dashboard-title-size);
		font-weight: 700;
		color: var(--color-black);
		line-height: 1.1;
		letter-spacing: 0.02em;
	}

	.flow-value {
		font-size: var(--dashboard-subtitle-size);
		font-weight: 500;
		color: var(--color-text-soft);
		line-height: 1.3;
	}
</style>
