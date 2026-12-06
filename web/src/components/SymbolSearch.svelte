<script lang="ts">
  import { fade } from 'svelte/transition';
  import { glass } from '../lib/glass.ts';
  import Search from '@lucide/svelte/icons/search';
  import CornerDownLeft from '@lucide/svelte/icons/corner-down-left';
  import type { SymbolInfo } from '../../../shared/types.ts';
  import { api } from '../lib/api.ts';
  import { app } from '../lib/state.svelte.ts';
  import CoinIcon from './CoinIcon.svelte';

  let { onpick }: { onpick: (s: SymbolInfo) => void } = $props();
  let q = $state('');
  let results = $state<SymbolInfo[]>([]);
  let active = $state(0);
  let filter = $state<'all' | 'spot' | 'perpetual'>('all');
  let input: HTMLInputElement | undefined = $state();
  let ctrl: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout>;

  const EX_LABEL: Record<string, string> = { BINANCE: 'Binance', BINANCE_FUTURES: 'Binance Perp', BITSTAMP: 'Bitstamp', COINBASE: 'Coinbase' };

  async function search() {
    ctrl?.abort();
    ctrl = new AbortController();
    try {
      let r = await api.symbols(q, 60, ctrl.signal);
      if (filter !== 'all') r = r.filter((s) => s.type === filter);
      results = r.slice(0, 40);
      active = 0;
    } catch {}
  }

  $effect(() => {
    if (!app.searchOpen) return;
    q; filter;
    clearTimeout(timer);
    timer = setTimeout(search, q ? 90 : 0);
  });
  $effect(() => { if (app.searchOpen) queueMicrotask(() => input?.focus()); else q = ''; });

  function pick(s: SymbolInfo) { app.searchOpen = false; onpick(s); }

  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') { active = Math.min(results.length - 1, active + 1); e.preventDefault(); scroll(); }
    else if (e.key === 'ArrowUp') { active = Math.max(0, active - 1); e.preventDefault(); scroll(); }
    else if (e.key === 'Enter' && results[active]) pick(results[active]);
    else if (e.key === 'Escape') app.searchOpen = false;
  }
  function scroll() { queueMicrotask(() => document.querySelector('.res .row.active')?.scrollIntoView({ block: 'nearest' })); }
</script>

{#if app.searchOpen}
  <div class="scrim" transition:fade={{ duration: 200 }} onclick={() => (app.searchOpen = false)} role="presentation"></div>
  <div class="spot glass" transition:glass={{ y: -14, duration: 340 }} role="dialog" aria-label="Search symbols">
    <div class="bar">
      <Search size={18} strokeWidth={2.2} />
      <input bind:this={input} bind:value={q} onkeydown={key} placeholder="Search Bitcoin, SOL, COINBASE:ETH-USD…" spellcheck="false" autocomplete="off" />
      {#if app.mobile}<button class="cancel" onclick={() => (app.searchOpen = false)}>Cancel</button>{:else}<kbd>esc</kbd>{/if}
    </div>
    <div class="filters">
      {#each [['all', 'All'], ['spot', 'Spot'], ['perpetual', 'Perpetuals']] as [v, l]}
        <button class:on={filter === v} onclick={() => { filter = v as any; input?.focus(); }}>{l}</button>
      {/each}
    </div>
    <div class="res">
      {#each results as s, i (s.id)}
        <button class="row" class:active={i === active} onmouseenter={() => (active = i)} onclick={() => pick(s)}>
          <CoinIcon src={s.logo} label={s.base} size={28} />
          <span class="main">
            <span class="tk">{s.ticker.replace(/\.P$/, '')}{#if s.type === 'perpetual'}<span class="tag">PERP</span>{/if}</span>
            <span class="nm">{s.name ?? s.base} <span class="faint">· {s.base}/{s.quote}</span></span>
          </span>
          <span class="ex">{EX_LABEL[s.exchange] ?? s.exchange}</span>
          {#if i === active}<CornerDownLeft size={14} class="enter" />{/if}
        </button>
      {:else}
        <div class="empty">{q ? 'No markets found' : 'Loading markets'}</div>
      {/each}
    </div>
  </div>
{/if}

<style>
  .scrim { position: fixed; inset: 0; z-index: 90; background: rgba(0,0,0,.3); backdrop-filter: blur(14px); }
  .spot { position: fixed; z-index: 91; top: 12vh; left: 50%; transform: translateX(-50%); width: min(640px, calc(100vw - 32px)); border-radius: 20px; box-shadow: var(--shadow-pop); overflow: hidden; }
  .bar { display: flex; align-items: center; gap: 12px; padding: 16px 18px; color: var(--text-2); border-bottom: 1px solid var(--hairline); }
  input { flex: 1; border: 0; outline: none; background: none; font-size: 18px; font-weight: 450; letter-spacing: -0.015em; color: var(--text); }
  input::placeholder { color: var(--text-3); }
  kbd { font: 600 10.5px var(--font); color: var(--text-3); border: 1px solid var(--hairline-strong); border-radius: 6px; padding: 2px 6px; }
  .filters { display: flex; gap: 6px; padding: 10px 14px 4px; }
  .filters button { height: 26px; padding: 0 11px; border-radius: 13px; font-size: 12px; font-weight: 560; color: var(--text-2); background: var(--surface-2); transition: all .2s var(--ease); }
  .filters button.on { background: var(--accent); color: var(--accent-ink); }
  .res { max-height: min(56vh, 520px); overflow: auto; padding: 6px; }
  .row { display: flex; align-items: center; gap: 12px; width: 100%; padding: 9px 12px; border-radius: 12px; text-align: left; transition: background .12s; }
  .row.active { background: var(--accent-soft); }
  .main { display: flex; flex-direction: column; flex: 1; min-width: 0; }
  .tk { font-weight: 650; font-size: 14px; letter-spacing: -0.01em; display: flex; align-items: center; gap: 6px; }
  .tag { font-size: 9.5px; font-weight: 700; padding: 1px 5px; border-radius: 5px; background: var(--surface-3); color: var(--text-2); letter-spacing: .04em; }
  .nm { font-size: 12px; color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ex { font-size: 11.5px; color: var(--text-3); font-weight: 550; }
  .row :global(.enter) { color: var(--text-3); }
  .empty { padding: 30px; text-align: center; color: var(--text-3); }
  .cancel { color: var(--accent); font-weight: 600; font-size: 14px; padding: 4px 2px; }
  @media (max-width: 760px) {
    .spot { top: 0; left: 0; transform: none; width: 100%; height: 100dvh; border-radius: 0; display: flex; flex-direction: column; background: var(--surface-solid); }
    .bar { padding: calc(12px + env(safe-area-inset-top)) 16px 12px; }
    input { font-size: 17px; }
    .res { max-height: none; flex: 1; padding-bottom: env(safe-area-inset-bottom); }
    .row { padding: 11px 10px; }
  }
</style>
