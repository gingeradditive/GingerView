<script lang="ts">
	import { tooltip } from '$lib/actions/tooltip';
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { resolve } from '$app/paths';
	import { configService } from '$lib/services/config';
	import { mdiTabletDashboard, mdiFileMultiple, mdiCog, mdiCursorMove, mdiVideo } from '@mdi/js';
	import { cameraSettings, ensureCameraSettings } from '$lib/stores/cameraStore';
	import ToastContainer from '$lib/components/ToastContainer.svelte';
	import MoonrakerNotifier from '$lib/components/MoonrakerNotifier.svelte';
	import EmergencyStopButton from '$lib/components/EmergencyStopButton.svelte';
	import KlipperDownOverlay from '$lib/components/KlipperDownOverlay.svelte';
	import StaleDataBanner from '$lib/components/StaleDataBanner.svelte';
	import PrinterOfflineOverlay from '$lib/components/PrinterOfflineOverlay.svelte';
	import RotatePhoneOverlay from '$lib/components/RotatePhoneOverlay.svelte';
	import '@fontsource-variable/montserrat';
	import '../app.css';

	const logoImage = '/Printers/G2/Logo.svg';

	let { children } = $props();

	// The only way to misconfigure the endpoints is a wrong `.env`, and `VITE_*` values
	// exist only during development: a production build is same-origin and carries no
	// addresses at all. So the check runs in dev only, and on mount rather than at module
	// scope, because the WebSocket URL is resolved from `window.location`.
	// La telecamera è un accessorio: la sua voce nel dock c'è solo se è accesa in
	// Settings → Camera. Finché non si sa (`null`) non c'è, così non compare per poi sparire.
	const hasCamera = $derived($cameraSettings?.enabled === true);

	onMount(() => {
		ensureCameraSettings();
		if (!import.meta.env.DEV) return;
		const { isValid, errors } = configService.validateConfig();
		if (!isValid) {
			console.error(
				`GingerView: invalid configuration, check your .env\n${errors.map((error) => `  - ${error}`).join('\n')}`
			);
		}
	});
</script>

<ToastContainer />
<MoonrakerNotifier />
<main class="page-content">{@render children()}</main>
<StaleDataBanner />
<KlipperDownOverlay />
<PrinterOfflineOverlay />
<RotatePhoneOverlay />
{#if import.meta.env.VITE_DEMO === '1'}
	<!-- Demo per fiera (DEMO.md): senza VITE_DEMO il ramo sparisce dalla build. -->
	{#await import('$lib/demo/DemoLayer.svelte') then { default: DemoLayer }}
		<DemoLayer />
	{/await}
{/if}

<nav class="dock" aria-label="Main navigation">
	<!-- Il logo porta alla home, senza enfasi: niente bordo attivo, hover o lampo al tocco. -->
	<a href={resolve('/')} class="logo-container" aria-label="Home">
		<img src={logoImage} alt="" class="logo-image" />
	</a>
	<a
		href={resolve('/')}
		class:active={$page.url.pathname === '/'}
		aria-label="Dashboard"
		use:tooltip
		title="Dashboard"
	>
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path d={mdiTabletDashboard} />
		</svg>
	</a>

	<a
		href={resolve('/movement')}
		class:active={$page.url.pathname.startsWith('/movement')}
		aria-label="Movement"
		use:tooltip
		title="Movement"
	>
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path d={mdiCursorMove} />
		</svg>
	</a>

	<a
		href={resolve('/filelist')}
		class:active={$page.url.pathname.startsWith('/filelist')}
		aria-label="Files"
		use:tooltip
		title="Files"
	>
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path d={mdiFileMultiple} />
		</svg>
	</a>

	{#if hasCamera}
		<a
			href={resolve('/camera')}
			class:active={$page.url.pathname.startsWith('/camera')}
			aria-label="Camera"
			use:tooltip
			title="Camera"
		>
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<path d={mdiVideo} />
			</svg>
		</a>
	{/if}

	<a
		href={resolve('/settings')}
		class:active={$page.url.pathname.startsWith('/settings')}
		aria-label="Settings"
		use:tooltip
		title="Settings"
		class="settings-icon"
	>
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path d={mdiCog} />
		</svg>
	</a>

	<EmergencyStopButton />
</nav>

<style>
	.page-content {
		height: 100%;
	}

	.dock {
		/* Misure condivise con EmergencyStopButton, che sta nel dock. */
		--dock-btn: 52.8px;
		--dock-sep: 19.2px;
		position: fixed;
		left: 50%;
		bottom: calc(16px + var(--safe-bottom));
		transform: translateX(-50%);
		display: flex;
		gap: 0.64rem;
		padding: 9.6px;
		background: rgba(var(--rgb-white), 0.85);
		border-radius: 19.2px;
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
		box-shadow: 0 4px 20px rgba(var(--rgb-black), 0.15);
		z-index: 1000;
	}

	.dock a {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--dock-btn);
		height: var(--dock-btn);
		color: var(--color-text-subtle);
		border-radius: 14.4px;
		text-decoration: none;
		background: var(--color-white);
		border: 3px solid transparent;
		cursor: pointer;
		padding: 0;
	}

	.dock a:hover {
		background: var(--color-white);
	}

	.dock a.active {
		background: var(--color-white);
		border: 3px solid var(--color-red);
	}

	.dock a:focus-visible {
		outline: 2px solid var(--color-red);
		outline-offset: 2px;
	}

	.dock svg {
		width: calc(var(--dock-btn) * 0.6);
		height: calc(var(--dock-btn) * 0.6);
		fill: currentColor;
	}

	.settings-icon {
		background: var(--color-white) !important;
		margin-left: var(--dock-sep);
		color: var(--color-text-subtle) !important;
		border: 3px solid transparent !important;
	}

	.settings-icon svg {
		fill: currentColor;
	}

	.settings-icon:hover {
		background: var(--color-white) !important;
	}

	.settings-icon.active svg {
		fill: var(--color-red);
	}

	.settings-icon.active {
		background: var(--color-white) !important;
		border: 3px solid var(--color-red) !important;
	}

	.dock a.logo-container {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 68px;
		height: var(--dock-btn);
		margin-right: 16px;
		border-radius: 0;
		-webkit-tap-highlight-color: transparent;
	}

	/* Hover e tocco cambiano solo l'aspetto, mai la misura (sul telefono la larghezza
	   la decide la regola sotto). */
	.dock a.logo-container,
	.dock a.logo-container:hover,
	.dock a.logo-container:active {
		background: transparent;
		border: none;
	}

	.logo-image {
		width: 48px;
		height: 48px;
		object-fit: contain;
	}

	/* Telefono: a misura piena il dock è largo ~440px e su uno schermo da 360-414 usciva dai
	   bordi (logo ed emergenza tagliati). Pulsanti in proporzione alla larghezza, mai sotto i
	   40px; sui telefoni più larghi torna alle misure piene. */
	@media (max-width: 767.98px) {
		.dock {
			--dock-btn: clamp(40px, 11.5vw, 52.8px);
			--dock-sep: 8px;
			bottom: calc(12px + var(--safe-bottom));
			gap: 4px;
			padding: 8px;
			border-radius: 16px;
		}

		.dock a.logo-container {
			width: calc(var(--dock-btn) * 0.9);
			margin-right: 4px;
		}

		.logo-image {
			width: 100%;
			height: auto;
		}
	}
</style>
