import { cubicOut } from 'svelte/easing';
import type { TransitionConfig } from 'svelte/transition';

/**
 * Entrance/exit transition for `.glass` cards.
 *
 * Svelte's fly/scale/fade animate `opacity` on the node itself. Any element with opacity < 1 is a
 * "backdrop root", so the frosted layer inside it (`.glass::after`) cannot see the page behind and
 * the blur only snaps in once the animation ends. This moves the node with `transform` only and
 * fades through `--glass-in` (see app.css), which drives the opacity of the glass layer and of the
 * card's children — never of the card itself — so the blur is live from the first frame.
 */
export function glass(
  node: Element,
  { x = 0, y = 0, start = 1, duration = 320, delay = 0, easing = cubicOut }: {
    x?: number; y?: number; start?: number; duration?: number; delay?: number; easing?: (t: number) => number;
  } = {},
): TransitionConfig {
  // keep the card's own transform (e.g. translateX(-50%) centring), as svelte's fly does
  const base = getComputedStyle(node).transform;
  const own = base === 'none' ? '' : base;
  return {
    delay,
    duration,
    easing,
    css: (t, u) => `transform: ${own} translate(${u * x}px, ${u * y}px) scale(${start + (1 - start) * t}); --glass-in: ${t};`,
  };
}
