<script lang="ts">
  import Search from '@lucide/svelte/icons/search';
  import Sun from '@lucide/svelte/icons/sun';
  import Moon from '@lucide/svelte/icons/moon';
  import Monitor from '@lucide/svelte/icons/monitor';
  import Bot from '@lucide/svelte/icons/bot';
  import Rewind from '@lucide/svelte/icons/rewind';
  import PanelRight from '@lucide/svelte/icons/panel-right';
  import PanelBottom from '@lucide/svelte/icons/panel-bottom';
  import Info from '@lucide/svelte/icons/info';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import Activity from '@lucide/svelte/icons/activity';
  import Wallet from '@lucide/svelte/icons/wallet';
  import { acc, selected } from '../lib/accounts.svelte.ts';
  import { money } from '../lib/format.ts';
  import { app, type Range } from '../lib/state.svelte.ts';
  import { price, pct } from '../lib/format.ts';
  import { UI_TIMEFRAMES, tfLabel, parseTf, tfKey } from '../../../shared/timeframes.ts';
  import Logo from './Logo.svelte';
  import CoinIcon from './CoinIcon.svelte';
  import Segmented from './Segmented.svelte';

  let { onTf, onRange, onTheme, onReplay }: { onTf: (tf: string) => void; onRange: (r: Range) => void; onTheme: () => void; onReplay: () => void } = $props();

  const tfOptions = $derived.by(() => {
    const list = UI_TIMEFRAMES.map((v) => ({ value: v, label: tfLabel(v) }));
    const cur = tfKey(app.tf);
    if (!list.some((o) => o.value === cur)) list.push({ value: cur, label: tfLabel(cur) });
    return list;
  });
  const ranges: Range[] = ['1M', '3M', '6M', '1Y', '5Y', 'MAX'];
  let rangeOpen = $state(false);
  let customOpen = $state(false);
  let custom = $state('');
  const EX: Record<string, string> = { BINANCE: 'Binance', BINANCE_FUTURES: 'Binance Perp', BITSTAMP: 'Bitstamp', COINBASE: 'Coinbase' };

  function applyCustom() {
    try { const k = tfKey(parseTf(custom)); onTf(k); customOpen = false; custom = ''; } catch { custom = ''; }
  }
</script>

