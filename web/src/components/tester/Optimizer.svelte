<script lang="ts">
  import { slide, fade } from 'svelte/transition';
  import { untrack } from 'svelte';
  import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import Check from '@lucide/svelte/icons/check';
  import { app, toast } from '../../lib/state.svelte.ts';
  import { api } from '../../lib/api.ts';
  import { controller } from '../../lib/chart/controller.ts';
  import { num, pct, signedMoney, tone } from '../../lib/format.ts';

  const numeric = $derived(app.inputs.filter((i) => i.type === 'int' || i.type === 'float'));
  let specs = $state<Record<string, { on: boolean; min: number; max: number; step: number }>>({});
  let metric = $state('netProfit');
  let maxRuns = $state(100);
  let validation = $state(0.3);
  let minTrades = $state(5);
  let busy = $state(false);
  let result = $state<any>(null);
  let error = $state<string | null>(null);
  let ctrl: AbortController | null = null;

  $effect(() => {
    const list = numeric;
    const prev = untrack(() => specs);
    const next: typeof specs = {};
    for (const i of list) {
      const key = i.title ?? i.key;
      const d = Number(i.defval) || 1;
      next[key] = prev[key] ?? {
        on: Object.keys(next).length < 2,
        min: i.min ?? Math.max(i.type === 'int' ? 1 : 0.1, Math.round(d * 0.5 * 100) / 100),
        max: i.max != null && i.max < d * 4 ? i.max : Math.round(d * 2 * 100) / 100,
        step: i.step ?? (i.type === 'int' ? Math.max(1, Math.round(d / 10)) : Math.round(d / 10 * 100) / 100 || 0.1),
      };
    }
    specs = next;
  });

  const combos = $derived(Object.values(specs).filter((s) => s.on).reduce((acc, s) => acc * Math.max(1, Math.floor((s.max - s.min) / (s.step || 1)) + 1), 1));

  async function run() {
    const parameters: Record<string, unknown> = {};
    for (const [k, s] of Object.entries(specs)) if (s.on) parameters[k] = { min: s.min, max: s.max, step: s.step };
    if (!Object.keys(parameters).length) { error = 'Select at least one input'; return; }
    busy = true; error = null; result = null;
    ctrl = new AbortController();
    const fixed: Record<string, unknown> = {};
    for (const i of app.inputs) if (!(i.title && parameters[i.title])) fixed[i.title ?? i.key] = app.inputValues[i.key];
    try {
      result = await api.optimize({
        source: app.source, symbol: app.symbol.id, timeframe: app.tf,
        from: app.firstBar ?? undefined, parameters, fixedInputs: fixed, properties: app.propValues,
        metric, maxRuns, minTrades, validationSplit: validation || undefined,
      }, ctrl.signal);
      if (result.firstError && !result.best) error = result.firstError;
    } catch (e: any) { if (e.name !== 'AbortError') error = e.message; }
    busy = false;
  }

  function apply(inputs: Record<string, unknown>) {
    controller.setInputs(inputs);
    toast('Applied to the chart');
  }

  const METRICS = [['netProfit', 'Net profit'], ['profitFactor', 'Profit factor'], ['sharpe', 'Sharpe'], ['sortino', 'Sortino'], ['calmar', 'Calmar'], ['cagr', 'CAGR'], ['winRate', 'Win rate'], ['maxDrawdownPct', 'Lowest drawdown']];
</script>

