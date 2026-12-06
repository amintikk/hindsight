<script lang="ts">
  import { slide, fade } from 'svelte/transition';
  import { untrack } from 'svelte';
  import Copy from '@lucide/svelte/icons/copy';
  import Check from '@lucide/svelte/icons/check';
  import Plus from '@lucide/svelte/icons/plus';
  import KeyRound from '@lucide/svelte/icons/key-round';
  import Wallet from '@lucide/svelte/icons/wallet';
  import Bot from '@lucide/svelte/icons/bot';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';
  import Archive from '@lucide/svelte/icons/archive';
  import CircleX from '@lucide/svelte/icons/circle-x';
  import { acc, createWorkspace, importKey, forgetKey, refreshList, select, createAccount, resetAccount, archiveAccount, updateAccount, FEE_PRESETS, type Fees } from '../lib/accounts.svelte.ts';
  import { toast } from '../lib/state.svelte.ts';
  import { money, pct, tone } from '../lib/format.ts';
  import { tfLabel } from '../../../shared/timeframes.ts';
  import Modal from './Modal.svelte';
  import Sparkline from './Sparkline.svelte';

  let importing = $state(false);
  let keyInput = $state('');
  let copied = $state(false);
  let showKey = $state(false);
  let creating = $state(false);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let form = $state({ name: 'Demo account', capital: 10000, preset: 'binance-spot', fees: { ...FEE_PRESETS[0].fees } as Fees });

  $effect(() => { if (acc.open && acc.key) refreshList().catch((e) => (error = e.message)); });
  $effect(() => { const id = form.preset; const p = FEE_PRESETS.find((x) => x.id === id); if (p) untrack(() => (form.fees = { ...form.fees, ...p.fees } as Fees)); });

  async function start() {
    busy = true; error = null;
    try { await createWorkspace(); showKey = true; } catch (e: any) { error = e.message; }
    busy = false;
  }
  async function doImport() {
    busy = true; error = null;
    try { await importKey(keyInput); importing = false; keyInput = ''; } catch (e: any) { error = e.message; }
    busy = false;
  }
  async function create() {
    busy = true; error = null;
    try {
      await createAccount({ name: form.name, kind: 'manual', initialCapital: form.capital, fees: form.fees });
      creating = false; acc.open = false; toast(`Created “${form.name}”`);
    } catch (e: any) { error = e.message; }
    busy = false;
  }
  async function act(fn: () => Promise<unknown>, msg: string) {
    try { await fn(); await refreshList(); toast(msg); } catch (e: any) { error = e.message; }
  }
  async function copyKey() { await navigator.clipboard.writeText(acc.key!); copied = true; setTimeout(() => (copied = false), 1500); }
</script>

