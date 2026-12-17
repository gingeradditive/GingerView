<script lang="ts">
	import { resolve } from '$app/paths';
	import { getFileMetadata } from '$lib/services/moonraker-files';
	import { subscribeWhileVisible } from '$lib/services/panel-subscription.svelte';
	import { formatDuration } from '$lib/utils/format';

	/**
	 * Lo stato della stampa sopra il video: percentuale e tempo che manca, solo mentre
	 * si stampa. Porta alla dashboard, dove stanno i comandi.
	 */
	type PrintJobStatus = {
		print_stats?: { state?: string; filename?: string; print_duration?: number };
		virtual_sdcard?: { progress?: number };
	};

	let printState = $state('standby');
	let progress = $state(0);
	let remainingSeconds = $state<number | null>(null);

	// La stima dello slicer serve solo all'inizio, quando l'avanzamento non dice ancora nulla.
	let estimatedTotalSeconds: number | null = null;
	let lastFilename: string | null = null;

	const loadEstimate = async (filename: string): Promise<void> => {
		if (filename === lastFilename) return;
		lastFilename = filename;
		estimatedTotalSeconds = null;
		try {
			estimatedTotalSeconds = (await getFileMetadata(filename)).estimated_time ?? null;
		} catch {
			// Senza stima resta la sola percentuale.
		}
	};

	// Stesso conto della card del job in dashboard: i due numeri devono coincidere.
	subscribeWhileVisible<PrintJobStatus>(
		'camera-print-badge',
		() => 'print_stats&virtual_sdcard',
		(status) => {
			printState = status.print_stats?.state ?? 'standby';
			const filename = status.print_stats?.filename ?? '';
			if (filename) loadEstimate(filename);

			const duration = status.print_stats?.print_duration ?? 0;
			const prog = status.virtual_sdcard?.progress ?? 0;
			progress = Math.round(prog * 100);

			if (prog > 0.001 && duration > 0) remainingSeconds = duration / prog - duration;
			else if (estimatedTotalSeconds && estimatedTotalSeconds > 0)
				remainingSeconds = Math.max(0, estimatedTotalSeconds - duration);
			else remainingSeconds = null;
		}
	);

	const paused = $derived(printState === 'paused');
	const shown = $derived(printState === 'printing' || paused);
	const text = $derived.by(() => {
		if (paused) return `Paused · ${progress}%`;
		const left = remainingSeconds && remainingSeconds > 0 ? formatDuration(remainingSeconds) : null;
		return left ? `${progress}% · ${left}` : `${progress}%`;
	});
</script>

{#if shown}
	<a class="print-badge" href={resolve('/')} aria-label="Print status, open the dashboard">
		<span class="dot" class:paused></span>
		{text}
	</a>
{/if}

<style>
	.print-badge {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		height: 44px;
		padding: 0 14px;
		box-sizing: border-box;
		border-radius: 12px;
		background: var(--color-white);
		box-shadow: var(--shadow-panel);
		color: var(--color-text-muted);
		font-size: 0.95rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		text-decoration: none;
		white-space: nowrap;
	}

	.dot {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--color-red);
	}

	.dot.paused {
		background: var(--color-text-subtle);
	}
</style>
