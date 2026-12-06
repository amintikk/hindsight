<script lang="ts">
  let { options, value, onchange, size = 'md' }: { options: { value: string; label: string; title?: string }[]; value: string; onchange: (v: string) => void; size?: 'sm' | 'md' } = $props();
  let root: HTMLDivElement;
  let pill = $state({ x: 0, w: 0, ready: false });

  function place() {
    if (!root) return;
    const el = root.querySelector<HTMLButtonElement>(`button[data-v="${CSS.escape(value)}"]`);
    if (!el) { pill = { ...pill, w: 0 }; return; }
    pill = { x: el.offsetLeft, w: el.offsetWidth, ready: true };
  }
  $effect(() => { value; options; queueMicrotask(place); });
  $effect(() => {
    const ro = new ResizeObserver(place);
    ro.observe(root);
    document.fonts?.ready.then(place);
    return () => ro.disconnect();
  });
</script>

<div class="seg {size}" bind:this={root} role="radiogroup">
  <span class="pill" class:ready={pill.ready} style="transform:translateX({pill.x}px);width:{pill.w}px;opacity:{pill.w ? 1 : 0}"></span>
  {#each options as o (o.value)}
    <button data-v={o.value} class:active={o.value === value} role="radio" aria-checked={o.value === value} title={o.title ?? o.label} onclick={() => onchange(o.value)}>{o.label}</button>
  {/each}
</div>

<style>
  .seg { position: relative; display: inline-flex; padding: 2px; border-radius: 10px; background: var(--surface-2); gap: 0; }
  .pill { position: absolute; top: 2px; bottom: 2px; left: 0; border-radius: 8px; background: var(--surface-solid); box-shadow: 0 1px 2px rgba(0,0,0,.18), 0 0 0 0.5px var(--hairline-strong); }
  .pill.ready { transition: transform 0.38s var(--ease), width 0.38s var(--ease), opacity .2s; }
  button { position: relative; z-index: 1; height: 26px; padding: 0 9px; font-size: 12px; font-weight: 560; color: var(--text-2); border-radius: 8px; transition: color 0.2s; }
  .sm button { height: 24px; padding: 0 8px; font-size: 11.5px; }
  button:hover { color: var(--text); }
  button.active { color: var(--text); }
</style>
