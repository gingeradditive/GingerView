<script lang="ts">
	import { Minus, Plus } from 'lucide-svelte';
	import { tooltip } from '$lib/actions/tooltip';

	/**
	 * Lo zoom in un pezzo solo: meno, livello, più. Solo la vista: chi lo usa tiene il
	 * valore e decide cosa fanno i tre tocchi. Il livello al centro riporta all'intera.
	 */
	let {
		value,
		min = 1,
		max = 4,
		onZoomIn,
		onZoomOut,
		onReset
	}: {
		value: number;
		min?: number;
		max?: number;
		onZoomIn: () => void;
		onZoomOut: () => void;
		onReset: () => void;
	} = $props();

	const label = $derived(`${value.toFixed(1)}×`);
</script>

<div class="zoom-stepper" role="group" aria-label="Zoom">
	<button
		type="button"
		aria-label="Zoom out"
		use:tooltip
		disabled={value <= min}
		onclick={onZoomOut}
	>
		<Minus size={24} strokeWidth={3} />
	</button>
	<button
		type="button"
		class="level"
		aria-label="Reset zoom"
		use:tooltip
		disabled={value <= min}
		onclick={onReset}
	>
		{label}
	</button>
	<button type="button" aria-label="Zoom in" use:tooltip disabled={value >= max} onclick={onZoomIn}>
		<Plus size={24} strokeWidth={3} />
	</button>
</div>

<style>
	/* Un bordo solo attorno ai tre: stesso rosso e stesso raggio dei pulsanti di stampa. */
	.zoom-stepper {
		display: inline-flex;
		align-items: stretch;
		height: 48px;
		box-sizing: border-box;
		border: 3px solid var(--color-red);
		border-radius: 12px;
		overflow: hidden;
	}

	button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		padding: 0;
		border: none;
		background: transparent;
		color: var(--color-red);
		font: inherit;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	button + button {
		border-left: 1px solid var(--color-danger-bg);
	}

	button:hover:not(:disabled) {
		background: var(--color-danger-bg);
	}

	/* Il colore, non l'opacità: il livello resta leggibile anche a immagine intera. */
	button:disabled {
		cursor: default;
		color: var(--color-text-subtle);
	}

	.level {
		width: 56px;
		font-size: 1rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.level:disabled {
		color: var(--color-text-muted);
	}
</style>
