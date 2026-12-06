<script lang="ts">
  import { fade } from 'svelte/transition';
  import { glass } from './lib/glass.ts';
  import { untrack } from 'svelte';
  import Play from '@lucide/svelte/icons/play';
  import Pause from '@lucide/svelte/icons/pause';
  import StepForward from '@lucide/svelte/icons/step-forward';
  import X from '@lucide/svelte/icons/x';
  import MousePointerClick from '@lucide/svelte/icons/mouse-pointer-click';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import { app, persist, applyTheme, toast, go, type Range } from './lib/state.svelte.ts';
  import { controller } from './lib/chart/controller.ts';
  import { date } from './lib/format.ts';
  import type { SymbolInfo } from '../../shared/types.ts';
  import TopBar from './components/TopBar.svelte';
  import SymbolSearch from './components/SymbolSearch.svelte';
  import SidePanel from './components/SidePanel.svelte';
  import Tester from './components/tester/Tester.svelte';
  import AgentsDialog from './components/AgentsDialog.svelte';
  import AboutDialog from './components/AboutDialog.svelte';
  import AccountsDialog from './components/AccountsDialog.svelte';
  import DeployDialog from './components/DeployDialog.svelte';
  import IndicatorsDialog from './components/IndicatorsDialog.svelte';
  import MobileNav from './components/MobileNav.svelte';
  import { acc, selected, refreshList } from './lib/accounts.svelte.ts';

  let chartEl: HTMLDivElement;
  let ready = $state(false);
  let speed = $state(400);

  applyTheme();

  // The chart is created once. init() reads app.symbol/tf/range synchronously: without
  // untrack() this effect would depend on them, and every timeframe or symbol switch would
  // destroy the chart (losing the user's indicators) and build a new one from scratch.
  $effect(() => {
    let disposed = false;
    untrack(() => controller.init(chartEl)).then(() => {
      if (disposed) return;
      ready = true;
      controller.run(app.source);
    }).catch((e) => { app.error = String(e?.message ?? e); app.loading = false; });
    const ro = new ResizeObserver(() => controller.resize());
    ro.observe(chartEl);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onScheme = () => { if (app.theme === 'system') controller.setTheme(); };
    mq.addEventListener('change', onScheme);
    return () => { disposed = true; ro.disconnect(); mq.removeEventListener('change', onScheme); controller.destroy(); };
  });

  function pickSymbol(s: SymbolInfo) {
    app.symbol = s;
    app.price = null;
    app.change = null;
    persist();
    controller.setMarket({ symbol: s.id });
  }
  function setTf(tf: string) { app.tf = tf; persist(); controller.setMarket({ tf }); }
  function setRange(r: Range) { app.range = r; persist(); controller.setMarket({ range: r }); }
  function cycleTheme() { setTheme(app.theme === 'system' ? 'dark' : app.theme === 'dark' ? 'light' : 'system'); }
  function setTheme(t: 'system' | 'dark' | 'light') {
    app.theme = t;
    persist();
    applyTheme();
    requestAnimationFrame(() => controller.setTheme());
    toast(app.theme === 'system' ? 'Theme follows your system' : app.theme === 'dark' ? 'Dark theme' : 'Light theme');
  }
  async function runScript() {
    persist();
    await controller.run(app.source);
    // on phones the editor covers the chart: show the result unless the script failed
    if (app.mobile && app.mview === 'panel' && app.panel === 'editor' && !app.error) {
      go('chart');
    }
  }
  // a runtime error surfaces in the editor; on phones the editor may be hidden
  $effect(() => { if (app.mobile && app.error && app.mview !== 'panel') toast(app.error, 'down'); });
  const showTester = $derived(app.mobile ? app.mview === 'results' : app.testerOpen);
  const showPanel = $derived(app.mobile ? app.mview === 'panel' : app.panelOpen);
  // the chart keeps its size under the full-screen views; resize it when it shows again
  $effect(() => { if (app.mobile && app.mview === 'chart') requestAnimationFrame(() => controller.resize()); });
  // Replay: the button arms start picking (click a bar, or choose a date); pressing it again
  // cancels the picking or leaves the replay.
  function toggleReplay() {
    if (app.replay.active) controller.replayStop();
    else controller.replayPick(!app.replay.picking);
  }
  /** Pointer x over the chart while picking, for the "future" shading; null off the chart / on touch. */
  let pickX = $state<number | null>(null);
  function pickMove(e: PointerEvent) {
    if (!app.replay.picking || e.pointerType === 'touch') { pickX = null; return; }
    pickX = e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left;
  }
  async function pickDate(e: Event) {
    const v = (e.currentTarget as HTMLInputElement).valueAsNumber; // UTC midnight of the chosen day
    if (!Number.isFinite(v)) return;
    if (!(await controller.replayStart(v))) toast('Pick an earlier date: there are no bars after it to replay');
  }

  // capture phase: the chart handles Escape itself (drawing deselect) and stops it reaching the window
  function pickKeys(e: KeyboardEvent) {
    if (app.replay.picking && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); controller.replayPick(false); }
  }

  function keys(e: KeyboardEvent) {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); app.searchOpen = !app.searchOpen; }
    else if (mod && e.key === 'Enter') { e.preventDefault(); runScript(); }
    else if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); app.panelOpen = !app.panelOpen; }
    else if (mod && e.key.toLowerCase() === 'j') { e.preventDefault(); app.testerOpen = !app.testerOpen; }
    else if (app.replay.active && !(e.target as HTMLElement).closest('.cm-editor, input, textarea')) {
      if (e.key === 'ArrowRight' && e.shiftKey) { e.preventDefault(); controller.replayStep(); }
      if (e.key === ' ') { e.preventDefault(); controller.replayToggle(speed); }
    }
  }
  $effect(() => { app.panelOpen; app.testerOpen; persist(); });

  // demo accounts: load the list, then draw the selected account's levels on the chart
  $effect(() => { if (acc.key) refreshList().catch(() => {}); });
  $effect(() => {
    const a = selected();
    const st = acc.manual;
    if (!ready) return;
    if (!a || a.kind !== 'manual' || !st) { controller.syncOverlays([]); return; }
    const sym = app.symbol.id;
    const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    const lines: { price: number; color: string; text: string; dashed?: boolean }[] = [];
    for (const p of st.positions.filter((x) => x.symbol === sym)) lines.push({ price: p.avg, color: p.side === 'long' ? css('--up') : css('--down'), text: `${p.side === 'long' ? 'Long' : 'Short'} ${Math.abs(p.qty).toPrecision(4)} · ${p.upnl >= 0 ? '+' : ''}${p.upnl.toFixed(2)}` });
    for (const o of st.orders.filter((x) => x.symbol === sym)) {
      const px = o.price ?? o.stop;
      if (px == null) continue;
      const label = o.parent_id ? (o.type === 'limit' ? 'TP' : 'SL') : `${o.side} ${o.type}`;
      lines.push({ price: px, color: o.parent_id ? (o.type === 'limit' ? css('--up') : css('--down')) : css('--accent'), text: `${label} ${o.qty.toPrecision(4)}`, dashed: true });
    }
    controller.syncOverlays(lines);
  });
