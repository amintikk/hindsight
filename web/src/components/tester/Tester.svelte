<script lang="ts">
  import { slide } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import FlaskConical from '@lucide/svelte/icons/flask-conical';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import { app, save } from '../../lib/state.svelte.ts';
  import Segmented from '../Segmented.svelte';
  import Views from './Views.svelte';
  import Optimizer from './Optimizer.svelte';
  import Robustness from './Robustness.svelte';
  import AccountView from './AccountView.svelte';

  let { onresize }: { onresize: () => void } = $props();
  let height = $state(Number(localStorage.getItem('hs.testerH')) || 340);
  let dragging = $state(false);
  let tabsEl = $state<HTMLDivElement>();
  // phones: the tab strip scrolls sideways, keep the active tab in view
  $effect(() => {
    app.testerTab;
    if (!app.mobile || !tabsEl) return;
    requestAnimationFrame(() => tabsEl?.querySelector('button.active')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }));
  });

  function startDrag(e: PointerEvent) {
    dragging = true;
    const y0 = e.clientY, h0 = height;
    const move = (ev: PointerEvent) => { height = Math.max(180, Math.min(window.innerHeight - 200, h0 + (y0 - ev.clientY))); onresize(); };
    const up = () => { dragging = false; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); save('hs.testerH', height); onresize(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  const tabs = [
    { value: 'overview', label: 'Overview' }, { value: 'performance', label: 'Performance' }, { value: 'trades', label: 'Trades' },
    { value: 'returns', label: 'Returns' }, { value: 'robustness', label: 'Robustness' }, { value: 'optimizer', label: 'Optimizer' }, { value: 'account', label: 'Account' },
  ];
</script>

<section class="tester glass" class:mobile={app.mobile} style={app.mobile ? '' : `height:${height}px`} class:dragging transition:slide={{ duration: app.mobile ? 0 : 380, easing: cubicOut }} onintroend={onresize} onoutroend={onresize}>
  {#if !app.mobile}<div class="grip" onpointerdown={startDrag} role="separator" aria-orientation="horizontal" aria-label="Resize tester"><span></span></div>{/if}
  <div class="head">
    <div class="ttl">
      <FlaskConical size={16} />
      <span class="name">{app.run?.title ?? 'Strategy Tester'}</span>
      {#if app.running}
        <span class="status"><LoaderCircle size={13} class="spin" />Running</span>
      {:else if app.run}
        <span class="status faint num">{app.run.bars.toLocaleString()} bars · {app.run.ms ? (app.run.ms / 1000).toFixed(2) + ' s' : ''}</span>
      {/if}
    </div>
    <div class="tabs" bind:this={tabsEl}><Segmented size="sm" options={tabs} value={app.testerTab} onchange={(v) => (app.testerTab = v as any)} /></div>
    {#if !app.mobile}<button class="btn icon ghost" onclick={() => (app.testerOpen = false)} title="Hide"><ChevronDown size={16} /></button>{/if}
  </div>
  <div class="content">
    {#if app.testerTab === 'optimizer'}
      <Optimizer />
    {:else if app.testerTab === 'robustness'}
      <Robustness />
    {:else if app.testerTab === 'account'}
      <AccountView />
    {:else if app.run?.report}
      <Views view={app.testerTab} report={app.run.report} trades={app.run.trades} />
    {:else if app.run?.kind === 'indicator'}
      <div class="placeholder"><p>This script is an <b>indicator</b>. Declare <code>strategy()</code> to get a backtest report.</p></div>
    {:else}
      <div class="placeholder">
        {#if app.running}<LoaderCircle size={22} class="spin" /><p>Running your strategy on {app.barsLoaded ? app.barsLoaded.toLocaleString() + ' bars' : 'full history'}</p>
        {:else}<p>Write or pick a strategy and press <b>Run</b>. Reports cover every bar loaded on the chart.</p>{/if}
      </div>
    {/if}
  </div>
</section>

<style>
  .tester { position: relative; flex: none; display: flex; flex-direction: column; border-top: 1px solid var(--hairline); min-height: 0; }
  .grip { position: absolute; top: -5px; left: 0; right: 0; height: 12px; cursor: ns-resize; display: grid; place-items: center; z-index: 2; }
  .grip span { width: 38px; height: 4px; border-radius: 2px; background: var(--hairline-strong); transition: background .2s, width .3s var(--spring); }
  .grip:hover span, .dragging .grip span { background: var(--accent); width: 56px; }
  .head { display: flex; align-items: center; gap: 12px; padding: 10px 12px 8px 16px; }
  .ttl { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; color: var(--text-2); }
  .name { color: var(--text); font-weight: 650; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .status { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; color: var(--accent); }
  .status.faint { color: var(--text-3); }
  .content { flex: 1; min-height: 0; padding: 4px 16px 14px; overflow: hidden; }
  .placeholder { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: var(--text-2); text-align: center; }
  code { font-family: var(--mono); background: var(--surface-3); padding: 1px 5px; border-radius: 5px; }
  .tester :global(.spin) { animation: spin .9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .tester.mobile { position: absolute; inset: 0; z-index: 25; border-top: 0; background: var(--bg); backdrop-filter: none; animation: rise .32s var(--ease-out); }
  @keyframes rise { from { opacity: 0; transform: translateY(14px); } }
  .mobile .head { flex-direction: column; align-items: stretch; gap: 10px; padding: 12px 12px 8px; }
  .mobile .tabs { overflow-x: auto; scrollbar-width: none; margin: 0 -12px; padding: 0 12px; }
  .mobile .tabs::-webkit-scrollbar { display: none; }
  .mobile .tabs :global(.seg) { min-width: 100%; }
  .mobile .tabs :global(.seg button) { flex: 1; height: 30px; padding: 0 11px; font-size: 12.5px; }
  .mobile .content { padding: 4px 12px 12px; overflow: auto; }
</style>
