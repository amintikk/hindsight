<script lang="ts">
  import { fade } from 'svelte/transition';
  import Wallet from '@lucide/svelte/icons/wallet';
  import { acc, selected, refreshSelected } from '../../lib/accounts.svelte.ts';
  import { money, signedMoney, pct, price, qty, date, tone } from '../../lib/format.ts';
  import { tfLabel } from '../../../../shared/timeframes.ts';
  import type { Report } from '../../../../shared/report.ts';
  import Segmented from '../Segmented.svelte';
  import Kpi from './Kpi.svelte';
  import EquityChart from './EquityChart.svelte';
  import Views from './Views.svelte';

  const a = $derived(selected());
  let sub = $state<'overview' | 'performance' | 'trades' | 'returns'>('overview');
  let list = $state<'fills' | 'orders' | 'funding'>('fills');

  $effect(() => {
    if (!a) return;
    refreshSelected(true);
    const id = setInterval(() => refreshSelected(true), a.kind === 'manual' ? 5000 : 30000);
    return () => clearInterval(id);
  });

  // manual accounts: build an equity-curve "report" from the snapshots
  const curveReport = $derived.by((): Report | null => {
    if (!a || !acc.history?.equity?.length) return null;
    const pts = acc.history.equity;
    let peak = -Infinity;
    const curve = pts.map((p) => { peak = Math.max(peak, p.equity); return [p.t, p.equity, peak > 0 ? -((peak - p.equity) / peak) * 100 : 0, a.initialCapital] as [number, number, number, number]; });
    if (acc.manual) curve.push([Date.now(), acc.manual.equity, peak > 0 ? -Math.max(0, (peak - acc.manual.equity) / peak) * 100 : 0, a.initialCapital]);
    return { initialCapital: a.initialCapital, curve } as unknown as Report;
  });
  const maxDd = $derived(curveReport ? Math.min(0, ...curveReport.curve.map((c) => c[2])) : 0);
  const short = (s: string) => s.replace(/^[A-Z_]+:/, '');
</script>

