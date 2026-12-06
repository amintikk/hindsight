<script lang="ts">
  import { slide, fade } from 'svelte/transition';
  import { untrack } from 'svelte';
  import Wallet from '@lucide/svelte/icons/wallet';
  import X from '@lucide/svelte/icons/x';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import Bot from '@lucide/svelte/icons/bot';
  import { app, toast, showTester } from '../lib/state.svelte.ts';
  import { acc, selected, placeOrder, cancelOrder, closePosition, refreshSelected } from '../lib/accounts.svelte.ts';
  import { money, signedMoney, pct, price, qty as fmtQty, tone } from '../lib/format.ts';
  import { tfLabel } from '../../../shared/timeframes.ts';
  import Segmented from './Segmented.svelte';

  const USD = new Set(['USDT', 'USDC', 'USD', 'FDUSD', 'BUSD', 'TUSD', 'DAI']);
  let side = $state<'buy' | 'sell'>('buy');
  let type = $state<'market' | 'limit' | 'stop'>('market');
  let unit = $state<'usd' | 'qty' | 'pct'>('usd');
  let amount = $state(1000);
  let px = $state<number | null>(null);
  let useTp = $state(false), useSl = $state(false);
  let tp = $state<number | null>(null), sl = $state<number | null>(null);
  let busy = $state(false);
  let error = $state<string | null>(null);

  const a = $derived(selected());
  const st = $derived(acc.manual);
  const last = $derived(app.price);
  const tradable = $derived(USD.has(app.symbol.quote));
  const ref = $derived(type === 'market' ? last : px);
  const est = $derived.by(() => {
    if (!a || !ref) return null;
    const lev = a.fees.leverage;
    const q = unit === 'qty' ? amount : unit === 'usd' ? amount / ref : ((st?.equity ?? a.equity) * amount / 100 * lev) / ref;
    const notional = q * ref;
    const feePct = type === 'limit' ? a.fees.makerPct : a.fees.takerPct;
    return { q, notional, fee: notional * feePct / 100, margin: notional / lev, slip: type === 'limit' ? 0 : notional * a.fees.slippageBps / 10000 };
  });

  // keep the price fields sensible when switching symbol / type
  $effect(() => {
    void app.symbol.id; void type; void side;
    const l = untrack(() => last);
    if (l) { px = round(l); tp = round(l * (side === 'buy' ? 1.05 : 0.95)); sl = round(l * (side === 'buy' ? 0.97 : 1.03)); }
  });

  function round(v: number) {
    const t = app.symbol.mintick || 0.01;
    const d = Math.min(10, Math.max(0, Math.round(-Math.log10(t))));
    return Number((Math.round(v / t) * t).toFixed(d));
  }

  // poll while visible
  $effect(() => {
    if (!a) return;
    refreshSelected();
    const id = setInterval(() => refreshSelected(), 3000);
    return () => clearInterval(id);
  });

  async function submit() {
    if (!a || !est) return;
    busy = true; error = null;
    try {
      const body: any = { symbol: app.symbol.id, side, type };
      if (unit === 'qty') body.qty = amount; else if (unit === 'usd') body.notional = amount; else body.equityPct = amount;
      if (type === 'limit') body.price = px;
      if (type === 'stop') body.stop = px;
      if (useTp) body.tp = tp;
      if (useSl) body.sl = sl;
      const o: any = await placeOrder(body);
      toast(o.status === 'filled' ? `${side === 'buy' ? 'Bought' : 'Sold'} ${fmtQty(o.qty)} ${app.symbol.base} at ${price(o.fill_price, app.symbol.mintick)}` : `${type === 'limit' ? 'Limit' : 'Stop'} order placed`, side === 'buy' ? 'up' : 'down');
      await refreshSelected();
    } catch (e: any) { error = e.message; }
    busy = false;
  }
  async function close(symbol: string) {
    try { await closePosition(symbol); toast('Position closed'); await refreshSelected(); } catch (e: any) { error = e.message; }
  }
  async function cancel(id: string) {
    try { await cancelOrder(id); await refreshSelected(); } catch (e: any) { error = e.message; }
  }
  const short = (s: string) => s.replace(/^[A-Z_]+:/, '');
</script>

