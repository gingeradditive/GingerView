<script lang="ts">
	/**
	 * Anteprima della matrice LED: 64×8 punti, accesi come sul pannello vero.
	 * Disegnata in SVG, così è nitida a ogni larghezza senza calcoli di DPR.
	 */
	let {
		rows,
		width = 64,
		height = 8,
		brightness = 15,
		glow = true,
		label
	}: {
		rows: string[];
		width?: number;
		height?: number;
		/** 0–15: il livello basso del MAX7219 è fioco ma acceso. */
		brightness?: number;
		/** Alone attorno ai punti accesi: superfluo negli esempi piccoli. */
		glow?: boolean;
		/** Testo per gli screen reader: cosa mostra la matrice, a parole. */
		label: string;
	} = $props();

	let dots = $derived(
		Array.from({ length: height }, (_, y) =>
			Array.from({ length: width }, (_, x) => rows[y]?.[x] === '1')
		)
	);
	let litOpacity = $derived(0.45 + 0.55 * (Math.min(Math.max(brightness, 0), 15) / 15));
</script>

<svg
	class="matrix"
	class:glow
	viewBox="0 0 {width} {height}"
	role="img"
	aria-label={label}
	preserveAspectRatio="xMidYMid meet"
>
	{#each dots as row, y (y)}
		{#each row as on, x (x)}
			<circle
				cx={x + 0.5}
				cy={y + 0.5}
				r="0.36"
				class:on
				style:opacity={on ? litOpacity : undefined}
			/>
		{/each}
	{/each}
</svg>

<style>
	.matrix {
		display: block;
		width: 100%;
		height: auto;
	}
	circle {
		fill: #3a0f0c;
	}
	circle.on {
		fill: #ff3b2f;
	}
	.glow circle.on {
		filter: drop-shadow(0 0 0.25px #ff3b2f);
	}
</style>