{#if !a}
  <div class="empty"><Wallet size={24} /><p>Select or create a demo account to follow it here.</p><button class="btn primary" onclick={() => (acc.open = true)}>Demo accounts</button></div>
{:else if a.kind === 'strategy'}
  <div class="strat" in:fade={{ duration: 200 }}>
    <div class="bar">
      <span class="muted">{a.name} · {a.strategy ? short(a.strategy.symbol) + ' ' + tfLabel(a.strategy.timeframe) : ''} · forward test since {date(a.strategy?.startedAt, true)}{acc.strategy?.updated ? ` · updated ${new Date(acc.strategy.updated).toLocaleTimeString()}` : ''}</span>
      <Segmented size="sm" options={[{ value: 'overview', label: 'Overview' }, { value: 'performance', label: 'Performance' }, { value: 'trades', label: 'Trades' }, { value: 'returns', label: 'Returns' }]} value={sub} onchange={(v) => (sub = v as any)} />
    </div>
    {#if a.error}<div class="err">{a.error}</div>{/if}
    <div class="body">
      {#if acc.strategy?.report && acc.strategy.report.bars > 0}
        <Views view={sub} report={acc.strategy.report} trades={acc.strategy.trades} />
      {:else}
        <div class="empty"><p>Waiting for the first closed bar since deployment. The account updates automatically.</p></div>
      {/if}
    </div>
  </div>
{:else}
  <div class="man" in:fade={{ duration: 200 }}>
    <div class="kpis">
      <Kpi label="Equity" value={acc.manual?.equity ?? a.equity} format={(v) => money(v)} sub={pct(acc.manual?.returnPct ?? a.returnPct, 2, true)} tone={tone(acc.manual?.returnPct)} />
      <Kpi label="Realized P&L" value={acc.manual?.realized ?? 0} format={(v) => signedMoney(v)} sub="{acc.manual?.fills ?? 0} fills" tone={tone(acc.manual?.realized)} />
      <Kpi label="Open P&L" value={acc.manual?.upnl ?? 0} format={(v) => signedMoney(v)} sub="{acc.manual?.positions.length ?? 0} positions" tone={tone(acc.manual?.upnl)} />
      <Kpi label="Fees paid" value={acc.manual?.feesPaid ?? 0} format={(v) => money(v)} sub="maker {a.fees.makerPct}% · taker {a.fees.takerPct}%" />
      <Kpi label="Funding" value={acc.manual?.funding ?? 0} format={(v) => signedMoney(v)} sub={a.fees.funding ? 'real Binance rates' : 'off'} tone={tone(acc.manual?.funding)} />
      <Kpi label="Max drawdown" value={-maxDd} format={(v) => pct(v)} sub="leverage used {(acc.manual?.leverageUsed ?? 0).toFixed(2)}x" />
    </div>
    <div class="split">
      <div class="curve">{#if curveReport}<EquityChart report={curveReport} showBH={false} showDD={true} />{/if}</div>
      <div class="hist">
        <Segmented size="sm" options={[{ value: 'fills', label: 'Fills' }, { value: 'orders', label: 'Orders' }, { value: 'funding', label: 'Funding' }]} value={list} onchange={(v) => (list = v as any)} />
        <div class="scroll">
          <table>
            {#if list === 'fills'}
              <thead><tr><th>Time</th><th>Symbol</th><th>Side</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Fee</th><th class="r">P&L</th></tr></thead>
              <tbody>{#each acc.history?.fills ?? [] as f}<tr><td class="faint">{date(f.t, true)}</td><td>{short(f.symbol)}</td><td class={f.side === 'buy' ? 'up' : 'down'}>{f.side} · {f.liquidity}</td><td class="r num">{qty(f.qty)}</td><td class="r num">{price(f.price)}</td><td class="r num faint">{money(f.fee)}</td><td class="r num {tone(f.realized)}">{f.realized ? signedMoney(f.realized) : ''}</td></tr>{/each}</tbody>
            {:else if list === 'orders'}
              <thead><tr><th>Time</th><th>Symbol</th><th>Order</th><th class="r">Qty</th><th class="r">Price</th><th>Status</th></tr></thead>
              <tbody>{#each acc.history?.orders ?? [] as o}<tr><td class="faint">{date(o.updated, true)}</td><td>{short(o.symbol)}</td><td>{o.side} {o.type}{o.parent_id ? ' (bracket)' : ''}</td><td class="r num">{qty(o.qty)}</td><td class="r num">{price(o.fill_price ?? o.price ?? o.stop)}</td><td class="faint">{o.status}{o.reason ? ' · ' + o.reason : ''}</td></tr>{/each}</tbody>
            {:else}
              <thead><tr><th>Time</th><th>Symbol</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead>
              <tbody>{#each acc.history?.funding ?? [] as f}<tr><td class="faint">{date(f.t, true)}</td><td>{short(f.symbol)}</td><td class="r num">{(f.rate * 100).toFixed(4)}%</td><td class="r num {tone(f.amount)}">{signedMoney(f.amount, 4)}</td></tr>{/each}</tbody>
            {/if}
          </table>
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  .empty { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: var(--text-2); text-align: center; }
  .empty p { margin: 0; }
  .strat, .man { display: flex; flex-direction: column; height: 100%; min-height: 0; gap: 10px; }
  .bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: 12px; }
  .body { flex: 1; min-height: 0; }
  .err { padding: 8px 12px; border-radius: 10px; background: var(--down-soft); color: var(--down); font-size: 12px; }
  .kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; }
  .split { flex: 1; min-height: 0; display: grid; grid-template-columns: 1.2fr 1fr; gap: 10px; }
  .curve { border-radius: 14px; background: var(--surface-2); padding: 8px; min-height: 0; }
  .hist { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
  .scroll { overflow: auto; flex: 1; min-height: 0; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { text-align: left; font-size: 10.5px; font-weight: 600; color: var(--text-3); text-transform: uppercase; letter-spacing: .05em; padding: 6px 8px; position: sticky; top: 0; background: var(--surface-solid); }
  td { padding: 6px 8px; border-top: 1px solid var(--hairline); white-space: nowrap; text-transform: none; }
  .r { text-align: right; }
  @media (max-width: 1200px) { .kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } .split { grid-template-columns: 1fr; } }
  @media (max-width: 760px) {
    .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .strat, .man { height: auto; min-height: 100%; }
    .split { flex: none; grid-template-columns: minmax(0, 1fr); }
    .curve { height: 240px; flex: none; }
    .hist .scroll { max-height: 60vh; }
    .bar { flex-wrap: wrap; }
  }
</style>
