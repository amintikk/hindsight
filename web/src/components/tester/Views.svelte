<script lang="ts" module>
  export type View = 'overview' | 'performance' | 'trades' | 'returns';
</script>

<script lang="ts">
  import { fade } from 'svelte/transition';
  import Download from '@lucide/svelte/icons/download';
  import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
  import ArrowDownRight from '@lucide/svelte/icons/arrow-down-right';
  import type { Report, SideStats } from '../../../../shared/report.ts';
  import type { Trade } from '../../../../shared/types.ts';
  import { money, signedMoney, pct, num, price, qty, date, duration, tone, MONTHS } from '../../lib/format.ts';
  import { app } from '../../lib/state.svelte.ts';
  import Kpi from './Kpi.svelte';
  import EquityChart from './EquityChart.svelte';

  let { view, report, trades }: { view: View; report: Report; trades: Trade[] } = $props();
  let showBH = $state(true);
  let showDD = $state(true);
  let sortKey = $state<'n' | 'pnl' | 'entry' | 'ret'>('n');
  let sortDir = $state<1 | -1>(-1);
  let limit = $state(300);
  const cur = $derived(app.symbol.quote === 'USDT' || app.symbol.quote === 'USDC' ? 'USD' : app.symbol.quote);

  const a = $derived(report.all);
  const rows = $derived.by(() => {
    const list = trades.map((t, i) => ({ t, n: i + 1, ret: t.qty * t.entryPrice > 0 ? (t.pnl / (t.qty * t.entryPrice)) * 100 : 0 }));
    const k = sortKey;
    list.sort((x, y) => sortDir * ((k === 'pnl' ? x.t.pnl - y.t.pnl : k === 'entry' ? x.t.entryTime - y.t.entryTime : k === 'ret' ? x.ret - y.ret : x.n - y.n)));
    return list;
  });
  function sort(k: typeof sortKey) { if (sortKey === k) sortDir = (sortDir * -1) as 1 | -1; else { sortKey = k; sortDir = -1; } }

  const years = $derived.by(() => {
    const m = new Map<number, (number | null)[]>();
    for (const r of report.monthly) { if (!m.has(r.y)) m.set(r.y, Array(12).fill(null)); m.get(r.y)![r.m] = r.ret * 100; }
    const ys = new Map(report.yearly.map((y) => [y.y, y.ret * 100]));
    return [...m.entries()].sort((x, y) => y[0] - x[0]).map(([y, ms]) => ({ y, ms, total: ys.get(y) ?? null }));
  });
  const maxAbs = $derived(Math.max(5, ...report.monthly.map((r) => Math.abs(r.ret * 100))));
  function cell(v: number | null) {
    if (v == null) return '';
    const k = Math.min(1, Math.abs(v) / maxAbs) * 0.55 + 0.08;
    return v >= 0 ? `background: color-mix(in srgb, var(--up) ${k * 100}%, transparent)` : `background: color-mix(in srgb, var(--down) ${k * 100}%, transparent)`;
  }

  function csv() {
    const head = ['#', 'side', 'entry_time', 'entry_price', 'exit_time', 'exit_price', 'qty', 'pnl', 'return_pct', 'commission', 'mae', 'mfe', 'entry_id', 'exit_id'];
    const lines = trades.map((t, i) => [i + 1, t.side, new Date(t.entryTime).toISOString(), t.entryPrice, t.exitTime ? new Date(t.exitTime).toISOString() : '', t.exitPrice ?? '', t.qty, t.pnl.toFixed(4), t.qty * t.entryPrice ? ((t.pnl / (t.qty * t.entryPrice)) * 100).toFixed(4) : '', t.commission.toFixed(4), t.mae.toFixed(4), t.mfe.toFixed(4), t.entryId, t.exitId ?? ''].join(','));
    const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' });
    const el = document.createElement('a');
    el.href = URL.createObjectURL(blob);
    el.download = `hindsight-trades-${app.symbol.ticker}-${app.tf}.csv`;
    el.click();
    URL.revokeObjectURL(el.href);
  }

  const perfRows: [string, (s: SideStats) => string, ((s: SideStats) => number | null)?][] = [
    ['Net profit', (s) => `${signedMoney(s.netProfit)} ${cur}`, (s) => s.netProfit],
    ['Net profit %', (s) => pct(s.netProfitPct, 2, true), (s) => s.netProfitPct],
    ['Gross profit', (s) => money(s.grossProfit)],
    ['Gross loss', (s) => money(s.grossLoss)],
    ['Profit factor', (s) => num(s.profitFactor, 3)],
    ['Total closed trades', (s) => String(s.totalTrades)],
    ['Winning trades', (s) => String(s.winning)],
    ['Losing trades', (s) => String(s.losing)],
    ['Percent profitable', (s) => pct(s.winRate)],
    ['Avg trade', (s) => signedMoney(s.avgTrade), (s) => s.avgTrade],
    ['Avg trade %', (s) => pct(s.avgTradePct, 2, true), (s) => s.avgTradePct],
    ['Avg winning trade', (s) => money(s.avgWin)],
    ['Avg losing trade', (s) => money(s.avgLoss)],
    ['Ratio avg win / avg loss', (s) => num(s.ratioAvgWinLoss, 3)],
    ['Largest winning trade', (s) => money(s.largestWin)],
    ['Largest losing trade', (s) => money(s.largestLoss)],
    ['Max consecutive wins', (s) => String(s.maxConsecWins)],
    ['Max consecutive losses', (s) => String(s.maxConsecLosses)],
    ['Avg bars in trades', (s) => num(s.avgBarsInTrade, 1)],
    ['Expectancy', (s) => signedMoney(s.expectancy), (s) => s.expectancy],
    ['Commission paid', (s) => money(s.commission)],
  ];
