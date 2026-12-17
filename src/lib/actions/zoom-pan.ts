import type { Action } from 'svelte/action';

const MIN_SCALE = 1;
const MAX_SCALE = 4;
/** Quanto ingrandisce un tocco sui pulsanti + e −. */
const BUTTON_STEP = 1.5;
/** Lo zoom a cui porta il doppio tocco partendo dall'immagine intera. */
const DOUBLE_TAP_SCALE = 2;
const DOUBLE_TAP_MS = 300;
/** Oltre questi pixel non è un tocco ma un trascinamento. */
const TAP_SLOP_PX = 12;

type Point = { x: number; y: number };

export type ZoomPan = {
	/** Da mettere sul riquadro: ingrandisce e sposta il suo primo figlio. */
	action: Action<HTMLElement>;
	zoomIn: () => void;
	zoomOut: () => void;
	reset: () => void;
};

/**
 * Zoom digitale e spostamento di un contenuto dentro il suo riquadro.
 *
 * Pizzico a due dita, rotella (o pizzico sul trackpad) e doppio tocco ingrandiscono
 * attorno al punto sotto le dita o il cursore; da ingrandito si trascina per spostarsi,
 * senza mai far uscire il contenuto dal riquadro. È solo una trasformazione CSS: il
 * contenuto non sa niente, e può avere le sue (rotazione, capovolgimento).
 *
 * Il riquadro deve avere `overflow: hidden` e `touch-action: none`, altrimenti il
 * browser userebbe gli stessi gesti per zoomare la pagina.
 *
 * `onScale` riceve lo zoom a ogni cambiamento, per i comandi a schermo.
 */
