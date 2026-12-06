<script lang="ts">
  import { fade, slide } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import ShieldCheck from '@lucide/svelte/icons/shield-check';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
  import Check from '@lucide/svelte/icons/check';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import { app } from '../../lib/state.svelte.ts';
  import { api } from '../../lib/api.ts';
  import { acc } from '../../lib/accounts.svelte.ts';
  import { currentVariant, localTrials } from '../../lib/trials.ts';
  import { pct, num } from '../../lib/format.ts';

  let busy = $state(false);
  let error = $state<string | null>(null);
  let result = $state<any>(null);
  let declared = $state<number | null>(null);
  let open = $state<Record<string, boolean>>({});
  let ctrl: AbortController | null = null;
  let started = $state(0);
  let elapsed = $state(0);

  const isStrategy = $derived(app.run?.kind === 'strategy');
  const local = $derived(app.run ? localTrials(app.source) : 0);
  // a new strategy, symbol or timeframe makes the last report stale
  const stale = $derived(!!result && (result.symbol !== app.symbol.id || result.title !== app.run?.title));

  $effect(() => {
    if (!busy) return;
    const t = setInterval(() => (elapsed = Math.round((performance.now() - started) / 1000)), 500);
    return () => clearInterval(t);
  });

  async function run() {
    busy = true; error = null; result = null; open = {};
    started = performance.now(); elapsed = 0;
    ctrl = new AbortController();
    const v = currentVariant();
    try {
      result = await api.robustness({
        source: v.source, symbol: v.symbol, timeframe: v.timeframe, inputs: v.inputs, properties: v.properties,
        from: app.firstBar ?? undefined, trials: Math.max(local, declared ?? 0) || undefined,
      }, ctrl.signal);
    } catch (e: any) { if (e.name !== 'AbortError') error = e.message; }
    busy = false;
  }

  const TONE: Record<string, string> = { reliable: 'up', doubtful: 'warn', likely_overfit: 'down', not_profitable: 'down' };
  const ring = (score: number) => { const c = 2 * Math.PI * 42; return `${(c * score) / 100} ${c}`; };
  const regimeLabel: Record<string, string> = { bull: 'Bull', bear: 'Bear', sideways: 'Sideways' };
  const short = (id: string) => id.replace(/^[A-Z_]+:/, '');
</script>

