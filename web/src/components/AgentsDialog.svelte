<script lang="ts">
  import Copy from '@lucide/svelte/icons/copy';
  import Check from '@lucide/svelte/icons/check';
  import Plug from '@lucide/svelte/icons/plug';
  import Terminal from '@lucide/svelte/icons/terminal';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import { app } from '../lib/state.svelte.ts';
  import Modal from './Modal.svelte';
  import Segmented from './Segmented.svelte';

  const origin = typeof location !== 'undefined' && !location.hostname.match(/^(localhost|127\.)/) ? location.origin : 'https://hindsight.aminox.dev';
  const mcp = `${origin}/mcp`;
  let client = $state('claude');
  let copied = $state<string | null>(null);

  const snippets: Record<string, { label: string; code: string; note: string }> = {
    claude: { label: 'Claude Code', code: `claude mcp add --transport http hindsight ${mcp}`, note: 'Run once in your terminal. Then ask: “Backtest an EMA cross on SOL 4h since listing”.' },
    desktop: { label: 'Claude apps', code: mcp, note: 'Settings → Connectors → Add custom connector, paste this URL. No authentication needed.' },
    codex: { label: 'Codex', code: `[mcp_servers.hindsight]\nurl = "${mcp}"`, note: 'Add to ~/.codex/config.toml.' },
    json: { label: 'Cursor / JSON', code: JSON.stringify({ mcpServers: { hindsight: { url: mcp } } }, null, 2), note: 'For clients configured with an mcpServers JSON file (Cursor, Windsurf, VS Code).' },
    rest: { label: 'REST', code: `curl -s ${origin}/api/v1/backtest \\\n  -H 'content-type: application/json' \\\n  -d '{"symbol":"BINANCE:BTCUSDT","timeframe":"1D","source":"//@version=6\\nstrategy(\\"x\\")\\nif ta.crossover(close, ta.sma(close, 50))\\n    strategy.entry(\\"L\\", strategy.long)\\nif ta.crossunder(close, ta.sma(close, 50))\\n    strategy.close(\\"L\\")"}'`, note: 'OpenAPI spec at /api/v1/openapi.json.' },
  };

  async function copy(text: string, id: string) {
    await navigator.clipboard.writeText(text);
    copied = id;
    setTimeout(() => (copied = null), 1600);
  }

  const tools = [
    ['search_symbols', 'Find any of 2,700+ markets by ticker or coin name'],
    ['get_candles', 'Real OHLCV history, paginated, from the first bar'],
    ['validate_pine', 'Syntax check and list inputs and properties'],
    ['run_backtest', 'Full TradingView-style strategy report'],
    ['run_indicator', 'Plot values of any Pine indicator'],
    ['optimize_strategy', 'Grid or random search with out-of-sample check'],
    ['list_examples', 'Ready-made strategies to start from'],
    ['create_workspace', 'Private key for demo accounts (same key as the web)'],
    ['create_demo_account', 'Manual paper trading or a forward-tested strategy'],
    ['place_order', 'Market, limit and stop orders with TP/SL and real costs'],
    ['get_demo_account', 'Equity, positions, open orders; also history and reports'],
  ];
</script>

<Modal bind:open={app.agentsOpen} title="Connect AI agents" width={640}>
  <p class="lead">Hindsight speaks the <b>Model Context Protocol</b>. Any agent can search markets, pull history, backtest and optimize Pine strategies with no account or key.</p>

  <div class="url">
    <Plug size={16} />
    <code>{mcp}</code>
    <button class="btn icon ghost" onclick={() => copy(mcp, 'url')} title="Copy">{#if copied === 'url'}<Check size={15} />{:else}<Copy size={15} />{/if}</button>
  </div>

  <div class="tabs">
    <Segmented size="sm" options={Object.entries(snippets).map(([value, s]) => ({ value, label: s.label }))} value={client} onchange={(v) => (client = v)} />
  </div>
  <div class="code">
    <pre>{snippets[client].code}</pre>
    <button class="btn icon ghost cp" onclick={() => copy(snippets[client].code, client)} title="Copy">{#if copied === client}<Check size={15} />{:else}<Copy size={15} />{/if}</button>
  </div>
  <p class="note faint">{snippets[client].note}</p>

  <div class="label sec">Tools</div>
  <div class="tools">
    {#each tools as [name, desc]}
      <div class="tool"><Terminal size={14} /><code>{name}</code><span class="muted">{desc}</span></div>
    {/each}
  </div>
  <div class="links">
    <a class="btn ghost" href="/llms.txt" target="_blank" rel="noopener">Agent guide (llms.txt)<ExternalLink size={13} /></a>
    <a class="btn ghost" href="/api/v1/openapi.json" target="_blank" rel="noopener">OpenAPI<ExternalLink size={13} /></a>
  </div>
</Modal>

<style>
  .lead { margin: 0 0 14px; color: var(--text-2); font-size: 13.5px; line-height: 1.55; }
  .lead b { color: var(--text); }
  .url { display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 14px; border-radius: 12px; background: var(--accent-soft); color: var(--accent); }
  .url code { flex: 1; font-family: var(--mono); font-size: 13px; color: var(--text); overflow: hidden; text-overflow: ellipsis; }
  .tabs { margin: 16px 0 8px; overflow-x: auto; }
  .code { position: relative; border-radius: 12px; background: var(--surface-2); }
  pre { margin: 0; padding: 14px 44px 14px 14px; font-family: var(--mono); font-size: 12px; line-height: 1.6; white-space: pre-wrap; word-break: break-all; }
  .cp { position: absolute; top: 6px; right: 6px; }
  .note { font-size: 12px; margin: 8px 2px 0; }
  .sec { margin: 20px 0 8px; }
  .tools { display: flex; flex-direction: column; gap: 2px; }
  .tool { display: grid; grid-template-columns: 16px 150px 1fr; gap: 8px; align-items: center; padding: 6px 2px; font-size: 12.5px; color: var(--text-3); }
  .tool code { font-family: var(--mono); color: var(--text); font-size: 12px; }
  .links { display: flex; gap: 6px; margin-top: 14px; }
  a.btn { text-decoration: none; }
  @media (max-width: 560px) { .tool { grid-template-columns: 16px 1fr; } .tool span { grid-column: 2; } }
</style>