<div class="opt">
  <div class="config">
    {#if !numeric.length}
      <p class="empty">Run a strategy with numeric inputs to optimize them.</p>
    {:else}
      <div class="label">Parameters</div>
      <div class="params">
        {#each Object.entries(specs) as [k, s] (k)}
          <div class="p" class:off={!s.on}>
            <label class="chk"><input type="checkbox" bind:checked={s.on} /><span>{k}</span></label>
            <input class="field num" type="number" bind:value={s.min} title="Min" />
            <input class="field num" type="number" bind:value={s.max} title="Max" />
            <input class="field num" type="number" bind:value={s.step} title="Step" />
          </div>
        {/each}
      </div>
      <div class="row">
        <label><span class="label">Optimize for</span>
          <select class="field" bind:value={metric}>{#each METRICS as [v, l]}<option value={v}>{l}</option>{/each}</select></label>
        <label><span class="label">Max runs</span><input class="field num" type="number" min="1" max="200" bind:value={maxRuns} /></label>
        <label><span class="label">Min trades</span><input class="field num" type="number" min="0" bind:value={minTrades} /></label>
        <label><span class="label">Out of sample</span>
          <select class="field" bind:value={validation}><option value={0}>Off</option><option value={0.2}>Last 20%</option><option value={0.3}>Last 30%</option><option value={0.4}>Last 40%</option></select></label>
      </div>
      <div class="go">
        <span class="faint">{combos.toLocaleString()} combinations{combos > maxRuns ? ` · ${maxRuns} random samples` : ''} · runs on the server</span>
        <button class="btn primary" onclick={run} disabled={busy}>
          {#if busy}<LoaderCircle size={15} class="spin" />Optimizing{:else}<WandSparkles size={15} />Optimize{/if}
        </button>
      </div>
      {#if error}<div class="err" transition:slide>{error}</div>{/if}
    {/if}
  </div>

  <div class="results">
    {#if result?.best}
      <div class="best" in:fade>
        <div>
          <div class="label">Best · {result.combinationsRun} runs in {(result.ms / 1000).toFixed(1)} s{result.timedOut ? ' · time limit reached' : ''}</div>
          <div class="vals">{#each Object.entries(result.best.inputs) as [k, v]}<span><span class="faint">{k}</span> {v}</span>{/each}</div>
          {#if result.validation?.summary}
            <div class="val-row">
              <span class="faint">Out of sample:</span>
              <span class={tone(result.validation.summary.netProfit)}>{pct(result.validation.summary.netProfitPct, 1, true)}</span>
              <span class="faint">· PF {num(result.validation.summary.profitFactor, 2)} · DD {pct(result.validation.summary.maxDrawdownPct, 1)} · {result.validation.summary.totalTrades} trades</span>
            </div>
          {/if}
        </div>
        <button class="btn primary" onclick={() => apply(result.best.inputs)}><Check size={15} />Apply</button>
      </div>
      <div class="scroll">
        <table>
          <thead><tr><th>Inputs</th><th class="r">Net profit</th><th class="r">PF</th><th class="r">Win %</th><th class="r">Max DD</th><th class="r">Sharpe</th><th class="r">Trades</th><th></th></tr></thead>
          <tbody>
            {#each result.top as r}
              {#if r.summary}
                <tr>
                  <td class="mono">{Object.entries(r.inputs).map(([k, v]) => `${k} ${v}`).join(' · ')}</td>
                  <td class="r num {tone(r.summary.netProfit)}">{signedMoney(r.summary.netProfit, 0)}</td>
                  <td class="r num">{num(r.summary.profitFactor, 2)}</td>
                  <td class="r num">{pct(r.summary.winRatePct, 1)}</td>
                  <td class="r num">{pct(r.summary.maxDrawdownPct, 1)}</td>
                  <td class="r num">{num(r.summary.sharpe, 2)}</td>
                  <td class="r num">{r.summary.totalTrades}</td>
                  <td class="r"><button class="btn ghost sm" onclick={() => apply(r.inputs)}>Apply</button></td>
                </tr>
              {/if}
            {/each}
          </tbody>
        </table>
      </div>
    {:else if busy}
      <div class="wait"><LoaderCircle size={22} class="spin" /><span>Testing combinations on full history</span></div>
    {:else}
      <div class="wait faint">Results appear here, ranked by the selected metric.</div>
    {/if}
  </div>
</div>

<style>
  .opt { display: grid; grid-template-columns: 380px 1fr; gap: 16px; height: 100%; min-height: 0; }
  .config { overflow: auto; display: flex; flex-direction: column; gap: 10px; }
  .params { display: flex; flex-direction: column; gap: 6px; }
  .p { display: grid; grid-template-columns: 1fr 70px 70px 60px; gap: 6px; align-items: center; transition: opacity .2s; }
  .p.off .field { opacity: .4; }
  .chk { display: flex; gap: 8px; align-items: center; font-weight: 550; min-width: 0; }
  .chk span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chk input { accent-color: var(--accent); }
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .row label { display: flex; flex-direction: column; gap: 4px; }
  .go { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 11.5px; }
  .err { padding: 10px 12px; border-radius: 10px; background: var(--down-soft); color: var(--down); font-size: 12px; }
  .results { min-height: 0; display: flex; flex-direction: column; gap: 10px; }
  .best { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 14px; border-radius: 14px; background: var(--accent-soft); }
  .vals { display: flex; flex-wrap: wrap; gap: 12px; font-weight: 650; font-size: 14px; margin-top: 4px; }
  .val-row { font-size: 12px; margin-top: 4px; display: flex; gap: 6px; flex-wrap: wrap; }
  .scroll { overflow: auto; flex: 1; min-height: 0; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; font-size: 11px; font-weight: 600; color: var(--text-3); text-transform: uppercase; letter-spacing: .05em; padding: 6px 8px; position: sticky; top: 0; background: var(--surface-solid); }
  td { padding: 6px 8px; border-top: 1px solid var(--hairline); }
  .r { text-align: right; }
  .mono { font-family: var(--mono); font-size: 11.5px; }
  .sm { height: 24px; font-size: 11.5px; }
  .wait { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; height: 100%; color: var(--text-2); }
  .empty { color: var(--text-3); }
  .opt :global(.spin) { animation: spin .9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (max-width: 1000px) { .opt { grid-template-columns: 1fr; overflow: auto; } }
</style>
