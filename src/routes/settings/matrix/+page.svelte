<script lang="ts">
	import SettingsSheet from '$lib/components/SettingsSheet.svelte';
	import MatrixPreview from '$lib/components/MatrixPreview.svelte';
	import { onMount } from 'svelte';
	import { LoaderCircle, Minus, Plus, Sun, SunDim, TriangleAlert } from 'lucide-svelte';
	import {
		describeMatrixError,
		fetchMatrixFrame,
		fetchMatrixStatus,
		updateMatrix
	} from '$lib/services/matrix-api';
	import {
		MATRIX_BRIGHTNESS_MAX,
		MATRIX_BRIGHTNESS_MIN,
		MATRIX_CUSTOM_TEXT_MAX,
		MATRIX_IDLE_SECONDS_MAX,
		MATRIX_IDLE_SECONDS_MIN,
		type MatrixAfterPrintDisplay,
		type MatrixFrame,
		type MatrixIdleItem,
		type MatrixIdleItemId,
		type MatrixPrintDisplay,
		type MatrixScrollSpeed,
		type MatrixStatus
	} from '$lib/types/matrix';

	/**
	 * Matrice LED: cosa mostra durante la stampa, a stampante pronta e dopo una
	 * stampa, luminosità, scorrimento, interruttore. Ogni scelta si applica subito,
	 * senza un tasto Save, e l'anteprima in alto mostra la matrice vera: la si vede
	 * cambiare anche senza essere davanti alla stampante.
	 */

	/** Ogni quanto chiedere il frame: abbastanza da seguire uno scorrimento. */
	const FRAME_POLL_MS = 400;

	const PRINT_OPTIONS: { id: MatrixPrintDisplay; label: string; sample: string }[] = [
		{ id: 'text', label: 'Text', sample: 'Printing' },
		{ id: 'percent', label: 'Percentage', sample: '47%' },
		{ id: 'bar', label: 'Progress bar', sample: '▰▰▰▰▱▱▱▱' },
		{ id: 'percentBar', label: '% and bar', sample: '▰▰▰▱▱ 47%' },
		{ id: 'elapsed', label: 'Time elapsed', sample: '3h 12m' },
		{ id: 'remaining', label: 'Time left', sample: '-2h 48m' }
	];

	const SCROLL_OPTIONS: { id: MatrixScrollSpeed; label: string }[] = [
		{ id: 'slow', label: 'Slow' },
		{ id: 'normal', label: 'Normal' },
		{ id: 'fast', label: 'Fast' }
	];

	const AFTER_PRINT_OPTIONS: { id: MatrixAfterPrintDisplay; label: string }[] = [
		{ id: 'message', label: 'Message' },
		{ id: 'duration', label: 'Print time' },
		{ id: 'both', label: 'Both' }
	];

	/** I passi del "torna a pronta dopo": fitti all'inizio, larghi verso le ore. */
	const RETURN_STEPS = [0, 5, 10, 15, 30, 45, 60, 90, 120, 180, 240];

	const IDLE_LABELS: Record<MatrixIdleItemId, { title: string; hint: string }> = {
		ready: { title: 'G2 Ready', hint: 'The printer is ready.' },
		ip: { title: 'IP address', hint: 'Where to open GingerView. Skipped without a network.' },
		serial: { title: 'Serial number', hint: 'The serial number of this printer.' },
		custom: { title: 'Your text', hint: 'Long texts scroll.' }
	};

	let status = $state<MatrixStatus | null>(null);
	let frame = $state<MatrixFrame | null>(null);
	/** Valore mentre il dito trascina, salvato solo al rilascio (`change`). */
	let draftBrightness = $state<number | null>(null);
	/** Testo personalizzato mentre si scrive, salvato all'uscita dal campo o con Invio. */
	let customDraft = $state('');
	let isLoading = $state(true);
	let isSaving = $state(false);
	let loadError = $state('');

	let shownBrightness = $derived(draftBrightness ?? status?.brightness ?? 0);
	let fill = $derived(
		((shownBrightness - MATRIX_BRIGHTNESS_MIN) / (MATRIX_BRIGHTNESS_MAX - MATRIX_BRIGHTNESS_MIN)) *
			100
	);
	let enabledIdleCount = $derived(status?.idleItems.filter((item) => item.enabled).length ?? 0);
	let customTrimmed = $derived(customDraft.trim());

	onMount(() => {
		load();
		pollFrame();
		const timer = window.setInterval(pollFrame, FRAME_POLL_MS);
		return () => window.clearInterval(timer);
	});

	async function load() {
		isLoading = true;
		loadError = '';
		try {
			status = await fetchMatrixStatus();
			customDraft = status.customText;
		} catch (e) {
			loadError = describeMatrixError(e, 'Failed to read the LED matrix settings.');
		} finally {
			isLoading = false;
		}
	}

	async function pollFrame() {
		if (document.hidden) return;
		try {
			frame = await fetchMatrixFrame();
		} catch {
			frame = null;
		}
	}

	/**
	 * Ottimista: la scelta compare subito, e se la stampante la rifiuta si torna
	 * a quello che dice lei. Il toast d'errore lo emette updateMatrix().
	 */
	async function save(changes: Partial<MatrixStatus>) {
		if (!status) return;
		const previous = status;
		status = { ...status, ...changes };
		isSaving = true;
		try {
			status = await updateMatrix(changes);
		} catch {
			status = previous;
		} finally {
			isSaving = false;
			customDraft = status.customText;
		}
	}

	function commitBrightness(level: number) {
		draftBrightness = null;
		if (status && level !== status.brightness) save({ brightness: level });
	}

	function commitCustomText() {
		if (!status) return;
		if (!customTrimmed) {
			customDraft = status.customText; // vuoto non è accettato: si torna all'ultimo
			return;
		}
		if (customTrimmed !== status.customText) save({ customText: customTrimmed });
	}

	function updateIdleItem(id: MatrixIdleItemId, changes: Partial<MatrixIdleItem>) {
		if (!status) return;
		// L'API vuole sempre l'elenco completo: è anche l'ordine del ciclo.
		save({
			idleItems: status.idleItems.map((item) => (item.id === id ? { ...item, ...changes } : item))
		});
	}

	function clampSeconds(value: number): number {
		return Math.min(MATRIX_IDLE_SECONDS_MAX, Math.max(MATRIX_IDLE_SECONDS_MIN, value));
	}

	function stepReturn(direction: 1 | -1) {
		if (!status) return;
		const current = status.returnToIdleMinutes;
		const next =
			direction > 0
				? RETURN_STEPS.find((step) => step > current)
				: [...RETURN_STEPS].reverse().find((step) => step < current);
		if (next !== undefined) save({ returnToIdleMinutes: next });
	}

	function formatMinutes(minutes: number): string {
		if (minutes === 0) return 'Never';
		if (minutes < 60) return `${minutes} min`;
		const hours = minutes / 60;
		return Number.isInteger(hours) ? `${hours} h` : `${Math.floor(hours)} h ${minutes % 60} min`;
	}