<div class="rob" class:mobile={app.mobile}>
  <div class="bar">
    <div class="intro">
      <ShieldCheck size={16} />
      <span><b>Can you trust this backtest?</b> <span class="faint">Eight automatic checks: years and regimes, costs, nearby parameters, other markets, benchmarks, concentration, a reserve period and luck vs skill.</span></span>
    </div>
    <div class="actions">
      <label class="trials" title="How many variants of this idea you have tried (parameters, rules, symbols). The more you try, the stricter the luck check.">
        <span class="faint">Variants tried</span>
        <input class="field num" type="number" min="1" placeholder={String(Math.max(1, local))} bind:value={declared} />
      </label>
      <button class="btn primary" onclick={run} disabled={busy || !isStrategy}>
        {#if busy}<LoaderCircle size={15} class="spin" />Checking · {elapsed} s{:else}<ShieldCheck size={15} />{result ? 'Check again' : 'Run check'}{/if}
      </button>
    </div>
  </div>

  {#if error}<div class="err" transition:slide>{error}</div>{/if}

  {#if result}
    <div class="body" in:fade={{ duration: 220 }}>
      <div class="verdict {TONE[result.verdict]}">
        <div class="dial">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="42" class="track" />
            <circle cx="50" cy="50" r="42" class="arc" stroke-dasharray={ring(result.score)} transform="rotate(-90 50 50)" />
          </svg>
          <div class="score"><span class="n num">{result.score}</span><span class="of">/100</span></div>
        </div>
        <div class="label-v">{result.label}</div>
        {#if stale}<div class="faint stale">For {short(result.symbol)} · {result.title}. Run again for the current chart.</div>{/if}
        <div class="facts faint num">
          {pct(result.base.returnPct, 0, true)} · buy &amp; hold {pct(result.base.buyHoldPct, 0, true)} · {result.base.closedTrades} trades · {result.trials.used} variant{result.trials.used === 1 ? '' : 's'}
        </div>
        {#if result.reasons.length}
          <ul class="reasons">
            {#each result.reasons as r}<li><TriangleAlert size={14} /><span>{r}</span></li>{/each}
          </ul>
        {/if}
        {#if result.strengths.length}
          <ul class="reasons good">
            {#each result.strengths.slice(0, 4) as r}<li><Check size={14} /><span>{r}</span></li>{/each}
          </ul>
        {/if}
        {#if !acc.key && !declared}
          <p class="hint faint">Tip: connect a workspace (Demo accounts) so every backtest and optimizer run is counted as a variant.</p>
        {/if}
      </div>

      <div class="checks">
        {#each result.checks as c (c.id)}
          <div class="check {c.status}">
            <button class="head" onclick={() => (open[c.id] = !open[c.id])} aria-expanded={!!open[c.id]}>
              <span class="dot"></span>
              <span class="t">{c.title}</span>
              <span class="meter"><span style="width:{(c.score / c.max) * 100}%"></span></span>
              <span class="pts num">{c.status === 'skipped' ? '–' : `${Math.round(c.score)}/${c.max}`}</span>
              <span class="chev" class:open={open[c.id]}><ChevronRight size={15} /></span>
            </button>
            <p class="sum">{c.summary}</p>
            {#if open[c.id] && c.details}
              <div class="det" transition:slide={{ duration: 220, easing: cubicOut }}>
                {#if c.id === 'years'}
                  <div class="scroll"><table>
                    <thead><tr><th>Year</th><th>Regime</th><th class="r">Strategy</th><th class="r">Buy &amp; hold</th><th class="r">B&amp;H × exposure</th><th class="r">Edge</th></tr></thead>
                    <tbody>{#each c.details.years as y}<tr class:dim={!y.counted}>
                      <td>{y.year}{y.partial ? '*' : ''}</td><td>{regimeLabel[y.regime]}</td>
                      <td class="r num {y.returnPct >= 0 ? 'up' : 'down'}">{pct(y.returnPct, 1, true)}</td>
                      <td class="r num">{pct(y.buyHoldPct, 1, true)}</td><td class="r num">{pct(y.passiveAtExposurePct, 1, true)}</td>
                      <td class="r num {y.edgePct >= 0 ? 'up' : 'down'}">{pct(y.edgePct, 1, true)}</td></tr>{/each}</tbody>
                  </table></div>
                  <p class="faint note">* partial year. Greyed out: not scored (under 60 days or never in the market). Regime from the asset's own year: above +20 % bull, below −20 % bear.</p>
                {:else if c.id === 'parameters'}
                  <div class="scroll"><table>
                    <thead><tr><th>Setting</th><th class="r">Return</th><th class="r">Max DD</th><th class="r">Trades</th></tr></thead>
                    <tbody>{#each c.details.neighbours as n}<tr>
                      <td>{n.input === 'all together' ? n.value : `${n.input} ${n.value}`} <span class="faint">×{n.factor}</span></td>
                      {#if n.error}<td class="r faint" colspan="3">{n.error}</td>{:else}
                      <td class="r num {n.returnPct >= 0 ? 'up' : 'down'}">{pct(n.returnPct, 1, true)}</td><td class="r num">{pct(n.maxDrawdownPct, 1)}</td><td class="r num">{n.trades}</td>{/if}
                    </tr>{/each}</tbody>
                  </table></div>
                {:else if c.id === 'symbols'}
                  <div class="scroll"><table>
                    <thead><tr><th>Market</th><th class="r">Return</th><th class="r">Buy &amp; hold</th><th class="r">B&amp;H × exposure</th><th class="r">Trades</th></tr></thead>
                    <tbody>{#each c.details.symbols as s}<tr>
                      <td>{short(s.symbol)}</td>
                      {#if s.error}<td class="r faint" colspan="4">{s.error}</td>{:else}
                      <td class="r num {s.returnPct >= 0 ? 'up' : 'down'}">{pct(s.returnPct, 1, true)}</td><td class="r num">{pct(s.buyHoldPct, 1, true)}</td><td class="r num">{pct(s.passiveAtExposurePct, 1, true)}</td><td class="r num">{s.trades}</td>{/if}
                    </tr>{/each}</tbody>
                  </table></div>
                {:else if c.id === 'holdout'}
                  <div class="kv">
                    <span>Development</span><b class="num">{pct(c.details.development.returnPct, 1, true)}</b><span class="faint num">{c.details.development.trades} trades · Sharpe {num(c.details.development.sharpe, 2)}</span>
                    <span>Reserve ({c.details.holdoutPct} %)</span><b class="num">{pct(c.details.reserve.returnPct, 1, true)}</b><span class="faint num">{c.details.reserve.trades} trades · Sharpe {num(c.details.reserve.sharpe, 2)}</span>
                  </div>
                  <p class="faint note">{c.details.note}</p>
                {:else if c.id === 'deflatedSharpe'}
                  <div class="kv">
                    <span>Sharpe (daily, annualised)</span><b class="num">{num(c.details.sharpeAnnual, 2)}</b><span></span>
                    <span>Best Sharpe expected from luck</span><b class="num">{num(c.details.expectedMaxSharpeAnnual, 2)}</b><span class="faint">{c.details.trials} variants</span>
                    <span>Chance the edge is real</span><b class="num">{pct(c.details.probability, 0)}</b><span class="faint">95 % needed</span>
                  </div>
                {:else if c.id === 'costs'}
                  <div class="kv">
                    <span>Commission</span><b class="num">{c.details.base.commission_value} → {c.details.stressed.commission_value}</b><span class="faint">{c.details.base.commission_type}</span>
                    <span>Slippage (ticks)</span><b class="num">{c.details.base.slippageTicks} → {c.details.stressed.slippageTicks}</b><span></span>
                  </div>
                {:else if c.id === 'benchmark'}
                  <div class="kv">
                    <span>Strategy</span><b class="num">{pct(c.details.strategy.returnPct, 1, true)}</b><span class="faint num">Sharpe {num(c.details.strategy.sharpe, 2)} · max DD {pct(c.details.strategy.maxDrawdownPct, 1)}</span>
                    <span>Buy &amp; hold</span><b class="num">{pct(c.details.buyHold.returnPct, 1, true)}</b><span class="faint num">Sharpe {num(c.details.buyHold.sharpe, 2)} · max DD {pct(c.details.buyHold.maxDrawdownPct, 1)}</span>
                    <span>B&amp;H × exposure</span><b class="num">{pct(c.details.passiveAtExposurePct, 1, true)}</b><span></span>
                    {#if c.details.tbills}<span>3-month T-bills</span><b class="num">{pct(c.details.tbills.returnPct, 1, true)}</b><span class="faint num">avg {num(c.details.tbills.avgRatePct, 2)} % a year</span>{/if}
                  </div>
                {:else if c.id === 'concentration'}
                  <div class="kv">
                    <span>Without the top {c.details.topTrades} trades</span><b class="num">{pct(c.details.returnWithoutTopTradesPct, 1, true)}</b><span class="faint num">of {c.details.closedTrades}</span>
                    <span>Without the best month</span><b class="num">{pct(c.details.returnWithoutBestMonthPct, 1, true)}</b><span></span>
                  </div>
                {/if}
              </div>
            {/if}
          </div>
        {/each}
        <p class="faint foot num">{result.runs} backtests in {(result.ms / 1000).toFixed(1)} s on the server{result.timedOut ? ' · time limit reached, some checks skipped' : ''}. Same checks via API (POST /api/v1/robustness) and MCP (robustness_report).</p>
      </div>
    </div>
  {:else if busy}
    <div class="wait"><LoaderCircle size={22} class="spin" /><span>Re-running the strategy about 20 times: other costs, parameters, markets and periods</span></div>
  {:else}
    <div class="wait faint">{isStrategy ? 'Run the check to get a 0–100 score and a verdict with the reasons.' : 'Run a strategy() script first.'}</div>
  {/if}
</div>

<style>
  .rob { display: flex; flex-direction: column; gap: 12px; height: 100%; min-height: 0; }
  .bar { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
  .intro { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; line-height: 1.45; min-width: 0; color: var(--text-2); }
  .intro b { color: var(--text); font-weight: 650; }
  .intro :global(svg) { flex: none; margin-top: 2px; color: var(--accent); }
  .actions { display: flex; align-items: center; gap: 10px; flex: none; }
  .trials { display: flex; align-items: center; gap: 6px; font-size: 11.5px; }
  .trials .field { width: 64px; }
  .err { padding: 10px 12px; border-radius: 10px; background: var(--down-soft); color: var(--down); font-size: 12px; }

  .body { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 16px; min-height: 0; flex: 1; overflow: hidden; }
  .verdict { --tone: var(--accent); display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 16px 14px; border-radius: 16px; background: var(--surface-2); overflow: auto; }
  .verdict.up { --tone: var(--up); }
  .verdict.down { --tone: var(--down); }
  .verdict.warn { --tone: var(--warn); }
  .dial { position: relative; width: 112px; height: 112px; flex: none; }
  .dial svg { width: 100%; height: 100%; }
  .track { fill: none; stroke: var(--hairline-strong); stroke-width: 8; }
  .arc { fill: none; stroke: var(--tone); stroke-width: 8; stroke-linecap: round; transition: stroke-dasharray .9s var(--ease-out); }
  .score { position: absolute; inset: 0; display: flex; align-items: baseline; justify-content: center; padding-top: 38px; }
  .score .n { font-size: 32px; font-weight: 700; letter-spacing: -0.03em; }
  .score .of { font-size: 12px; color: var(--text-3); margin-left: 1px; }
  .label-v { font-size: 17px; font-weight: 700; color: var(--tone); letter-spacing: -0.01em; }
  .facts { font-size: 11.5px; text-align: center; }
  .stale { font-size: 11.5px; text-align: center; }
  .reasons { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 7px; width: 100%; }
  .reasons li { display: flex; gap: 8px; font-size: 12.5px; line-height: 1.4; }
  .reasons li :global(svg) { flex: none; margin-top: 2px; color: var(--warn); }
  .reasons.good li { color: var(--text-2); }
  .reasons.good li :global(svg) { color: var(--up); }
  .hint { font-size: 11.5px; margin: 4px 0 0; }

  .checks { overflow: auto; display: flex; flex-direction: column; gap: 6px; min-height: 0; padding-right: 2px; }
  .check { --c: var(--text-3); border-radius: 12px; background: var(--surface-2); padding: 9px 12px; }
  .check.pass { --c: var(--up); }
  .check.warn { --c: var(--warn); }
  .check.fail { --c: var(--down); }
  .head { display: grid; grid-template-columns: 8px minmax(0, 1fr) 90px 40px 16px; align-items: center; gap: 10px; width: 100%; text-align: left; color: var(--text); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--c); }
  .t { font-weight: 620; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meter { height: 5px; border-radius: 3px; background: var(--hairline-strong); overflow: hidden; }
  .meter span { display: block; height: 100%; border-radius: 3px; background: var(--c); transition: width .8s var(--ease-out); }
  .pts { font-size: 12px; text-align: right; color: var(--text-2); }
  .chev { display: grid; place-items: center; color: var(--text-3); transition: transform .25s var(--ease); }
  .chev.open { transform: rotate(90deg); }
  .sum { margin: 5px 0 0 18px; font-size: 12.5px; line-height: 1.45; color: var(--text-2); }
  .det { margin: 8px 0 2px 18px; }
  .scroll { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { text-align: left; font-size: 10.5px; font-weight: 600; color: var(--text-3); text-transform: uppercase; letter-spacing: .05em; padding: 4px 6px; white-space: nowrap; }
  td { padding: 4px 6px; border-top: 1px solid var(--hairline); white-space: nowrap; }
  tr.dim td { opacity: .5; }
  .r { text-align: right; }
  .up { color: var(--up); }
  .down { color: var(--down); }
  .note { font-size: 11px; margin: 6px 0 0; }
  .kv { display: grid; grid-template-columns: auto auto 1fr; gap: 4px 14px; font-size: 12.5px; align-items: baseline; }
  .kv b { font-weight: 650; }
  .foot { font-size: 11px; margin: 4px 0 0; }
  .wait { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; flex: 1; color: var(--text-2); text-align: center; padding: 0 16px; }
  .rob :global(.spin) { animation: spin .9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }

  @media (max-width: 1000px) {
    .body { grid-template-columns: minmax(0, 1fr); overflow: auto; }
    .checks { overflow: visible; }
  }
  .mobile .bar { flex-direction: column; align-items: stretch; gap: 10px; }
  .mobile .actions { justify-content: space-between; }
  .mobile .actions .btn { flex: 1; justify-content: center; }
  .mobile .head { grid-template-columns: 8px minmax(0, 1fr) 56px 36px 16px; }
</style>
