<script lang="ts">
  import Search from '@lucide/svelte/icons/search';
  import Plus from '@lucide/svelte/icons/plus';
  import Check from '@lucide/svelte/icons/check';
  import Eye from '@lucide/svelte/icons/eye';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import X from '@lucide/svelte/icons/x';
  import FileCode from '@lucide/svelte/icons/file-code';
  import { app, toast, persist, showPanel, go } from '../lib/state.svelte.ts';
  import { controller } from '../lib/chart/controller.ts';
  import { EXAMPLES } from '../../../shared/examples.ts';
  import Modal from './Modal.svelte';
  import Segmented from './Segmented.svelte';

  let { open = $bindable(false) }: { open: boolean } = $props();
  let q = $state('');
  let tab = $state<'all' | 'drawings' | 'active'>('all');
  let catalog = $state<any[]>([]);
  let active = $state<any[]>([]);
  let input: HTMLInputElement | undefined = $state();

  const DRAWINGS: [string, string, string][] = [
    ['fibretracement', 'Fib Retracement', 'Fibonacci'], ['fibextension', 'Fib Extension', 'Fibonacci'], ['fibextensiontrend', 'Trend-Based Fib Extension', 'Fibonacci'],
    ['fibfan', 'Fib Fan', 'Fibonacci'], ['fibtimezones', 'Fib Time Zones', 'Fibonacci'], ['fibchannel', 'Fib Channel', 'Fibonacci'], ['fibspeedfan', 'Fib Speed Resistance Fan', 'Fibonacci'],
    ['fibcircles', 'Fib Circles', 'Fibonacci'], ['fibarcs', 'Fib Speed Resistance Arcs', 'Fibonacci'], ['fibwedge', 'Fib Wedge', 'Fibonacci'], ['fibspiral', 'Fib Spiral', 'Fibonacci'], ['trendfibtime', 'Trend-Based Fib Time', 'Fibonacci'],
    ['trendline', 'Trend Line', 'Lines'], ['hline', 'Horizontal Line', 'Lines'], ['ray', 'Ray', 'Lines'], ['hray', 'Horizontal Ray', 'Lines'], ['vline', 'Vertical Line', 'Lines'], ['extendedline', 'Extended Line', 'Lines'], ['infoline', 'Info Line', 'Lines'],
    ['box', 'Rectangle', 'Shapes'], ['gartley', 'Gartley Pattern', 'Patterns'], ['orderblock', 'Order Block', 'Price action'],
  ];

  $effect(() => {
    if (!open) return;
    controller.nativeCatalog().then((c) => (catalog = c));
    active = controller.activeIndicators();
    queueMicrotask(() => input?.focus());
  });

  const label = (i: any) => i.title ?? i.label ?? i.name ?? i.type;
  const nq = $derived(q.trim().toLowerCase());
  const natives = $derived(catalog.filter((i) => !nq || `${label(i)} ${i.type} ${i.category ?? ''} ${i.description ?? ''}`.toLowerCase().includes(nq)));
  const pine = $derived(EXAMPLES.filter((e) => e.kind === 'indicator' && (!nq || `${e.name} ${e.description}`.toLowerCase().includes(nq))));
  const draws = $derived(DRAWINGS.filter(([t, n, g]) => !nq || `${t} ${n} ${g}`.toLowerCase().includes(nq)));

  function addNative(i: any) {
    controller.addNative(i.type);
    if (app.mobile) go('chart');
    toast(`Added ${label(i)}`);
    active = controller.activeIndicators();
  }
  async function addPine(source: string, name: string) {
    const r = await controller.addIndicator(source);
    if (app.mobile) go('chart');
    if (r && !r.ok) toast(r.error?.message ?? 'Could not add', 'down'); else toast(`Added ${name}`);
    active = controller.activeIndicators();
  }
  function draw(type: string, name: string) {
    controller.setDrawingTool(type);
    open = false;
    if (app.mobile) go('chart');
    toast(`${name}: ${app.mobile ? 'tap' : 'click'} on the chart to place it`);
  }
  function edit(source: string) { app.source = source; showPanel('editor'); persist(); open = false; }
</script>