<Modal bind:open={acc.open} title="Demo accounts" width={720}>
  {#if !acc.key}
    <div class="empty-ws">
      <div class="ico"><Wallet size={26} /></div>
      <h3>Paper trading with real prices</h3>
      <p>Separate accounts to trade by hand or to forward-test a strategy live, with exchange fees, slippage, leverage and real funding on perpetuals. No sign-up: you get a private key that also works from AI agents.</p>
      <div class="row">
        <button class="btn primary" onclick={start} disabled={busy}><Plus size={15} />Create workspace</button>
        <button class="btn" onclick={() => (importing = !importing)}><KeyRound size={15} />I have a key</button>
      </div>
      {#if importing}
        <div class="imp" transition:slide={{ duration: 220 }}>
          <input class="field" placeholder="hsk_…" bind:value={keyInput} onkeydown={(e) => e.key === 'Enter' && doImport()} />
          <button class="btn primary" onclick={doImport} disabled={busy || !keyInput}>Connect</button>
        </div>
      {/if}
    </div>
  {:else}
    <div class="ws">
      <KeyRound size={15} />
      <span class="label">Workspace key</span>
      <code>{showKey ? acc.key : acc.key.slice(0, 8) + '••••••••••••••••'}</code>
      <button class="btn ghost sm" onclick={() => (showKey = !showKey)}>{showKey ? 'Hide' : 'Show'}</button>
      <button class="btn icon ghost" onclick={copyKey} title="Copy key">{#if copied}<Check size={14} />{:else}<Copy size={14} />{/if}</button>
      <button class="btn ghost sm" onclick={() => { if (confirm('Disconnect this browser from the workspace? Keep a copy of the key to reconnect.')) forgetKey(); }}>Disconnect</button>
    </div>
    {#if showKey}<p class="warn" transition:slide>Save this key somewhere safe. It is the only way to open these accounts on another device or from an agent (x-workspace-key header).</p>{/if}

    <div class="list">
      {#each acc.list as a (a.id)}
        <div class="card" class:sel={a.id === acc.selectedId} transition:fade={{ duration: 160 }}>
          <button class="main" onclick={() => { select(a.id); acc.open = false; }}>
            <span class="kind">{#if a.kind === 'strategy'}<Bot size={14} />{:else}<Wallet size={14} />{/if}</span>
            <span class="info">
              <span class="name">{a.name}{#if a.status === 'paused'}<span class="tag">Paused</span>{/if}</span>
              <span class="sub faint">
                {#if a.kind === 'strategy' && a.strategy}{a.strategy.symbol.replace(/^[A-Z_]+:/, '')} · {tfLabel(a.strategy.timeframe)} · since {new Date(a.strategy.startedAt).toLocaleDateString()}
                {:else}Manual · {a.fees.makerPct}/{a.fees.takerPct}% · {a.fees.leverage}x{/if}
              </span>
              {#if a.error}<span class="err-line"><CircleX size={12} />{a.error}</span>{/if}
            </span>
            <span class="spark"><Sparkline data={a.spark ?? []} /></span>
            <span class="eq num">
              <span>{money(a.equity)}</span>
              <span class={tone(a.returnPct)}>{pct(a.returnPct, 2, true)}</span>
            </span>
          </button>
          <div class="acts">
            {#if a.status === 'paused'}
              <button class="btn icon ghost" title="Resume" onclick={() => act(() => updateAccount(a.id, { status: 'active' }), 'Resumed')}><Play size={14} /></button>
            {:else}
              <button class="btn icon ghost" title="Pause" onclick={() => act(() => updateAccount(a.id, { status: 'paused' }), 'Paused')}><Pause size={14} /></button>
            {/if}
            <button class="btn icon ghost" title="Reset to initial capital" onclick={() => confirm(`Reset “${a.name}”? Its history is wiped.`) && act(() => resetAccount(a.id), 'Account reset')}><RotateCcw size={14} /></button>
            <button class="btn icon ghost" title="Archive" onclick={() => confirm(`Archive “${a.name}”?`) && act(() => archiveAccount(a.id), 'Archived')}><Archive size={14} /></button>
          </div>
        </div>
      {:else}
        <p class="faint none">No accounts yet. Create a manual one here, or deploy a strategy from the editor.</p>
      {/each}
    </div>

    {#if creating}
      <div class="create" transition:slide={{ duration: 260 }}>
        <div class="grid">
          <label><span class="label">Name</span><input class="field" bind:value={form.name} /></label>
          <label><span class="label">Initial capital (USD)</span><input class="field num" type="number" min="10" bind:value={form.capital} /></label>
          <label class="wide"><span class="label">Cost model</span>
            <select class="field" bind:value={form.preset}>{#each FEE_PRESETS as p}<option value={p.id}>{p.label}</option>{/each}<option value="custom">Custom</option></select></label>
          <label><span class="label">Maker fee %</span><input class="field num" type="number" step="0.01" bind:value={form.fees.makerPct} oninput={() => (form.preset = 'custom')} /></label>
          <label><span class="label">Taker fee %</span><input class="field num" type="number" step="0.01" bind:value={form.fees.takerPct} oninput={() => (form.preset = 'custom')} /></label>
          <label><span class="label">Slippage (bps)</span><input class="field num" type="number" step="0.5" bind:value={form.fees.slippageBps} oninput={() => (form.preset = 'custom')} /></label>
          <label><span class="label">Max leverage</span><input class="field num" type="number" min="1" max="125" bind:value={form.fees.leverage} oninput={() => (form.preset = 'custom')} /></label>
          <label class="chk"><input type="checkbox" bind:checked={form.fees.allowShort} onchange={() => (form.preset = 'custom')} />Allow short selling</label>
          <label class="chk"><input type="checkbox" bind:checked={form.fees.funding} onchange={() => (form.preset = 'custom')} />Real funding on perpetuals</label>
        </div>
        <div class="row end">
          <button class="btn ghost" onclick={() => (creating = false)}>Cancel</button>
          <button class="btn primary" onclick={create} disabled={busy}>Create account</button>
        </div>
      </div>
    {:else}
      <button class="btn new" onclick={() => (creating = true)}><Plus size={15} />New manual account</button>
    {/if}
  {/if}
  {#if error}<div class="err" transition:slide>{error}</div>{/if}
</Modal>

<style>
  .empty-ws { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px; padding: 10px 10px 4px; }
  .ico { width: 56px; height: 56px; border-radius: 16px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent); }
  h3 { margin: 6px 0 0; font-size: 18px; letter-spacing: -0.02em; }
  .empty-ws p { margin: 0; color: var(--text-2); max-width: 470px; font-size: 13.5px; }
  .row { display: flex; gap: 8px; margin-top: 8px; }
  .row.end { justify-content: flex-end; margin-top: 14px; }
  .imp { display: flex; gap: 8px; width: 100%; max-width: 420px; margin-top: 6px; }
  .ws { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 12px; border-radius: 12px; background: var(--surface-2); color: var(--text-2); }
  .ws code { flex: 1; font-family: var(--mono); font-size: 12px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sm { height: 26px; font-size: 12px; }
  .warn { font-size: 12px; color: var(--warn); margin: 8px 2px 0; }
  .list { display: flex; flex-direction: column; gap: 6px; margin-top: 14px; }
  .card { display: flex; align-items: center; border-radius: 14px; background: var(--surface-2); transition: background .2s, box-shadow .2s; }
  .card.sel { box-shadow: 0 0 0 1.5px var(--accent) inset; background: var(--accent-soft); }
  .main { flex: 1; display: flex; align-items: center; gap: 12px; padding: 11px 12px; text-align: left; min-width: 0; }
  .kind { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; background: var(--surface-3); color: var(--text-2); flex: none; }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .name { font-weight: 640; display: flex; gap: 6px; align-items: center; }
  .tag { font-size: 10px; padding: 1px 6px; border-radius: 6px; background: var(--surface-3); color: var(--text-2); font-weight: 650; }
  .sub { font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .err-line { display: flex; align-items: center; gap: 4px; color: var(--down); font-size: 11px; }
  .spark { display: flex; flex: none; }
  .eq { display: flex; flex-direction: column; align-items: flex-end; font-weight: 640; min-width: 96px; }
  .eq span:last-child { font-size: 11.5px; }
  .acts { display: flex; padding-right: 6px; }
  .none { text-align: center; padding: 18px; }
  .new { margin-top: 12px; }
  .create { margin-top: 14px; padding: 14px; border-radius: 14px; background: var(--surface-2); }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
  .grid label { display: flex; flex-direction: column; gap: 4px; }
  .grid .wide { grid-column: span 2; }
  .grid .chk { flex-direction: row; align-items: center; gap: 8px; grid-column: span 2; font-weight: 520; }
  .chk input { accent-color: var(--accent); }
  .err { margin-top: 12px; padding: 10px 12px; border-radius: 10px; background: var(--down-soft); color: var(--down); font-size: 12.5px; }
  @media (max-width: 640px) {
    .ws { flex-wrap: wrap; row-gap: 2px; padding: 10px 6px 6px 12px; }
    .ws code { flex: 1 0 100%; order: 3; padding: 2px 0 4px; white-space: normal; word-break: break-all; }
    .ws .label { flex: 1; }
  }
  @media (max-width: 640px) { .grid { grid-template-columns: 1fr 1fr; } .spark { display: none; } .card { flex-wrap: wrap; } .main { flex: 1 0 100%; padding-bottom: 4px; } .acts { flex: 1 0 100%; justify-content: flex-end; padding: 0 6px 6px; } .eq { min-width: 0; } }
</style>