</script>

{#if view === 'overview'}
  <div class="overview" in:fade={{ duration: 220 }}>
    <div class="kpis">
      <Kpi label="Net profit" value={a.netProfit} format={(v) => signedMoney(v, 0)} sub={pct(a.netProfitPct, 2, true)} tone={tone(a.netProfit)} />
      <Kpi label="Drawdown" value={report.maxDrawdownPct} format={(v) => pct(v)} sub={money(report.maxDrawdown, 0) + ' ' + cur} />
      <Kpi label="Profit factor" value={a.profitFactor} format={(v) => num(v, 2)} sub="{a.totalTrades} trades" tone={a.profitFactor != null ? (a.profitFactor >= 1 ? 'up' : 'down') : ''} />
      <Kpi label="Win rate" value={a.winRate} format={(v) => pct(v, 1)} sub="{a.winning} won · {a.losing} lost" />
      <Kpi label="Sharpe" value={report.sharpe} format={(v) => num(v, 2)} sub="Sortino {num(report.sortino, 2)}" />
      <Kpi label="CAGR" value={report.cagr} format={(v) => pct(v, 1, true)} sub="Buy & hold {pct(report.buyHoldReturnPct, 0, true)}" tone={tone(report.cagr)} />
    </div>
    <div class="curve">
      <div class="legend">
        <span class="lg"><i class="sw eq"></i>Equity</span>
        <button class="lg" class:off={!showBH} onclick={() => (showBH = !showBH)}><i class="sw bh"></i>Buy & hold</button>
        <button class="lg" class:off={!showDD} onclick={() => (showDD = !showDD)}><i class="sw dd"></i>Drawdown</button>
        <span class="spacer"></span>
        <span class="faint num">{date(report.from)} – {date(report.to)} · {report.bars.toLocaleString()} bars · exposure {pct(report.exposurePct, 0)}</span>
      </div>
      <div class="chart"><EquityChart {report} {showBH} {showDD} /></div>
    </div>
  </div>
{:else if view === 'performance'}
  <div class="perf" in:fade={{ duration: 220 }}>
    <table>
      <thead><tr><th></th><th>All</th><th>Long</th><th>Short</th></tr></thead>
      <tbody>
        {#each perfRows as [label, fmt, tn]}
          <tr><td class="muted">{label}</td>
            {#each [report.all, report.long, report.short] as s}<td class="num {tn ? tone(tn(s)) : ''}">{fmt(s)}</td>{/each}
          </tr>
        {/each}
      </tbody>
    </table>
    <div class="side">
      <div class="card">
        {#each [
          ['Initial capital', money(report.initialCapital) + ' ' + cur],
          ['Final equity', money(report.finalEquity) + ' ' + cur],
          ['Open P&L', signedMoney(report.openPnl)],
          ['Max run-up', money(report.maxRunup) + ' · ' + pct(report.maxRunupPct)],
          ['Max drawdown', money(report.maxDrawdown) + ' · ' + pct(report.maxDrawdownPct)],
          ['Buy & hold return', signedMoney(report.buyHoldReturn) + ' · ' + pct(report.buyHoldReturnPct, 2, true)],
          ['Sharpe ratio', num(report.sharpe, 3)],
          ['Sortino ratio', num(report.sortino, 3)],
          ['Calmar ratio', num(report.calmar, 3)],
          ['Recovery factor', num(report.recoveryFactor, 3)],
          ['CAGR', pct(report.cagr, 2, true)],
          ['Time in market', pct(report.exposurePct, 1)],
        ] as [k, v]}
          <div class="kv"><span class="muted">{k}</span><span class="num">{v}</span></div>
        {/each}
      </div>
    </div>
  </div>
{:else if view === 'trades'}
  <div class="trades" in:fade={{ duration: 220 }}>
    <div class="tbar">
      <span class="muted">{trades.length.toLocaleString()} trades</span>
      <button class="btn ghost" onclick={csv}><Download size={14} />Export CSV</button>
    </div>
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th><button onclick={() => sort('n')}>#</button></th><th>Side</th>
            <th><button onclick={() => sort('entry')}>Entry</button></th><th>Exit</th>
            <th class="r">Size</th><th class="r"><button onclick={() => sort('pnl')}>P&L</button></th><th class="r"><button onclick={() => sort('ret')}>Return</button></th>
            <th class="r">Run-up</th><th class="r">Drawdown</th><th class="r">Duration</th>
          </tr>
        </thead>
        <tbody>
          {#each rows.slice(0, limit) as { t, n, ret } (t.id + n)}
            <tr>
              <td class="faint num">{n}</td>
              <td><span class="side {t.side}">{#if t.side === 'long'}<ArrowUpRight size={13} />{:else}<ArrowDownRight size={13} />{/if}{t.side === 'long' ? 'Long' : 'Short'}</span></td>
              <td class="num"><div>{price(t.entryPrice, app.symbol.mintick)}</div><div class="faint small">{date(t.entryTime, true)} · {t.entryId}</div></td>
              <td class="num">{#if t.open}<span class="open">Open</span>{:else}<div>{price(t.exitPrice, app.symbol.mintick)}</div><div class="faint small">{date(t.exitTime, true)}</div>{/if}</td>
              <td class="num r">{qty(t.qty)}</td>
              <td class="num r {tone(t.pnl)}">{signedMoney(t.pnl)}</td>
              <td class="num r {tone(ret)}">{pct(ret, 2, true)}</td>
              <td class="num r faint">{money(t.mfe)}</td>
              <td class="num r faint">{money(t.mae)}</td>
              <td class="num r faint">{duration((t.exitTime ?? report.to ?? t.entryTime) - t.entryTime)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if rows.length > limit}<button class="btn more" onclick={() => (limit += 500)}>Show more</button>{/if}
      {#if !rows.length}<p class="empty">No trades in this period.</p>{/if}
    </div>
  </div>
{:else if view === 'returns'}
  <div class="returns" in:fade={{ duration: 220 }}>
    <table>
      <thead><tr><th></th>{#each MONTHS as m}<th>{m}</th>{/each}<th>Year</th></tr></thead>
      <tbody>
        {#each years as row (row.y)}
          <tr>
            <td class="yr num">{row.y}</td>
            {#each row.ms as v}<td class="num c" style={cell(v)}>{v == null ? '' : num(v, 1)}</td>{/each}
            <td class="num c tot {tone(row.total)}">{row.total == null ? '' : pct(row.total, 1, true)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

<style>
  .overview { display: flex; flex-direction: column; gap: 12px; height: 100%; min-height: 0; }
  .kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; }
  .curve { flex: 1; min-height: 0; display: flex; flex-direction: column; border-radius: 14px; background: var(--surface-2); padding: 8px 8px 4px; }
  .legend { display: flex; align-items: center; gap: 14px; padding: 2px 6px 6px; font-size: 11.5px; }
  .lg { display: inline-flex; align-items: center; gap: 6px; color: var(--text-2); font-weight: 550; transition: opacity .2s; }
  .lg.off { opacity: .4; }
  .sw { width: 14px; height: 3px; border-radius: 2px; display: inline-block; }
  .sw.eq { background: var(--up); } .sw.bh { background: var(--text-2); } .sw.dd { background: var(--down); }
  .spacer { flex: 1; }
  .chart { flex: 1; min-height: 0; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; font-size: 11px; font-weight: 600; color: var(--text-3); text-transform: uppercase; letter-spacing: .05em; padding: 8px 10px; position: sticky; top: 0; background: var(--surface-solid); z-index: 1; }
  th button { font: inherit; color: inherit; text-transform: inherit; letter-spacing: inherit; }
  th button:hover { color: var(--text); }
  td { padding: 7px 10px; border-top: 1px solid var(--hairline); }
  .r { text-align: right; }
  .perf { display: grid; grid-template-columns: 1.4fr 1fr; gap: 16px; overflow: auto; height: 100%; }
  .perf table td:not(:first-child), .perf table th:not(:first-child) { text-align: right; }
  .side .card { background: var(--surface-2); border-radius: 14px; padding: 4px 14px; }
  .kv { display: flex; justify-content: space-between; padding: 8px 0; gap: 10px; }
  .kv + .kv { border-top: 1px solid var(--hairline); }
  .trades { display: flex; flex-direction: column; height: 100%; min-height: 0; }
  .tbar { display: flex; justify-content: space-between; align-items: center; padding: 0 4px 8px; }
  .scroll { overflow: auto; flex: 1; min-height: 0; border-radius: 12px; }
  .small { font-size: 11px; }
  .side { display: inline-flex; align-items: center; gap: 3px; font-weight: 600; font-size: 12px; }
  .side.long { color: var(--up); } .side.short { color: var(--down); }
  .open { font-size: 11px; font-weight: 650; padding: 2px 7px; border-radius: 6px; background: var(--accent-soft); color: var(--accent); }
  .more { margin: 10px auto; display: flex; }
  .empty { text-align: center; color: var(--text-3); padding: 30px; }
  .returns { overflow: auto; height: 100%; }
  .returns td.c { text-align: center; border-radius: 6px; border: 2px solid transparent; background-clip: padding-box; font-size: 12px; }
  .returns th { text-align: center; }
  .yr { font-weight: 650; }
  .tot { font-weight: 650; }
  @media (max-width: 600px) { .kpis { gap: 6px; } .kpis :global(.val) { font-size: 16px; } .legend .faint { display: none; } }
  @media (max-width: 1200px) { .kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } .perf { grid-template-columns: 1fr; } }
  @media (max-width: 760px) {
    .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .kpis :global(.kpi) { padding: 10px 12px; }
    .perf { grid-template-columns: minmax(0, 1fr); }
    .curve { flex: none; height: max(280px, calc(100dvh - 560px)); }
    .overview { height: auto; min-height: 100%; }
    td, th { padding: 7px 8px; white-space: nowrap; }
  }
</style>