<header class="top glass">
  <div class="brand">
    <Logo size={26} />
    <span class="word">Hindsight</span>
  </div>

  <button class="symbol" onclick={() => (app.searchOpen = true)} title="Search markets (⌘K)">
    <CoinIcon src={app.symbol.logo} label={app.symbol.base} size={22} />
    <span class="sym">
      <span class="tk">{app.symbol.ticker.replace(/\.P$/, '')}</span>
      <span class="ex">{EX[app.symbol.exchange] ?? app.symbol.exchange}</span>
      {#if app.price != null}
        <span class="pxm num">{price(app.price, app.symbol.mintick)}{#if app.change != null}<span class={app.change >= 0 ? 'up' : 'down'}>{pct(app.change, 2, true)}</span>{/if}</span>
      {/if}
    </span>
    {#if app.price != null}
      <span class="px num">
        <span>{price(app.price, app.symbol.mintick)}</span>
        {#if app.change != null}<span class={app.change >= 0 ? 'up' : 'down'}>{pct(app.change, 2, true)}</span>{/if}
      </span>
    {/if}
    <Search size={15} class="sicon" />
  </button>

  <select class="field tfsel" value={tfKey(app.tf)} onchange={(e) => onTf(e.currentTarget.value)} aria-label="Timeframe">
    {#each tfOptions as o}<option value={o.value}>{o.label}</option>{/each}
  </select>

  <div class="tf">
    <Segmented options={tfOptions} value={tfKey(app.tf)} onchange={onTf} />
    <div class="custom">
      <button class="btn icon ghost" title="Custom timeframe" aria-label="Custom timeframe" onclick={() => (customOpen = !customOpen)}><ChevronDown size={15} /></button>
      {#if customOpen}
        <div class="pop glass glass-pop">
          <span class="label">Custom timeframe</span>
          <input class="field" bind:value={custom} placeholder="45, 2h, 3D, 2W" onkeydown={(e) => e.key === 'Enter' && applyCustom()} />
          <button class="btn primary" onclick={applyCustom}>Apply</button>
        </div>
      {/if}
    </div>
  </div>

  <div class="range">
    <button class="btn ghost" onclick={() => (rangeOpen = !rangeOpen)} title="History loaded on the chart">
      {app.range === 'MAX' ? 'All history' : app.range}<ChevronDown size={14} />
    </button>
    {#if rangeOpen}
      <div class="pop glass glass-pop menu" role="menu">
        {#each ranges as r}
          <button class:on={app.range === r} onclick={() => { onRange(r); rangeOpen = false; }}>{r === 'MAX' ? 'All history' : r}</button>
        {/each}
      </div>
    {/if}
  </div>

  <button class="btn ghost ind" onclick={() => (app.indicatorsOpen = true)} title="Indicators and drawing tools"><Activity size={16} /><span>Indicators</span></button>

  <div class="spacer"></div>

  <button class="acct" class:sel={!!selected()} onclick={() => (acc.open = true)} title="Demo accounts">
    <Wallet size={15} />
    {#if selected()}
      <span class="an">{selected()!.name}</span>
      <span class="num ae {selected()!.returnPct >= 0 ? 'up' : 'down'}">{money(selected()!.equity, 0)}</span>
    {:else}
      <span class="an">Demo</span>
    {/if}
  </button>

  <div class="actions">
    <button class="btn icon ghost" class:on={app.replay.active || app.replay.picking} title="Bar replay" aria-label="Bar replay" aria-pressed={app.replay.active || app.replay.picking} onclick={onReplay}><Rewind size={17} /><span class="lbl">Replay</span></button>
    <button class="btn icon ghost" class:on={app.testerOpen} title="Strategy tester" aria-label="Strategy tester" aria-pressed={app.testerOpen} onclick={() => (app.testerOpen = !app.testerOpen)}><PanelBottom size={17} /><span class="lbl">Tester</span></button>
    <button class="btn icon ghost" class:on={app.panelOpen} title="Pine editor" aria-label="Pine editor" aria-pressed={app.panelOpen} onclick={() => (app.panelOpen = !app.panelOpen)}><PanelRight size={17} /><span class="lbl">Editor</span></button>
    <span class="sep"></span>
    <button class="btn ghost agents" onclick={() => (app.agentsOpen = true)} title="Connect AI agents"><Bot size={16} /><span>Agents</span></button>
    <button class="btn icon ghost" title="Theme: {app.theme}" aria-label="Theme: {app.theme}" onclick={onTheme}>
      {#if app.theme === 'dark'}<Moon size={16} />{:else if app.theme === 'light'}<Sun size={16} />{:else}<Monitor size={16} />{/if}
    </button>
    <button class="btn icon ghost" title="About" aria-label="About Hindsight" onclick={() => (app.aboutOpen = true)}><Info size={16} /></button>
  </div>
</header>

<svelte:window onclick={(e) => { const t = e.target as HTMLElement; if (!t.closest('.range')) rangeOpen = false; if (!t.closest('.custom')) customOpen = false; }} />

<style>
  .top { position: relative; z-index: 20; height: 52px; display: flex; align-items: center; gap: 12px; padding: 0 12px 0 14px; border-bottom: 1px solid var(--hairline); }
  .brand { display: flex; align-items: center; gap: 9px; padding-right: 4px; }
  .word { font-weight: 680; font-size: 15px; letter-spacing: -0.03em; }
  .symbol { flex: none; display: flex; align-items: center; gap: 9px; height: 36px; padding: 0 10px 0 7px; border-radius: 11px; background: var(--surface-2); transition: background .2s, transform .25s var(--spring); min-width: 0; }
  .symbol:hover { background: var(--surface-3); }
  .symbol:active { transform: scale(0.98); }
  .sym { display: flex; flex-direction: column; align-items: flex-start; line-height: 1.1; }
  .tk { font-weight: 680; font-size: 13.5px; letter-spacing: -0.01em; }
  .ex { font-size: 10.5px; color: var(--text-3); font-weight: 550; }
  .px { display: flex; flex-direction: column; align-items: flex-end; line-height: 1.15; font-size: 12.5px; font-weight: 600; padding-left: 6px; }
  .px span:last-child { font-size: 10.5px; }
  .symbol :global(.sicon) { color: var(--text-3); margin-left: 2px; }
  .tf { display: flex; align-items: center; gap: 2px; }
  .pxm { display: none; }
  .tfsel { display: none; width: 64px; height: 32px; }
  .custom, .range { position: relative; }
  .pop { position: absolute; top: 40px; left: 0; z-index: 40; border-radius: 14px; box-shadow: var(--shadow-pop); padding: 12px; display: flex; flex-direction: column; gap: 8px; width: 200px; }
  .menu { width: 150px; padding: 6px; gap: 2px; }
  .menu button { text-align: left; padding: 7px 10px; border-radius: 8px; font-weight: 520; }
  .menu button:hover { background: var(--surface-2); }
  .menu button.on { color: var(--accent); font-weight: 650; }
  .spacer { flex: 1; }
  .actions { display: flex; align-items: center; gap: 2px; }
  .actions .on { color: var(--accent); background: var(--accent-soft); }
  .sep { width: 1px; height: 18px; background: var(--hairline-strong); margin: 0 6px; }
  .agents span { font-weight: 600; }
  .ind span { font-weight: 600; }
  .acct { display: flex; align-items: center; gap: 7px; height: 32px; padding: 0 11px; border-radius: 10px; background: var(--surface-2); color: var(--text-2); max-width: 210px; min-width: 0; flex-shrink: 1; transition: background .2s; }
  .acct:hover { background: var(--surface-3); }
  .acct :global(svg), .acct .ae { flex: none; }
  .acct .an { min-width: 0; }
  .an { font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ae { font-weight: 650; font-size: 12px; }
  .actions .lbl { margin-left: 2px; }
  .actions .btn:has(.lbl) { width: auto; padding: 0 10px; }
  @media (max-width: 1440px) { .ind span, .agents span { display: none; } }
  @media (max-width: 1640px) { .actions .lbl { display: none; } .actions .btn:has(.lbl) { width: 30px; padding: 0; } }
  @media (max-width: 1240px) { .range, .ae { display: none; } }
  @media (max-width: 860px) { .word, .tf, .sep { display: none; } .px { display: none; } .tfsel { display: block; } .top { gap: 8px; } }
  @media (max-width: 640px) { .acct .an { display: none; } }
  @media (max-width: 760px) {
    .top { height: calc(54px + env(safe-area-inset-top)); padding: env(safe-area-inset-top) 10px 0 12px; gap: 8px; }
    .actions, .range, .spacer { display: none; }
    .symbol { flex: 1; height: 40px; padding: 0 10px 0 8px; border-radius: 12px; }
    .sym { min-width: 0; flex: 1; }
    .tk { max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .px, .ex { display: none; }
    .pxm { display: flex; gap: 6px; font-size: 11.5px; font-weight: 600; color: var(--text-2); white-space: nowrap; }
    .pxm span { font-weight: 650; }
    .symbol :global(.sicon) { display: none; }
    .tfsel { width: 62px; height: 36px; border-radius: 11px; font-weight: 600; flex: none; }
    .ind { width: 36px; height: 36px; padding: 0; flex: none; }
    .acct { flex: none; width: 36px; height: 36px; padding: 0; justify-content: center; border-radius: 11px; }
    .acct.sel { color: var(--accent); background: var(--accent-soft); }
  }
  @media (max-width: 360px) { .brand { display: none; } }
</style>