<div class="trade">
  {#if !a}
    <div class="empty">
      <Wallet size={26} />
      <p>Open a demo account to trade {app.symbol.ticker.replace(/\.P$/, '')} with live prices, fees and slippage.</p>
      <button class="btn primary" onclick={() => (acc.open = true)}>Demo accounts</button>
    </div>
  {:else if a.kind === 'strategy'}
    <div class="empty">
      <Bot size={26} />
      <p><b>{a.name}</b> is driven by its Pine strategy on {a.strategy ? short(a.strategy.symbol) + ' · ' + tfLabel(a.strategy.timeframe) : ''}. Its report is in the tester, tab Account.</p>
      <div class="row"><button class="btn" onclick={() => showTester('account')}>Open report</button><button class="btn" onclick={() => (acc.open = true)}>Switch account</button></div>
    </div>
  {:else}
    <div class="summary">
      <div><span class="label">Equity</span><span class="num big">{money(st?.equity ?? a.equity)}</span><span class="num {tone(st?.returnPct)} small">{pct(st?.returnPct ?? a.returnPct, 2, true)}</span></div>
      <div><span class="label">Free margin</span><span class="num">{money(st?.freeMargin)}</span><span class="faint small">{a.fees.leverage}x max</span></div>
      <div><span class="label">Open P&L</span><span class="num {tone(st?.upnl)}">{signedMoney(st?.upnl)}</span><span class="faint small">fees {money(st?.feesPaid)}</span></div>
    </div>

    {#if !tradable}
      <div class="note">Demo accounts settle in USD. Pick a USDT, USDC or USD pair to trade.</div>
    {:else}
      <div class="ticket">
        <div class="sides">
          <button class="buy" class:on={side === 'buy'} onclick={() => (side = 'buy')}>Buy / Long</button>
          <button class="sell" class:on={side === 'sell'} onclick={() => (side = 'sell')}>Sell / Short</button>
        </div>
        <Segmented size="sm" options={[{ value: 'market', label: 'Market' }, { value: 'limit', label: 'Limit' }, { value: 'stop', label: 'Stop' }]} value={type} onchange={(v) => (type = v as any)} />
        {#if type !== 'market'}
          <label class="f" transition:slide={{ duration: 180 }}><span>{type === 'limit' ? 'Limit price' : 'Stop trigger'}</span><input class="field num" type="number" step={app.symbol.mintick ?? 'any'} bind:value={px} /></label>
        {/if}
        <label class="f">
          <span>Size</span>
          <span class="amt">
            <input class="field num" type="number" min="0" step="any" bind:value={amount} />
            <select class="field unit" bind:value={unit}><option value="usd">USD</option><option value="qty">{app.symbol.base}</option><option value="pct">% equity</option></select>
          </span>
        </label>
        <div class="pcts">{#each [10, 25, 50, 100] as p}<button onclick={() => { unit = 'pct'; amount = p; }}>{p}%</button>{/each}</div>
        <div class="brackets">
          <label class="chk"><input type="checkbox" bind:checked={useTp} />Take profit</label>
          {#if useTp}<input class="field num" type="number" step="any" bind:value={tp} transition:fade={{ duration: 150 }} />{/if}
          <label class="chk"><input type="checkbox" bind:checked={useSl} />Stop loss</label>
          {#if useSl}<input class="field num" type="number" step="any" bind:value={sl} transition:fade={{ duration: 150 }} />{/if}
        </div>
        {#if est}
          <div class="est num">
            <span>{fmtQty(est.q)} {app.symbol.base}</span><span>≈ {money(est.notional)} USD</span>
            <span class="faint">Margin {money(est.margin)}</span><span class="faint">Fee {money(est.fee)}{est.slip ? ` · slippage ≈ ${money(est.slip)}` : ''}</span>
          </div>
        {/if}
        <button class="btn submit {side}" onclick={submit} disabled={busy || !est}>
          {#if busy}<LoaderCircle size={15} class="spin" />{/if}
          {side === 'buy' ? 'Buy' : 'Sell'} {app.symbol.base}{type !== 'market' ? ` ${type}` : ''}
        </button>
        {#if error}<div class="err" transition:slide>{error}</div>{/if}
      </div>
    {/if}

    <div class="sec label">Positions</div>
    {#each st?.positions ?? [] as p (p.symbol)}
      <div class="pos" transition:slide={{ duration: 200 }}>
        <div class="p1"><span class="sym">{short(p.symbol)}</span><span class="side {p.side}">{p.side === 'long' ? 'Long' : 'Short'} {fmtQty(Math.abs(p.qty))}</span></div>
        <div class="p2 num"><span class="faint">{price(p.avg)} → {price(p.mark)}</span><span class={tone(p.upnl)}>{signedMoney(p.upnl)} · {pct(p.pnlPct, 2, true)}</span></div>
        <button class="btn icon ghost" title="Close at market" onclick={() => close(p.symbol)}><X size={14} /></button>
      </div>
    {:else}
      <p class="faint small pad">No open positions.</p>
    {/each}

    <div class="sec label">Open orders</div>
    {#each st?.orders ?? [] as o (o.id)}
      <div class="pos" transition:slide={{ duration: 200 }}>
        <div class="p1"><span class="sym">{short(o.symbol)}</span><span class="side {o.side === 'buy' ? 'long' : 'short'}">{o.side} {o.type}{o.parent_id ? (o.type === 'limit' ? ' · TP' : ' · SL') : ''}</span></div>
        <div class="p2 num"><span class="faint">{fmtQty(o.qty)} @ {price(o.price ?? o.stop)}</span></div>
        <button class="btn icon ghost" title="Cancel" onclick={() => cancel(o.id)}><X size={14} /></button>
      </div>
    {:else}
      <p class="faint small pad">No open orders.</p>
    {/each}
  {/if}
</div>

<style>
  .trade { overflow: auto; padding: 4px 12px 20px; display: flex; flex-direction: column; gap: 6px; }
  .empty { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px; padding: 40px 16px; color: var(--text-2); }
  .empty p { margin: 0; }
  .row { display: flex; gap: 8px; }
  .summary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .summary > div { display: flex; flex-direction: column; gap: 2px; padding: 10px; border-radius: 12px; background: var(--surface-2); min-width: 0; }
  .big { font-size: 16px; font-weight: 680; letter-spacing: -0.02em; }
  .small { font-size: 11px; }
  .note { padding: 12px; border-radius: 12px; background: var(--surface-2); color: var(--text-2); font-size: 12.5px; }
  .ticket { display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 14px; background: var(--surface-2); margin-top: 4px; }
  .ticket :global(.seg) { width: 100%; } .ticket :global(.seg button) { flex: 1; }
  .sides { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .sides button { height: 34px; border-radius: 10px; font-weight: 650; background: var(--surface-3); color: var(--text-2); transition: all .22s var(--ease); }
  .sides .buy.on { background: var(--up); color: #fff; box-shadow: 0 6px 18px -8px var(--up); }
  .sides .sell.on { background: var(--down); color: #fff; box-shadow: 0 6px 18px -8px var(--down); }
  .f { display: flex; flex-direction: column; gap: 4px; font-size: 11.5px; color: var(--text-2); font-weight: 550; }
  .amt { display: flex; gap: 6px; } .unit { width: 108px; flex: none; }
  .pcts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
  .pcts button { height: 24px; border-radius: 7px; background: var(--surface-3); font-size: 11.5px; font-weight: 600; color: var(--text-2); }
  .pcts button:hover { color: var(--text); }
  .brackets { display: grid; grid-template-columns: auto 1fr; gap: 6px 10px; align-items: center; }
  .chk { display: flex; align-items: center; gap: 6px; font-weight: 550; white-space: nowrap; }
  .chk input { accent-color: var(--accent); }
  .est { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 8px; font-size: 11.5px; padding: 2px 2px 0; }
  .submit { height: 38px; font-size: 13.5px; color: #fff; }
  .submit.buy { background: var(--up); } .submit.sell { background: var(--down); }
  .submit :global(.spin) { animation: spin .9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .err { padding: 8px 10px; border-radius: 9px; background: var(--down-soft); color: var(--down); font-size: 12px; }
  .sec { padding: 12px 2px 2px; }
  .pos { display: flex; align-items: center; gap: 8px; padding: 9px 4px 9px 10px; border-radius: 11px; background: var(--surface-2); }
  .p1 { display: flex; flex-direction: column; flex: 1; min-width: 0; }
  .p2 { display: flex; flex-direction: column; align-items: flex-end; font-size: 12px; }
  .sym { font-weight: 640; }
  .side { font-size: 11.5px; font-weight: 600; text-transform: capitalize; }
  .side.long { color: var(--up); } .side.short { color: var(--down); }
  .pad { padding: 4px 4px 0; margin: 0; }
</style>
