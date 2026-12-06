<script lang="ts">
  import { slide } from 'svelte/transition';
  import { glass } from '../lib/glass.ts';
  import Play from '@lucide/svelte/icons/play';
  import Save from '@lucide/svelte/icons/save';
  import Plus from '@lucide/svelte/icons/plus';
  import Trash from '@lucide/svelte/icons/trash';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import CircleX from '@lucide/svelte/icons/circle-x';
  import FileCode from '@lucide/svelte/icons/file-code';
  import ChartCandlestick from '@lucide/svelte/icons/chart-candlestick';
  import Download from '@lucide/svelte/icons/download';
  import { app, persist, toast, type SavedScript } from '../lib/state.svelte.ts';
  import { controller } from '../lib/chart/controller.ts';
  import { EXAMPLES } from '../../../shared/examples.ts';
  import Editor from './Editor.svelte';
  import Segmented from './Segmented.svelte';
  import Settings from './Settings.svelte';
  import TradePanel from './TradePanel.svelte';
  import Rocket from '@lucide/svelte/icons/rocket';
  import { acc } from '../lib/accounts.svelte.ts';

  let { onrun }: { onrun: () => void } = $props();

  const scriptName = $derived(/(?:strategy|indicator)\(\s*(?:title\s*=\s*)?["']([^"']+)/.exec(app.source)?.[1] ?? 'Untitled');
  const isStrategy = $derived(/^\s*strategy\s*\(/m.test(app.source));

  function saveScript() {
    const now = Date.now();
    const existing = app.saved.find((s) => s.id === app.scriptId);
    if (existing) { existing.source = app.source; existing.name = scriptName; existing.updated = now; }
    else {
      const s: SavedScript = { id: crypto.randomUUID(), name: scriptName, source: app.source, updated: now };
      app.saved = [s, ...app.saved];
      app.scriptId = s.id;
    }
    persist();
    toast(`Saved “${scriptName}”`);
  }

  function open(source: string, id: string | null = null) {
    app.source = source;
    app.scriptId = id;
    app.panel = 'editor';
    persist();
    onrun();
  }

  function remove(id: string) {
    app.saved = app.saved.filter((s) => s.id !== id);
    if (app.scriptId === id) app.scriptId = null;
    persist();
  }

  async function addToChart(source: string, name: string) {
    const r = await controller.addIndicator(source);
    if (r && !r.ok) toast(r.error?.message ?? 'Could not add indicator', 'down');
    else toast(`Added “${name}” to the chart`);
  }

  function exportScript() {
    const blob = new Blob([app.source], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${scriptName.replace(/[^\w-]+/g, '_')}.pine`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
</script>

<aside class="panel glass" class:mobile={app.mobile} transition:glass={app.mobile ? { y: 14, duration: 300 } : { x: 40, duration: 380 }}>
  {#if !app.mobile}
    <div class="head">
      <Segmented size="sm" options={[{ value: 'editor', label: 'Editor' }, { value: 'trade', label: 'Trade' }, { value: 'library', label: 'Library' }, { value: 'settings', label: 'Settings' }]} value={app.panel} onchange={(v) => (app.panel = v as any)} />
    </div>
  {:else if app.panel !== 'trade'}
    <div class="head">
      <Segmented options={[{ value: 'editor', label: 'Editor' }, { value: 'library', label: 'Library' }, { value: 'settings', label: 'Settings' }]} value={app.panel} onchange={(v) => (app.panel = v as any)} />
    </div>
  {/if}

  {#if app.panel === 'editor'}
    <div class="toolbar">
      <div class="title">
        <FileCode size={15} />
        <span>{scriptName}</span>
        <span class="kind">{isStrategy ? 'Strategy' : 'Indicator'}</span>
      </div>
      <div class="tools">
        <button class="btn icon ghost" title="Download .pine" onclick={exportScript}><Download size={15} /></button>
        <button class="btn icon ghost" title="Save to library" onclick={saveScript}><Save size={15} /></button>
        {#if isStrategy}<button class="btn icon ghost" title="Deploy to a demo account (forward test)" onclick={() => (acc.deployOpen = true)}><Rocket size={15} /></button>{/if}
        <button class="btn primary run" onclick={onrun} disabled={app.running} title="Run on chart (⌘↵)">
          {#if app.running}<LoaderCircle size={15} class="spin" />{:else}<Play size={14} fill="currentColor" />{/if}
          <span>{app.running ? 'Running' : 'Run'}</span>
        </button>
      </div>
    </div>
    <div class="code">
      <Editor value={app.source} onchange={(v) => { app.source = v; persist(); }} onrun={onrun} />
    </div>
    {#if app.error}
      <div class="err" transition:slide={{ duration: 240 }}>
        <CircleX size={15} />
        <span>{app.error}</span>
      </div>
    {/if}
    <div class="hint faint">{app.mobile ? 'Pine Script v6 · runs on your device' : 'Pine Script v6 · ⌘↵ to run · runs in your browser'}</div>
  {:else if app.panel === 'library'}
    <div class="lib">
      {#if app.saved.length}
        <div class="label sec">Your scripts</div>
        {#each app.saved as s (s.id)}
          <div class="item" transition:slide={{ duration: 200 }}>
            <button class="it-main" onclick={() => open(s.source, s.id)}>
              <span class="it-name">{s.name}</span>
              <span class="it-desc faint">Edited {new Date(s.updated).toLocaleDateString()}</span>
            </button>
            <button class="btn icon ghost" title="Delete" onclick={() => remove(s.id)}><Trash size={14} /></button>
          </div>
        {/each}
      {/if}
      <div class="label sec">Examples</div>
      {#each EXAMPLES as ex (ex.id)}
        <div class="item">
          <button class="it-main" onclick={() => open(ex.source)}>
            <span class="it-name">{ex.name} <span class="kind">{ex.kind === 'strategy' ? 'Strategy' : 'Indicator'}</span></span>
            <span class="it-desc">{ex.description}</span>
          </button>
          {#if ex.kind === 'indicator'}
            <button class="btn icon ghost" title="Add to chart" onclick={() => addToChart(ex.source, ex.name)}><ChartCandlestick size={15} /></button>
          {/if}
        </div>
      {/each}
      <button class="btn new" onclick={() => open('//@version=6\nstrategy("My Strategy", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=100)\n\n')}><Plus size={15} />New strategy</button>
    </div>
  {:else if app.panel === 'trade'}
    <TradePanel />
  {:else}
    <Settings />
  {/if}
</aside>

<style>
  .panel { width: 440px; flex: none; display: flex; flex-direction: column; border-left: 1px solid var(--hairline); min-height: 0; }
  .head { padding: 10px 12px 8px; display: flex; }
  .head :global(.seg) { width: 100%; }
  .head :global(.seg button) { flex: 1; }
  .toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 12px 8px; }
  .title { display: flex; align-items: center; gap: 7px; min-width: 0; color: var(--text-2); }
  .title span:nth-child(2) { color: var(--text); font-weight: 620; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .kind { font-size: 10px; font-weight: 650; padding: 2px 6px; border-radius: 6px; background: var(--surface-3); color: var(--text-2); letter-spacing: .02em; }
  .tools { display: flex; gap: 2px; align-items: center; }
  .run { min-width: 82px; margin-left: 4px; }
  .run :global(.spin) { animation: spin 0.9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .code { flex: 1; min-height: 0; border-top: 1px solid var(--hairline); border-bottom: 1px solid var(--hairline); background: color-mix(in srgb, var(--bg) 40%, transparent); }
  .err { display: flex; gap: 8px; align-items: flex-start; margin: 10px 12px 0; padding: 10px 12px; border-radius: 12px; background: var(--down-soft); color: var(--down); font-size: 12px; line-height: 1.4; }
  .err :global(svg) { flex: none; margin-top: 1px; }
  .err span { word-break: break-word; }
  .hint { font-size: 11px; padding: 9px 14px 11px; }
  .lib { overflow: auto; padding: 4px 8px 16px; display: flex; flex-direction: column; gap: 2px; }
  .sec { padding: 12px 8px 6px; }
  .item { display: flex; align-items: center; gap: 4px; border-radius: 12px; transition: background .15s; padding-right: 6px; }
  .item:hover { background: var(--surface-2); }
  .it-main { flex: 1; text-align: left; padding: 10px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .it-name { font-weight: 620; display: flex; gap: 6px; align-items: center; }
  .it-desc { font-size: 12px; color: var(--text-2); }
  .new { margin: 12px 8px 0; }
  .panel.mobile { position: absolute; inset: 0; width: 100%; z-index: 30; border-left: 0; background: var(--bg); backdrop-filter: none; box-shadow: none; }
  .mobile .head { padding: 12px 12px 8px; }
  .mobile .head :global(.seg button) { height: 32px; font-size: 13px; }
  .mobile .toolbar { padding: 2px 12px 10px; }
  .mobile .run { height: 34px; min-width: 92px; }
  .mobile .it-main { padding: 12px 10px; }
  .mobile :global(.trade) { padding-top: 12px; }
  @media (max-width: 1000px) { .panel:not(.mobile) { background: var(--surface-solid); position: absolute; right: 0; top: 0; bottom: 0; z-index: 30; box-shadow: var(--shadow-pop); width: min(440px, 100vw); } }
</style>