<Modal bind:open title="Indicators & tools" width={680}>
  <div class="search">
    <Search size={16} />
    <input bind:this={input} bind:value={q} placeholder="Search RSI, Ichimoku, Fibonacci, VWAP…" />
  </div>
  <div class="tabs"><Segmented size="sm" options={[{ value: 'all', label: 'Indicators' }, { value: 'drawings', label: 'Drawing tools' }, { value: 'active', label: `On chart (${active.length})` }]} value={tab} onchange={(v) => (tab = v as any)} /></div>

  <div class="list">
    {#if tab === 'all'}
      {#if pine.length}<div class="label sec">Pine scripts</div>{/if}
      {#each pine as e (e.id)}
        <div class="row">
          <button class="main" onclick={() => addPine(e.source, e.name)}><span class="nm">{e.name}</span><span class="ds">{e.description}</span></button>
          <button class="btn icon ghost" title="Open in editor" onclick={() => edit(e.source)}><FileCode size={15} /></button>
          <button class="btn icon ghost" title="Add to chart" onclick={() => addPine(e.source, e.name)}><Plus size={15} /></button>
        </div>
      {/each}
      <div class="label sec">Built-in · {natives.length}</div>
      {#each natives as i (i.type)}
        <div class="row">
          <button class="main" onclick={() => addNative(i)} disabled={i.supported === false}>
            <span class="nm">{label(i)}{#if i.present || i.count}<span class="on"><Check size={12} /></span>{/if}</span>
            {#if i.description || i.category}<span class="ds">{i.description ?? i.category}</span>{/if}
          </button>
          <button class="btn icon ghost" title="Add" onclick={() => addNative(i)} disabled={i.supported === false}><Plus size={15} /></button>
        </div>
      {:else}
        <p class="faint pad">{catalog.length ? 'No matches' : 'Loading catalogue'}</p>
      {/each}
    {:else if tab === 'drawings'}
      <p class="faint pad small">All tools are also in the toolbar on the left of the chart, with magnet, measure, templates, undo and multi-select. Drawings are saved per symbol in this browser.</p>
      {#each draws as [t, n, g] (t)}
        <div class="row"><button class="main" onclick={() => draw(t, n)}><span class="nm">{n}</span><span class="ds">{g}</span></button><button class="btn icon ghost" onclick={() => draw(t, n)}><Plus size={15} /></button></div>
      {/each}
    {:else}
      {#each active as h (h.id)}
        <div class="row">
          <span class="main static"><span class="nm">{h.title ?? h.nativeType ?? h.id}</span><span class="ds">{h.nativeType ? 'Built-in' : 'Pine script'}{h.id === 'hs-main' ? ' · editor script' : ''}</span></span>
          <button class="btn icon ghost" title={h.visible ? 'Hide' : 'Show'} onclick={() => { h.setVisible(!h.visible); active = controller.activeIndicators(); }}>{#if h.visible}<Eye size={15} />{:else}<EyeOff size={15} />{/if}</button>
          <button class="btn icon ghost" title="Remove" onclick={() => { if (h.id === 'hs-main') controller.removeScript(); else h.remove(); active = controller.activeIndicators(); }}><X size={15} /></button>
        </div>
      {:else}
        <p class="faint pad">Nothing on the chart yet.</p>
      {/each}
    {/if}
  </div>
</Modal>

<style>
  .search { display: flex; align-items: center; gap: 10px; padding: 0 12px; height: 40px; border-radius: 12px; background: var(--surface-2); color: var(--text-3); }
  .search input { flex: 1; border: 0; background: none; outline: none; font-size: 14px; color: var(--text); }
  .tabs { margin: 12px 0 6px; }
  .list { display: flex; flex-direction: column; gap: 2px; max-height: 56vh; overflow: auto; }
  .sec { padding: 12px 6px 4px; }
  .row { display: flex; align-items: center; gap: 2px; border-radius: 11px; padding-right: 4px; transition: background .15s; }
  .row:hover { background: var(--surface-2); }
  .main { flex: 1; display: flex; flex-direction: column; text-align: left; padding: 8px 10px; min-width: 0; }
  .main.static { cursor: default; }
  .nm { font-weight: 600; display: flex; align-items: center; gap: 6px; }
  .on { color: var(--up); display: inline-flex; }
  .ds { font-size: 11.5px; color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pad { padding: 10px 8px; margin: 0; }
  .small { font-size: 12px; }
</style>
