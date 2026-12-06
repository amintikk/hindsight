<script lang="ts">
  import { fade } from 'svelte/transition';
  import { glass } from '../lib/glass.ts';
  import ChartCandlestick from '@lucide/svelte/icons/chart-candlestick';
  import CodeXml from '@lucide/svelte/icons/code-xml';
  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
  import FlaskConical from '@lucide/svelte/icons/flask-conical';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import Activity from '@lucide/svelte/icons/activity';
  import Rewind from '@lucide/svelte/icons/rewind';
  import Library from '@lucide/svelte/icons/library';
  import Settings2 from '@lucide/svelte/icons/settings-2';
  import Wallet from '@lucide/svelte/icons/wallet';
  import Bot from '@lucide/svelte/icons/bot';
  import Info from '@lucide/svelte/icons/info';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import { app, go, type Range } from '../lib/state.svelte.ts';
  import { acc } from '../lib/accounts.svelte.ts';
  import Segmented from './Segmented.svelte';

  let { onTheme, onReplay, onRange }: { onTheme: (t: 'system' | 'light' | 'dark') => void; onReplay: () => void; onRange: (r: Range) => void } = $props();

  const active = $derived(app.moreOpen ? 'more' : app.mview === 'results' ? 'results' : app.mview === 'panel' ? (app.panel === 'trade' ? 'trade' : 'code') : 'chart');
  const tabs = [
    { id: 'chart', label: 'Chart', icon: ChartCandlestick, act: () => go('chart') },
    { id: 'code', label: 'Strategy', icon: CodeXml, act: () => go('panel', app.panel === 'trade' ? 'editor' : app.panel) },
    { id: 'trade', label: 'Trade', icon: ArrowLeftRight, act: () => go('panel', 'trade') },
    { id: 'results', label: 'Results', icon: FlaskConical, act: () => go('results') },
    { id: 'more', label: 'More', icon: Ellipsis, act: () => (app.moreOpen = !app.moreOpen) },
  ];
  const idx = $derived(tabs.findIndex((t) => t.id === active));

  function item(fn: () => void) { app.moreOpen = false; fn(); }
  const ranges: Range[] = ['1M', '3M', '6M', '1Y', '5Y', 'MAX'];
</script>

{#if app.moreOpen}
  <div class="scrim" transition:fade={{ duration: 200 }} onclick={() => (app.moreOpen = false)} role="presentation"></div>
  <div class="more glass" transition:glass={{ y: 40, duration: 340 }} role="dialog" aria-label="More">
    <div class="handle"></div>
    <div class="group">
      <button class="row" onclick={() => item(() => (app.indicatorsOpen = true))}><span class="ic"><Activity size={17} /></span>Indicators and drawings<ChevronRight size={16} class="chev" /></button>
      <button class="row" onclick={() => item(() => go('panel', 'library'))}><span class="ic"><Library size={17} /></span>Script library<ChevronRight size={16} class="chev" /></button>
      <button class="row" onclick={() => item(() => go('panel', 'settings'))}><span class="ic"><Settings2 size={17} /></span>Strategy settings<ChevronRight size={16} class="chev" /></button>
      <button class="row" onclick={() => item(() => { go('chart'); onReplay(); })}><span class="ic"><Rewind size={17} /></span>{app.replay.active ? 'Exit bar replay' : app.replay.picking ? 'Cancel bar replay' : 'Bar replay'}<ChevronRight size={16} class="chev" /></button>
    </div>
    <div class="group">
      <button class="row" onclick={() => item(() => (acc.open = true))}><span class="ic"><Wallet size={17} /></span>Demo accounts<ChevronRight size={16} class="chev" /></button>
      <button class="row" onclick={() => item(() => (app.agentsOpen = true))}><span class="ic"><Bot size={17} /></span>Connect AI agents<ChevronRight size={16} class="chev" /></button>
      <button class="row" onclick={() => item(() => (app.aboutOpen = true))}><span class="ic"><Info size={17} /></span>About Hindsight<ChevronRight size={16} class="chev" /></button>
    </div>
    <div class="opts">
      <div class="opt"><span class="label">History</span><Segmented size="sm" options={ranges.map((r) => ({ value: r, label: r === 'MAX' ? 'All' : r }))} value={app.range} onchange={(v) => onRange(v as Range)} /></div>
      <div class="opt"><span class="label">Theme</span><Segmented size="sm" options={[{ value: 'system', label: 'Auto' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} value={app.theme} onchange={(v) => onTheme(v as any)} /></div>
    </div>
  </div>
{/if}

<nav class="nav glass" style="--i:{idx}">
  <span class="glow"></span>
  {#each tabs as t (t.id)}
    <button class:on={active === t.id} onclick={t.act} aria-current={active === t.id ? 'page' : undefined}>
      <t.icon size={21} strokeWidth={active === t.id ? 2.2 : 1.8} />
      <span>{t.label}</span>
      {#if t.id === 'results' && app.running}<i class="dot"></i>{/if}
    </button>
  {/each}
</nav>

<style>
  .nav { position: relative; z-index: 60; flex: none; display: grid; grid-template-columns: repeat(5, 1fr); padding: 6px 6px calc(6px + env(safe-area-inset-bottom)); border-top: 1px solid var(--hairline); }
  .glow { position: absolute; top: 6px; left: 6px; width: calc((100% - 12px) / 5); height: 50px; transform: translateX(calc(var(--i) * 100%)); transition: transform .42s var(--ease); pointer-events: none; display: grid; place-items: center; }
  .glow::before { content: ''; width: 58px; height: 100%; border-radius: 14px; background: var(--accent-soft); }
  button { position: relative; height: 50px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; color: var(--text-3); font-size: 10.5px; font-weight: 600; letter-spacing: -0.005em; transition: color .25s, transform .3s var(--spring); -webkit-tap-highlight-color: transparent; }
  button:active { transform: scale(0.92); }
  button.on { color: var(--accent); }
  .dot { position: absolute; top: 7px; right: calc(50% - 16px); width: 7px; height: 7px; border-radius: 50%; background: var(--accent); animation: pulse 1.2s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: .35; transform: scale(.8); } }

  .scrim { position: fixed; inset: 0; z-index: 55; background: rgba(0, 0, 0, .38); backdrop-filter: blur(14px); }
  .more { position: fixed; left: 8px; right: 8px; bottom: calc(70px + env(safe-area-inset-bottom)); z-index: 58; border-radius: 22px; box-shadow: var(--shadow-pop); padding: 6px 10px 12px; display: flex; flex-direction: column; gap: 10px; max-height: calc(100% - 140px); overflow: auto; background: var(--surface-solid); }
  .handle { width: 36px; height: 4px; border-radius: 2px; background: var(--hairline-strong); margin: 4px auto 0; }
  .group { display: flex; flex-direction: column; border-radius: 16px; background: var(--surface-2); overflow: hidden; }
  .row { flex-direction: row; justify-content: flex-start; gap: 12px; height: 48px; padding: 0 12px; font-size: 14.5px; font-weight: 520; color: var(--text); text-align: left; border-radius: 0; }
  .row + .row { border-top: 1px solid var(--hairline); }
  .row:active { transform: none; background: var(--surface-3); }
  .ic { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent); flex: none; }
  .row :global(.chev) { margin-left: auto; color: var(--text-3); }
  .opts { display: flex; flex-direction: column; gap: 10px; padding: 4px 4px 0; }
  .opt { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .opt :global(.seg button) { height: 30px; padding: 0 10px; font-size: 12.5px; }
</style>