export function createZoomPan(onScale: (scale: number) => void): ZoomPan {
	let viewport: HTMLElement | null = null;
	let content: HTMLElement | null = null;
	let scale = 1;
	// Spostamento del contenuto in pixel, con l'origine della trasformazione al centro.
	let offset: Point = { x: 0, y: 0 };

	const clamp = (value: number, min: number, max: number): number =>
		Math.min(max, Math.max(min, value));

	const apply = (): void => {
		if (!viewport || !content) return;
		// Il contenuto ingrandito sporge di metà dell'eccedenza per lato: oltre si vedrebbe
		// il fondo del riquadro.
		const maxX = (viewport.clientWidth * (scale - 1)) / 2;
		const maxY = (viewport.clientHeight * (scale - 1)) / 2;
		offset = { x: clamp(offset.x, -maxX, maxX), y: clamp(offset.y, -maxY, maxY) };
		content.style.transform =
			scale === 1 ? '' : `translate(${offset.x}px, ${offset.y}px) scale(${scale})`;
		viewport.style.cursor = scale > 1 ? 'grab' : '';
		onScale(scale);
	};

	/** Un punto dello schermo, misurato dal centro del riquadro. */
	const fromCenter = (clientX: number, clientY: number): Point => {
		const rect = viewport!.getBoundingClientRect();
		return { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 };
	};

	/** Porta lo zoom a `next` tenendo fermo sotto le dita il punto `anchor`. */
	const zoomTo = (next: number, anchor: Point = { x: 0, y: 0 }): void => {
		const target = clamp(next, MIN_SCALE, MAX_SCALE);
		const ratio = target / scale;
		offset = {
			x: anchor.x - (anchor.x - offset.x) * ratio,
			y: anchor.y - (anchor.y - offset.y) * ratio
		};
		scale = target;
		apply();
	};

	const reset = (): void => {
		scale = 1;
		offset = { x: 0, y: 0 };
		apply();
	};

	const action: Action<HTMLElement> = (node) => {
		viewport = node;
		content = node.firstElementChild as HTMLElement | null;

		const pointers = new Map<number, Point>();
		let pinchDistance = 0;
		let pinchCenter: Point = { x: 0, y: 0 };
		let moved = 0;
		let lastTap: { time: number; point: Point } | null = null;

		const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
		const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

		const startPinch = (): void => {
			const [a, b] = [...pointers.values()];
			pinchDistance = distance(a, b);
			pinchCenter = middle(a, b);
		};

		const onPointerDown = (event: PointerEvent): void => {
			if (event.pointerType === 'mouse' && event.button !== 0) return;
			node.setPointerCapture(event.pointerId);
			pointers.set(event.pointerId, fromCenter(event.clientX, event.clientY));
			moved = 0;
			if (pointers.size === 2) startPinch();
			if (scale > 1) node.style.cursor = 'grabbing';
		};

		const onPointerMove = (event: PointerEvent): void => {
			const previous = pointers.get(event.pointerId);
			if (!previous) return;
			const point = fromCenter(event.clientX, event.clientY);
			pointers.set(event.pointerId, point);
			moved += distance(previous, point);

			if (pointers.size === 2) {
				const [a, b] = [...pointers.values()];
				const center = middle(a, b);
				// Le dita che si spostano insieme trascinano, quelle che si allargano ingrandiscono.
				offset = { x: offset.x + center.x - pinchCenter.x, y: offset.y + center.y - pinchCenter.y };
				const next = distance(a, b);
				if (pinchDistance > 0) zoomTo(scale * (next / pinchDistance), center);
				pinchDistance = next;
				pinchCenter = center;
			} else if (pointers.size === 1 && scale > 1) {
				offset = { x: offset.x + point.x - previous.x, y: offset.y + point.y - previous.y };
				apply();
			}
		};

		const onPointerUp = (event: PointerEvent): void => {
			const point = pointers.get(event.pointerId);
			if (!point) return;
			pointers.delete(event.pointerId);
			node.style.cursor = scale > 1 ? 'grab' : '';
			if (pointers.size > 0 || event.type === 'pointercancel') {
				lastTap = null;
				return;
			}
			if (moved > TAP_SLOP_PX) return;

			// Due tocchi vicini e ravvicinati: il doppio tocco, uguale per dito e mouse.
			const now = performance.now();
			if (
				lastTap &&
				now - lastTap.time < DOUBLE_TAP_MS &&
				distance(lastTap.point, point) < TAP_SLOP_PX * 2
			) {
				lastTap = null;
				if (scale > 1) reset();
				else zoomTo(DOUBLE_TAP_SCALE, point);
			} else {
				lastTap = { time: now, point };
			}
		};

		const onWheel = (event: WheelEvent): void => {
			event.preventDefault();
			// Il pizzico sul trackpad arriva come rotella con Ctrl e scatti molto più piccoli.
			const speed = event.ctrlKey ? 0.01 : 0.002;
			zoomTo(scale * Math.exp(-event.deltaY * speed), fromCenter(event.clientX, event.clientY));
		};

		node.addEventListener('pointerdown', onPointerDown);
		node.addEventListener('pointermove', onPointerMove);
		node.addEventListener('pointerup', onPointerUp);
		node.addEventListener('pointercancel', onPointerUp);
		node.addEventListener('wheel', onWheel, { passive: false });
		// Il riquadro cambia misura (rotazione dello schermo, schermo intero): i limiti anche.
		const observer = new ResizeObserver(apply);
		observer.observe(node);

		return {
			destroy: () => {
				node.removeEventListener('pointerdown', onPointerDown);
				node.removeEventListener('pointermove', onPointerMove);
				node.removeEventListener('pointerup', onPointerUp);
				node.removeEventListener('pointercancel', onPointerUp);
				node.removeEventListener('wheel', onWheel);
				observer.disconnect();
				viewport = null;
				content = null;
			}
		};
	};

	return {
		action,
		zoomIn: () => zoomTo(scale * BUTTON_STEP),
		zoomOut: () => zoomTo(scale / BUTTON_STEP),
		reset
	};
}