</script>

<svelte:head>
	<title>LED matrix · G2</title>
</svelte:head>

{#snippet segmented<T extends string>(
	options: { id: T; label: string }[],
	value: T,
	labelledby: string,
	onPick: (id: T) => void
)}
	<div class="segmented" role="radiogroup" aria-labelledby={labelledby}>
		{#each options as option (option.id)}
			<button
				type="button"
				role="radio"
				class:active={value === option.id}
				aria-checked={value === option.id}
				onclick={() => value !== option.id && onPick(option.id)}>{option.label}</button
			>
		{/each}
	</div>
{/snippet}

<SettingsSheet title="LED matrix" size="lg">
	{#if isLoading}
		<div class="state"><LoaderCircle class="spin" /> Checking the LED matrix…</div>
	{:else if loadError || !status}
		<div class="state error">
			<TriangleAlert />
			{loadError}
		</div>
	{:else}
		<div class="hero">
			<div class="preview" class:dimmed={!status.enabled}>
				{#if frame?.available}
					<MatrixPreview
						rows={frame.rows}
						width={frame.width}
						height={frame.height}
						brightness={frame.brightness}
						label={status.enabled ? 'What the LED matrix shows now' : 'The LED matrix is off'}
					/>
				{:else}
					<MatrixPreview rows={[]} label="Live preview not available" />
					<span class="preview-note">Live preview isn't available.</span>
				{/if}
			</div>

			<button
				type="button"
				class="switch-row"
				role="switch"
				aria-checked={status.enabled}
				disabled={isSaving}
				onclick={() => status && save({ enabled: !status.enabled })}
			>
				<span class="row-text">
					<span class="row-title">Show on the matrix</span>
					<span class="row-hint">
						{#if status.enabled}
							The preview above is the matrix on the printer, live.
						{:else}
							Off until the printer restarts. Handy for filming.
						{/if}
					</span>
				</span>
				<span class="track" class:on={status.enabled} aria-hidden="true"
					><span class="thumb"></span></span
				>
			</button>
		</div>

		<div class="columns" class:muted={!status.enabled}>
			<div class="column">
				<section class="card">
					<h3>Look</h3>
					<div class="field">
						<span class="field-label" id="matrix-brightness-label">Brightness</span>
						<div class="slider-row">
							<SunDim aria-hidden="true" />
							<input
								type="range"
								min={MATRIX_BRIGHTNESS_MIN}
								max={MATRIX_BRIGHTNESS_MAX}
								step="1"
								aria-labelledby="matrix-brightness-label"
								value={shownBrightness}
								style:--fill="{fill}%"
								oninput={(e) =>
									(draftBrightness = Number((e.currentTarget as HTMLInputElement).value))}
								onchange={(e) =>
									commitBrightness(Number((e.currentTarget as HTMLInputElement).value))}
							/>
							<Sun aria-hidden="true" />
						</div>
					</div>
					<div class="field">
						<span class="field-label" id="matrix-scroll-label">Scrolling speed</span>
						{@render segmented(SCROLL_OPTIONS, status.scrollSpeed, 'matrix-scroll-label', (id) =>
							save({ scrollSpeed: id })
						)}
						<span class="field-hint">For texts too long to fit.</span>
					</div>
				</section>

				<section class="card">
					<h3 id="matrix-print-label">While printing</h3>
					<div class="options" role="radiogroup" aria-labelledby="matrix-print-label">
						{#each PRINT_OPTIONS as option (option.id)}
							<button
								type="button"
								class="option"
								class:active={status.printDisplay === option.id}
								role="radio"
								aria-checked={status.printDisplay === option.id}
								onclick={() =>
									status?.printDisplay !== option.id && save({ printDisplay: option.id })}
							>
								<span class="sample" aria-hidden="true">{option.sample}</span>
								<span class="option-label">{option.label}</span>
							</button>
						{/each}
					</div>
					<span class="field-hint">Times update once a minute.</span>
				</section>
			</div>

			<div class="column">
				<section class="card">
					<h3>When ready</h3>
					<span class="field-hint lead">Shown one after the other, each for the time you pick.</span
					>
					<ul class="idle-list">
						{#each status.idleItems as item (item.id)}
							{@const label = IDLE_LABELS[item.id]}
							{@const lastOne = item.enabled && enabledIdleCount === 1}
							<li class="idle-item">
								<div class="idle-row">
									<button
										type="button"
										class="switch-row"
										role="switch"
										aria-checked={item.enabled}
										disabled={lastOne}
										title={lastOne ? 'At least one item stays on.' : undefined}
										onclick={() => updateIdleItem(item.id, { enabled: !item.enabled })}
									>
										<span class="track small" class:on={item.enabled} aria-hidden="true"
											><span class="thumb"></span></span
										>
										<span class="row-text">
											<span class="row-title">{label.title}</span>
											<span class="row-hint">{label.hint}</span>
										</span>
									</button>
									<div class="stepper" class:dim={!item.enabled}>
										<button
											type="button"
											aria-label="Shorter: {label.title}"
											disabled={item.seconds <= MATRIX_IDLE_SECONDS_MIN}
											onclick={() =>
												updateIdleItem(item.id, { seconds: clampSeconds(item.seconds - 1) })}
										>
											<Minus />
										</button>
										<span class="value" aria-live="polite">{item.seconds} s</span>
										<button
											type="button"
											aria-label="Longer: {label.title}"
											disabled={item.seconds >= MATRIX_IDLE_SECONDS_MAX}
											onclick={() =>
												updateIdleItem(item.id, { seconds: clampSeconds(item.seconds + 1) })}
										>
											<Plus />
										</button>
									</div>
								</div>
								{#if item.id === 'custom' && item.enabled}
									<div class="custom-text">
										<input
											type="text"
											aria-label="Text to show on the matrix"
											maxlength={MATRIX_CUSTOM_TEXT_MAX}
											placeholder="Ginger Additive"
											bind:value={customDraft}
											onchange={commitCustomText}
											onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
										/>
										<span class="counter">{customTrimmed.length}/{MATRIX_CUSTOM_TEXT_MAX}</span>
									</div>
								{/if}
							</li>
						{/each}
					</ul>
				</section>

				<section class="card">
					<h3>After a print</h3>
					<div class="field">
						<span class="field-label" id="matrix-after-label">Show</span>
						{@render segmented(
							AFTER_PRINT_OPTIONS,
							status.afterPrintDisplay,
							'matrix-after-label',
							(id) => save({ afterPrintDisplay: id })
						)}
						<span class="field-hint"
							>"Finish" or "Cancel", how long the print took, or the two in turn.</span
						>
					</div>
					<div class="field inline">
						<span class="row-text">
							<span class="field-label">Back to ready after</span>
							<span class="field-hint">Then the "When ready" items come back.</span>
						</span>
						<div class="stepper">
							<button
								type="button"
								aria-label="Sooner"
								disabled={status.returnToIdleMinutes <= RETURN_STEPS[0]}
								onclick={() => stepReturn(-1)}
							>
								<Minus />
							</button>
							<span class="value wide" aria-live="polite"
								>{formatMinutes(status.returnToIdleMinutes)}</span
							>
							<button
								type="button"
								aria-label="Later"
								disabled={status.returnToIdleMinutes >= RETURN_STEPS[RETURN_STEPS.length - 1]}
								onclick={() => stepReturn(1)}
							>
								<Plus />
							</button>
						</div>
					</div>
				</section>
			</div>
		</div>
	{/if}
</SettingsSheet>

<style>
	.state {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		padding: 40px 0;
		color: var(--color-text-soft);
		font-size: 0.95rem;
	}
	.state.error {
		color: var(--color-red);
	}

	/* --- anteprima e interruttore principale -------------------------------- */

	.hero {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.preview {
		position: relative;
		padding: 14px 16px;
		border-radius: 14px;
		background: #120403;
		box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.04);
		transition: opacity 0.2s ease;
	}
	.preview.dimmed {
		opacity: 0.6;
	}
	.preview-note {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		font-size: 0.85rem;
		font-weight: 600;
		color: rgba(255, 255, 255, 0.7);
	}

	/* --- colonne: una sul telefono, due da tablet in su -------------------- */

	.columns {
		margin-top: 20px;
		display: grid;
		gap: 16px;
		transition: opacity 0.2s ease;
	}
	.columns.muted {
		opacity: 0.55;
	}
	.column {
		display: flex;
		flex-direction: column;
		gap: 16px;
		min-width: 0;
	}
	@media (min-width: 768px) {
		.columns {
			grid-template-columns: 1fr 1fr;
			align-items: start;
		}
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 16px;
		border: 1px solid var(--color-border-light);
		border-radius: 14px;
		background: var(--color-white);
	}
	h3 {
		margin: 0;
		font-size: 1rem;
		font-weight: 800;
		color: var(--color-black);
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.field.inline {
		flex-direction: row;
		align-items: center;
		gap: 12px;
	}
	.field-label {
		font-size: 0.9rem;
		font-weight: 700;
		color: var(--color-text-secondary);
	}
	.field-hint {
		font-size: 0.8rem;
		color: var(--color-text-subtle);
	}
	.field-hint.lead {
		margin-top: -8px;
	}

	/* --- interruttori (stessi di HomingWarningModal) ------------------------ */

	.switch-row {
		flex: 1;
		min-width: 0;
		width: 100%;
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 0;
		border: none;
		background: none;
		text-align: left;
		cursor: pointer;
	}
	.switch-row:disabled {
		cursor: not-allowed;
	}
	.row-text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.row-title {
		font-size: 0.95rem;
		font-weight: 700;
		color: var(--color-black);
	}
	.row-hint {
		font-size: 0.8rem;
		font-weight: 500;
		color: var(--color-text-subtle);
	}
	.track {
		flex-shrink: 0;
		position: relative;
		width: 52px;
		height: 30px;
		border-radius: 15px;
		background: var(--color-text-subtle);
		transition: background 0.2s ease;
	}
	.switch-row:hover:not(:disabled) .track:not(.on) {
		background: var(--color-text-muted);
	}
	.track.on {
		background: var(--color-red);
	}
	.switch-row:disabled .track.on {
		opacity: 0.6;
	}
	.thumb {
		position: absolute;
		top: 3px;
		left: 3px;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: var(--color-white);
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
		transition: transform 0.2s ease;
	}
	.track.on .thumb {
		transform: translateX(22px);
	}
	.track.small {
		width: 40px;
		height: 24px;
		border-radius: 12px;
	}
	.track.small .thumb {
		width: 18px;
		height: 18px;
	}
	.track.small.on .thumb {
		transform: translateX(16px);
	}
	.switch-row:focus-visible .track {
		outline: 2px solid var(--color-red);
		outline-offset: 2px;
	}

	/* --- slider (stesso di QuickActionSliderPopup) -------------------------- */

	.slider-row {
		display: grid;
		grid-template-columns: 24px 1fr 24px;
		align-items: center;
		justify-items: center;
		gap: 12px;
		color: var(--color-red);
	}
	input[type='range'] {
		width: 100%;
		height: 10px;
		appearance: none;
		border-radius: 5px;
		background: linear-gradient(
			90deg,
			var(--color-red) var(--fill),
			var(--color-surface-sunken) var(--fill)
		);
		cursor: pointer;
	}
	input[type='range']::-webkit-slider-thumb {
		appearance: none;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: var(--color-white);
		box-shadow:
			0 0 0 3px var(--color-red),
			0 2px 6px rgba(var(--rgb-black), 0.2);
		cursor: pointer;
	}
	input[type='range']::-moz-range-thumb {
		width: 28px;
		height: 28px;
		border: none;
		border-radius: 50%;
		background: var(--color-white);
		box-shadow:
			0 0 0 3px var(--color-red),
			0 2px 6px rgba(var(--rgb-black), 0.2);
		cursor: pointer;
	}

	/* --- scelte a segmenti e a schede (come ZOffsetSheet) ------------------- */

	.segmented {
		display: grid;
		grid-auto-columns: 1fr;
		grid-auto-flow: column;
		gap: 4px;
		padding: 4px;
		border-radius: 12px;
		background: var(--color-surface-sunken);
	}
	.segmented button {
		min-height: 40px;
		border: none;
		border-radius: 9px;
		background: none;
		font: inherit;
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--color-text-muted);
		cursor: pointer;
	}
	.segmented button.active {
		background: var(--color-white);
		color: var(--color-red);
		box-shadow: 0 1px 3px rgba(var(--rgb-black), 0.12);
	}
	.segmented button:focus-visible {
		outline: 2px solid var(--color-red);
		outline-offset: 1px;
	}

	.options {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 10px;
	}
	.option {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
		min-width: 0;
		background: var(--color-white);
		border: 1px solid var(--color-border-light);
		border-radius: 10px;
		padding: 10px;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.option:hover {
		background: var(--color-background);
	}
	.option.active {
		border: 2px solid var(--color-red);
		padding: 9px;
	}
	.sample {
		width: 100%;
		box-sizing: border-box;
		padding: 4px 8px;
		border-radius: 6px;
		background: #1a0605;
		color: #ff4a3d;
		font-family: ui-monospace, 'SF Mono', Menlo, monospace;
		font-size: 0.8rem;
		font-weight: 700;
		white-space: nowrap;
		overflow: hidden;
	}
	.option-label {
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--color-text-muted);
	}
	.option.active .option-label {
		color: var(--color-red);
	}

	/* --- voci di riposo ----------------------------------------------------- */

	.idle-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
	}
	.idle-item {
		padding: 12px 0;
		border-top: 1px solid var(--color-border-light);
	}
	.idle-item:first-child {
		padding-top: 0;
		border-top: none;
	}
	.idle-item:last-child {
		padding-bottom: 0;
	}
	.idle-row {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.custom-text {
		margin: 10px 0 0 54px;
		position: relative;
	}
	.custom-text input {
		width: 100%;
		box-sizing: border-box;
		padding: 10px 56px 10px 12px;
		border: 1px solid var(--color-border-light);
		border-radius: 10px;
		background: var(--color-white);
		font: inherit;
		font-size: 0.95rem;
		color: var(--color-black);
	}
	.custom-text input:focus {
		outline: none;
		border-color: var(--color-red);
		box-shadow: 0 0 0 3px rgba(var(--rgb-red), 0.15);
	}
	.counter {
		position: absolute;
		right: 12px;
		top: 50%;
		transform: translateY(-50%);
		font-size: 0.75rem;
		font-variant-numeric: tabular-nums;
		color: var(--color-text-subtle);
	}

	.stepper {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.stepper.dim {
		opacity: 0.45;
	}
	.stepper button {
		width: 32px;
		height: 32px;
		display: grid;
		place-items: center;
		border: 1px solid var(--color-border-light);
		border-radius: 8px;
		background: var(--color-white);
		color: var(--color-text-muted);
		cursor: pointer;
	}
	.stepper button:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
	.stepper button :global(svg) {
		width: 16px;
		height: 16px;
	}
	.value {
		min-width: 40px;
		text-align: center;
		font-size: 0.9rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: var(--color-text-secondary);
	}
	.value.wide {
		min-width: 64px;
	}
</style>
