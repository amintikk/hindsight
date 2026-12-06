<script lang="ts">
  import type { Snippet } from 'svelte';
  import { fade } from 'svelte/transition';
  import { glass } from '../lib/glass.ts';
  import { app } from '../lib/state.svelte.ts';
  import X from '@lucide/svelte/icons/x';
  let { open = $bindable(false), title = '', width = 560, children }: { open: boolean; title?: string; width?: number; children: Snippet } = $props();
  function key(e: KeyboardEvent) { if (e.key === 'Escape') open = false; }
  // phones get a bottom sheet that slides up; desktop keeps the centred card
  function sheet(node: Element) {
    return app.mobile ? glass(node, { y: 80, duration: 380 }) : glass(node, { start: 0.94, duration: 320 });
  }
</script>

<svelte:window onkeydown={open ? key : undefined} />

{#if open}
  <div class="scrim" transition:fade={{ duration: 220 }} onclick={() => (open = false)} role="presentation"></div>
  <div class="wrap" role="dialog" aria-modal="true" aria-label={title}>
    <div class="sheet glass" style="max-width:{width}px" transition:sheet>
      {#if title}
        <header>
          <h2>{title}</h2>
          <button class="btn icon ghost" onclick={() => (open = false)} aria-label="Close"><X size={16} /></button>
        </header>
      {/if}
      <div class="body">{@render children()}</div>
    </div>
  </div>
{/if}

<style>
  .scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.42); backdrop-filter: blur(14px); z-index: 80; }
  .wrap { position: fixed; inset: 0; display: grid; place-items: center; z-index: 81; pointer-events: none; padding: 16px; }
  .sheet { pointer-events: auto; width: 100%; max-height: min(86vh, 900px); display: flex; flex-direction: column; border-radius: var(--r-xl); box-shadow: var(--shadow-pop); overflow: hidden; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 18px 18px 6px 22px; }
  h2 { margin: 0; font-size: 17px; font-weight: 650; letter-spacing: -0.02em; }
  .body { padding: 8px 22px 22px; overflow: auto; }
  @media (max-width: 760px) {
    .wrap { padding: 0; place-items: end stretch; }
    .sheet { max-width: none !important; max-height: 92dvh; border-radius: 22px 22px 0 0; background: var(--surface-solid); }
    .sheet::before { content: ''; display: block; width: 36px; height: 4px; border-radius: 2px; background: var(--hairline-strong); margin: 8px auto 0; flex: none; }
    header { padding: 10px 12px 4px 18px; }
    .body { padding: 6px 16px calc(18px + env(safe-area-inset-bottom)); overscroll-behavior: contain; }
  }
</style>