</script>

<svelte:window onkeydown={keys} onkeydowncapture={pickKeys} />

<div class="app">
  <TopBar onTf={setTf} onRange={setRange} onTheme={cycleTheme} onReplay={toggleReplay} />
  <div class="main">
    <div class="work">
      <div class="chart-wrap" class:picking={app.replay.picking} onpointermove={pickMove} onpointerleave={() => (pickX = null)}>
        <div class="chart" bind:this={chartEl}></div>
        {#if app.replay.picking}
          {#if pickX != null}<div class="future" style="left:{pickX}px"></div>{/if}
          <div class="pick glass" transition:glass={{ y: 20, duration: 300 }}>
            <MousePointerClick size={16} class="accent" />
            <span>{app.mobile ? 'Tap' : 'Click'} the bar to start from</span>
            <span class="faint or">or</span>
            <input class="field date" type="date" aria-label="Start date" onchange={pickDate} />
            <button class="btn icon ghost" onclick={() => controller.replayPick(false)} title="Cancel (Esc)"><X size={15} /></button>
          </div>
        {/if}
        {#if !ready || app.loading}
          <div class="loading" transition:fade={{ duration: 300 }}>
            <LoaderCircle size={16} class="spin" />
            <span>{app.loadProgress || 'Loading market'}</span>
          </div>
        {/if}
        {#if app.replay.active && !app.replay.picking}
          <div class="replay glass" transition:glass={{ y: 20, duration: 360 }}>
            <span class="label">Replay</span>
            <span class="num cursor">{date(app.replay.cursor, true)}</span>
            <button class="btn icon" onclick={() => controller.replayToggle(speed)} title="Play / pause (space)">{#if app.replay.playing}<Pause size={15} fill="currentColor" />{:else}<Play size={15} fill="currentColor" />{/if}</button>
            <button class="btn icon" onclick={() => controller.replayStep()} title="Next bar (shift →)"><StepForward size={15} /></button>
            <select class="field speed" bind:value={speed} onchange={() => controller.replaySpeed(speed)}>
              <option value={1000}>1×</option><option value={400}>2.5×</option><option value={150}>7×</option><option value={40}>25×</option>
            </select>
            <span class="faint num">{app.replay.remaining.toLocaleString()} left</span>
            <button class="btn icon ghost" onclick={() => controller.replayPick(true)} title="Choose another start"><MousePointerClick size={15} /></button>
            <button class="btn icon ghost" onclick={() => controller.replayStop()} title="Exit replay"><X size={15} /></button>
          </div>
        {/if}
      </div>
      {#if showTester}<Tester onresize={() => controller.resize()} />{/if}
    </div>
    {#if showPanel}<SidePanel onrun={runScript} />{/if}
  </div>
  {#if app.mobile}<MobileNav onTheme={setTheme} onReplay={toggleReplay} onRange={setRange} />{/if}
</div>

<SymbolSearch onpick={pickSymbol} />
<AgentsDialog />
<AboutDialog />
<AccountsDialog />
<DeployDialog />
<IndicatorsDialog bind:open={app.indicatorsOpen} />

<div class="sr-only" role="status" aria-live="polite">{app.toast?.text ?? ''}</div>
{#if app.toast}
  <div class="toast glass {app.toast.tone ?? ''}" transition:glass={{ y: 16, duration: 320 }}>
    <span>{app.toast.text}</span>
    {#if app.toast.action}
      {@const act = app.toast.action}
      <button class="toast-act" onclick={() => { act.run(); app.toast = null; }}>{act.label}</button>
    {/if}
  </div>
{/if}

<style>
  .app { height: 100%; display: flex; flex-direction: column; }
  .main { flex: 1; min-height: 0; display: flex; position: relative; }
  .work { flex: 1; min-width: 0; display: flex; flex-direction: column; position: relative; }
  .chart-wrap { flex: 1; min-height: 120px; position: relative; }
  .chart { position: absolute; inset: 0; }
  .loading { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; padding: 7px 14px; border-radius: 20px; background: var(--surface); backdrop-filter: var(--blur); box-shadow: var(--shadow); font-size: 12px; font-weight: 550; color: var(--text-2); z-index: 5; }
  .loading :global(.spin), .app :global(.spin) { animation: spin .9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .replay { position: absolute; bottom: 18px; left: 50%; transform: translateX(-50%); white-space: nowrap; display: flex; align-items: center; gap: 8px; padding: 7px 8px 7px 16px; border-radius: 16px; box-shadow: var(--shadow-pop); z-index: 6; }
  .cursor { font-weight: 600; min-width: 130px; }
  .picking .chart { cursor: crosshair; }
  /* while picking, everything right of the pointer is the part the replay will hide */
  .future { position: absolute; top: 0; bottom: 0; right: 0; z-index: 4; pointer-events: none; border-left: 2px solid var(--accent); background: color-mix(in srgb, var(--accent) 9%, transparent); }
  .pick { position: absolute; bottom: 18px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 14px; border-radius: 16px; box-shadow: var(--shadow-pop); font-size: 13px; font-weight: 560; white-space: nowrap; z-index: 6; }
  .pick :global(.accent) { color: var(--accent); flex: none; }
  .date { width: 140px; height: 30px; }
  .speed { width: 72px; height: 30px; }
  .toast { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); padding: 10px 18px; border-radius: 14px; box-shadow: var(--shadow-pop); font-weight: 550; z-index: 100; }
  .toast.down { color: var(--down); }
  .toast { display: flex; align-items: center; gap: 14px; }
  .toast-act { font-weight: 650; color: var(--accent-2); text-decoration: underline; text-underline-offset: 3px; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  @media (max-width: 760px) {
    .app { height: 100dvh; }
    .replay { bottom: 12px; left: 8px; right: 8px; transform: none; gap: 4px; padding: 6px 6px 6px 12px; }
    .cursor { min-width: 0; flex: 1; font-size: 12px; }
    .replay .label, .replay .faint { display: none; }
    .pick { bottom: 12px; left: 8px; right: 8px; transform: none; gap: 6px; padding-left: 12px; font-size: 12px; }
    .pick .or { display: none; }
    .date { width: 128px; flex: none; margin-left: auto; }
    .toast { bottom: calc(84px + env(safe-area-inset-bottom)); max-width: calc(100vw - 32px); text-align: center; }
  }
</style>
