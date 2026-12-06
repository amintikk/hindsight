<script lang="ts">
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import { app, type InputSchema } from '../lib/state.svelte.ts';
  import { controller } from '../lib/chart/controller.ts';

  const SOURCES = ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'volume'];
  const PROP_ORDER = ['initial_capital', 'currency', 'default_qty_type', 'default_qty_value', 'pyramiding', 'commission_type', 'commission_value', 'slippage', 'margin_long', 'margin_short', 'process_orders_on_close', 'close_entries_rule', 'calc_on_every_tick', 'use_bar_magnifier', 'risk_free_rate'];
  const PROP_LABEL: Record<string, string> = {
    initial_capital: 'Initial capital', currency: 'Currency', default_qty_type: 'Order size type', default_qty_value: 'Order size',
    pyramiding: 'Pyramiding', commission_type: 'Commission type', commission_value: 'Commission', slippage: 'Slippage (ticks)',
    margin_long: 'Margin long %', margin_short: 'Margin short %', process_orders_on_close: 'Fill orders on bar close',
    close_entries_rule: 'Close entries rule', calc_on_every_tick: 'Recalculate on every tick', use_bar_magnifier: 'Bar magnifier', risk_free_rate: 'Risk-free rate %',
  };

  const props = $derived(app.props.filter((p) => PROP_ORDER.includes(p.key)).sort((a, b) => PROP_ORDER.indexOf(a.key) - PROP_ORDER.indexOf(b.key)));
  const groups = $derived.by(() => {
    const m = new Map<string, InputSchema[]>();
    for (const i of app.inputs) { const g = i.group ?? ''; if (!m.has(g)) m.set(g, []); m.get(g)!.push(i); }
    return [...m.entries()];
  });

  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  function debounced(key: string, fn: () => void, ms = 450) { clearTimeout(timers.get(key)); timers.set(key, setTimeout(fn, ms)); }

  function setInput(i: InputSchema, raw: unknown) {
    let v: unknown = raw;
    if (i.type === 'int') v = Math.round(Number(raw));
    else if (i.type === 'float' || i.type === 'price') v = Number(raw);
    if ((i.type === 'int' || i.type === 'float') && !Number.isFinite(v as number)) return;
    debounced('i' + i.key, () => controller.setInput(i.key, v));
  }
  function setProp(p: InputSchema, raw: unknown) {
    let v: unknown = raw;
    if (p.type === 'int' || p.type === 'float') { v = Number(raw); if (!Number.isFinite(v as number)) return; }
    debounced('p' + p.key, () => controller.setProp(p.key, v));
  }
  function reset() {
    const vals: Record<string, unknown> = {};
    for (const i of app.inputs) vals[i.key] = i.defval;
    controller.setInputs(vals);
  }
  const optionList = (x: InputSchema) => (x.options as unknown[] | undefined)?.map((o: any) => (typeof o === 'object' && o !== null ? (o.value ?? o.title ?? String(o)) : o));
</script>

<div class="settings">
  {#if !app.inputs.length && !app.props.length}
    <p class="empty">Run a script to edit its inputs and strategy properties here.</p>
  {/if}

  {#if app.inputs.length}
    <div class="sec-head">
      <span class="label">Inputs</span>
      <button class="btn ghost reset" onclick={reset} title="Reset to defaults"><RotateCcw size={13} />Reset</button>
    </div>
    {#each groups as [g, items]}
      {#if g}<div class="group">{g}</div>{/if}
      <div class="card">
        {#each items as i (i.key)}
          {@render field(i, app.inputValues[i.key], (v) => setInput(i, v))}
        {/each}
      </div>
    {/each}
  {/if}

  {#if props.length}
    <div class="sec-head"><span class="label">Strategy properties</span></div>
    <div class="card">
      {#each props as p (p.key)}
        {@render field({ ...p, title: PROP_LABEL[p.key] ?? p.key }, app.propValues[p.key], (v) => setProp(p, v))}
      {/each}
    </div>
    <p class="note faint">Properties override the values in strategy(). Orders fill on the next bar open, like TradingView.</p>
  {/if}
</div>

{#snippet field(i: InputSchema, value: unknown, set: (v: unknown) => void)}
  <label class="row" title={i.tooltip ?? ''}>
    <span class="name">{i.title ?? i.key}</span>
    {#if i.type === 'bool'}
      <span class="switch">
        <input type="checkbox" checked={!!value} onchange={(e) => set(e.currentTarget.checked)} />
        <span class="track"><span class="thumb"></span></span>
      </span>
    {:else if i.type === 'source'}
      <select class="field ctl" value={String(value ?? i.defval)} onchange={(e) => set(e.currentTarget.value)}>
        {#each SOURCES as s}<option value={s}>{s}</option>{/each}
      </select>
    {:else if optionList(i)?.length}
      <select class="field ctl" value={String(value ?? i.defval)} onchange={(e) => set(e.currentTarget.value)}>
        {#each optionList(i)! as o}<option value={String(o)}>{String(o).replace(/^strategy\.|^commission\./, '').replaceAll('_', ' ')}</option>{/each}
      </select>
    {:else if i.type === 'int' || i.type === 'float' || i.type === 'price'}
      <input class="field ctl num" type="number" value={value as number} min={i.min} max={i.max} step={i.step ?? (i.type === 'int' ? 1 : 'any')} oninput={(e) => set(e.currentTarget.value)} />
    {:else if i.type === 'color'}
      <input class="color" type="color" value={String(value ?? '#0a84ff').slice(0, 7)} onchange={(e) => set(e.currentTarget.value)} />
    {:else}
      <input class="field ctl" type="text" value={String(value ?? '')} onchange={(e) => set(e.currentTarget.value)} />
    {/if}
  </label>
{/snippet}

<style>
  .settings { overflow: auto; padding: 4px 12px 20px; }
  .empty { color: var(--text-3); text-align: center; padding: 40px 20px; }
  .sec-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 4px 8px; }
  .reset { height: 24px; font-size: 11.5px; color: var(--text-2); }
  .group { font-size: 12px; font-weight: 620; color: var(--text-2); padding: 8px 4px 6px; }
  .card { background: var(--surface-2); border-radius: 14px; padding: 4px 0; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 7px 12px; min-height: 42px; }
  .row + .row { border-top: 1px solid var(--hairline); }
  .name { color: var(--text); font-weight: 500; }
  .ctl { width: 150px; flex: none; text-align: right; }
  select.ctl { text-align: left; }
  .color { width: 34px; height: 26px; border: 0; background: none; padding: 0; }
  .switch { position: relative; width: 42px; height: 26px; flex: none; }
  .switch input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; z-index: 1; }
  .track { position: absolute; inset: 0; border-radius: 13px; background: var(--surface-3); transition: background .25s var(--ease); }
  .thumb { position: absolute; top: 2px; left: 2px; width: 22px; height: 22px; border-radius: 50%; background: #fff; box-shadow: 0 2px 6px rgba(0,0,0,.25); transition: transform .32s var(--spring); }
  .switch input:checked + .track { background: var(--up); }
  .switch input:checked + .track .thumb { transform: translateX(16px); }
  .note { font-size: 11.5px; padding: 8px 4px; }
</style>
