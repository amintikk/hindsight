<script lang="ts">
  import { slide } from 'svelte/transition';
  import { untrack } from 'svelte';
  import Rocket from '@lucide/svelte/icons/rocket';
  import { app, toast, showTester } from '../lib/state.svelte.ts';
  import { acc, createAccount, createWorkspace, FEE_PRESETS, type Fees } from '../lib/accounts.svelte.ts';
  import { tfLabel } from '../../../shared/timeframes.ts';
  import Modal from './Modal.svelte';

  const scriptName = $derived(/(?:strategy|indicator)\(\s*(?:title\s*=\s*)?["']([^"']+)/.exec(app.source)?.[1] ?? 'Strategy');
  let name = $state('');
  let capital = $state(10000);
  let preset = $state(app.symbol.type === 'perpetual' ? 'binance-futures' : 'binance-spot');
  let fees = $state<Fees>({ ...(FEE_PRESETS[0].fees as Fees) });
  let warmup = $state(1000);
  let busy = $state(false);
  let error = $state<string | null>(null);

  $effect(() => { if (acc.deployOpen) untrack(() => { name = `${scriptName} · ${app.symbol.ticker.replace(/\.P$/, '')} ${tfLabel(app.tf)}`; error = null; }); });
  $effect(() => { const id = preset; const p = FEE_PRESETS.find((x) => x.id === id); if (p) untrack(() => (fees = { ...fees, ...p.fees } as Fees)); });

  async function deploy() {
    busy = true; error = null;
    try {
      if (!acc.key) await createWorkspace();
      const inputs: Record<string, unknown> = {};
      for (const i of app.inputs) inputs[i.title ?? i.key] = app.inputValues[i.key];
      const properties: Record<string, unknown> = {};
      for (const p of app.props) if (!['initial_capital', 'commission_type', 'commission_value', 'slippage'].includes(p.key) && app.propValues[p.key] !== p.defval) properties[p.key] = app.propValues[p.key];
      await createAccount({ name, kind: 'strategy', initialCapital: capital, fees, strategy: { source: app.source, symbol: app.symbol.id, timeframe: app.tf, inputs, properties, warmupBars: warmup } });
      acc.deployOpen = false;
      showTester('account');
      toast('Strategy deployed: it now runs on every new closed bar');
    } catch (e: any) { error = e.message; }
    busy = false;
  }
</script>

<Modal bind:open={acc.deployOpen} title="Deploy to a demo account" width={520}>
  <p class="lead">Forward-test <b>{scriptName}</b> on <b>{app.symbol.ticker.replace(/\.P$/, '')}</b> · {tfLabel(app.tf)} from now on. The server runs it on every newly closed bar, 24/7, with these costs, and keeps a detailed record you can compare with the backtest.</p>
  <div class="grid">
    <label class="wide"><span class="label">Account name</span><input class="field" bind:value={name} /></label>
    <label><span class="label">Initial capital (USD)</span><input class="field num" type="number" min="10" bind:value={capital} /></label>
    <label><span class="label">Warm-up bars</span><input class="field num" type="number" min="50" max="20000" bind:value={warmup} title="History the script sees before trading starts (indicator warm-up)" /></label>
    <label class="wide"><span class="label">Cost model</span>
      <select class="field" bind:value={preset}>{#each FEE_PRESETS as p}<option value={p.id}>{p.label}</option>{/each}<option value="custom">Custom</option></select></label>
    <label><span class="label">Commission % per side</span><input class="field num" type="number" step="0.01" bind:value={fees.takerPct} oninput={() => (preset = 'custom')} /></label>
    <label><span class="label">Slippage (bps)</span><input class="field num" type="number" step="0.5" bind:value={fees.slippageBps} oninput={() => (preset = 'custom')} /></label>
  </div>
  <p class="faint note">Current inputs and strategy properties are kept. Initial capital, commission and slippage come from this account and override the script.</p>
  {#if error}<div class="err" transition:slide>{error}</div>{/if}
  <div class="row"><button class="btn ghost" onclick={() => (acc.deployOpen = false)}>Cancel</button><button class="btn primary" onclick={deploy} disabled={busy}><Rocket size={15} />Deploy</button></div>
</Modal>

<style>
  .lead { margin: 0 0 14px; color: var(--text-2); line-height: 1.55; }
  .lead b { color: var(--text); }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .grid label { display: flex; flex-direction: column; gap: 4px; }
  .wide { grid-column: span 2; }
  .note { font-size: 11.5px; margin: 10px 0 0; }
  .row { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
  .err { margin-top: 10px; padding: 10px 12px; border-radius: 10px; background: var(--down-soft); color: var(--down); font-size: 12.5px; }
</style>
