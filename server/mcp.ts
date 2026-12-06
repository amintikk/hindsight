import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import * as svc from './services.ts';
import { backtestCarry } from './carry.ts';
import { robustnessReport } from './robustness.ts';
import { countTrials, familyOf, workspaceOf } from './trials.ts';
import { EXAMPLES } from '../shared/examples.ts';
import { PINE_GUIDE } from './guide.ts';
import * as acct from './accounts/service.ts';

const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 1) }] });
const fail = (e: any) => ({ isError: true, content: [{ type: 'text' as const, text: String(e?.message ?? e) }] });
const wrap = <A,>(fn: (a: A) => Promise<unknown> | unknown) => async (a: A) => { try { return json(await fn(a)); } catch (e) { return fail(e); } };

const time = z.union([z.string(), z.number()]).optional();
const tf = z.string().describe(svc.TIMEFRAMES_HELP);
const symbol = z.string().describe('Symbol id like "BINANCE:BTCUSDT", "BINANCE:BTCUSDT.P" (perpetual), "BITSTAMP:BTCUSD" (BTC since 2011), "COINBASE:ETH-USD". A bare ticker defaults to Binance. Data series for request.security: "BINANCE:BTCUSDT.P_FUNDING" (funding rate in %, one bar per event; volume = summed funding of the bar) and "BINANCE:BTCUSDT.P_PREMIUM" (premium index = perp vs spot index basis, OHLC fractions).');
const source = z.string().describe('Full Pine Script v6 (or v5) source, starting with //@version=6 and an indicator() or strategy() declaration.');

export function createMcpServer(headerKey?: string) {
  const server = new McpServer(
    { name: 'hindsight', version: '1.0.0', title: 'Hindsight backtesting' },
    {
      instructions:
        'Hindsight runs Pine Script v6 strategies and indicators on real crypto history (Binance spot and perpetuals since listing, Bitstamp since 2011, Coinbase since 2015). ' +
        'Typical flow: search_symbols -> (optional) get_candles -> validate_pine -> run_backtest -> optimize_strategy -> robustness_report (score + verdict: can the result be trusted?). Send the workspace key so every variant you try is counted and the luck check gets stricter. ' +
        'Demo accounts (paper trading, manual or forward-tested strategies): create_workspace once, keep the key, then create_demo_account / place_order / get_demo_account. ' +
        'Dates are ISO 8601 or epoch ms, in UTC. Omit "from" to use the full history (timeframes >= 1h) or the latest 100k bars. ' +
        'Read the resource hindsight://guide for supported Pine features and execution model.',
    },
  );

  server.registerTool('search_symbols', {
    title: 'Search crypto symbols',
    description: 'Find tradable markets by ticker, coin name or exchange prefix ("sol", "ethereum", "COINBASE:BTC", "pepe usdt"). Results are ranked by market cap and liquidity.',
    inputSchema: { query: z.string(), limit: z.number().int().min(1).max(100).optional(), exchange: z.enum(['BINANCE', 'BINANCE_FUTURES', 'BITSTAMP', 'COINBASE']).optional(), type: z.enum(['spot', 'perpetual']).optional(), delisted: z.boolean().optional().describe('Search only delisted Binance USDⓈ-M perpetuals (status SETTLING; listedAt/delistedAt included). They can be backtested up to delistedAt, with funding, to avoid survivorship bias. Use an empty query to list them all (limit up to 100).') },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, wrap(({ query, limit, exchange, type, delisted }: any) => svc.symbols(query, limit ?? 15, exchange, type, delisted)));

  server.registerTool('get_candles', {
    title: 'Get OHLCV candles',
    description: 'Real historical OHLCV bars (UTC open times). Without "from" returns the latest "limit" bars (default 1000). With "from" (0 = first available bar) pages forward; follow "next" for more. Max 50k bars per call.',
    inputSchema: { symbol, timeframe: tf, from: time, to: time, limit: z.number().int().min(1).max(50000).optional() },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap((a: any) => svc.candles(a)));

  server.registerTool('validate_pine', {
    title: 'Validate Pine Script',
    description: 'Transpile a Pine Script without running it. Returns declaration type, inputs (with titles, defaults, min/max/step) and editable strategy properties, or the syntax error with line and column.',
    inputSchema: { source },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, wrap(({ source }: any) => svc.validate(source)));

  server.registerTool('run_backtest', {
    title: 'Backtest a Pine strategy',
    description: 'Run a strategy() script with TradingView-compatible broker emulation (orders fill on the next bar open; stops, limits, trailing, pyramiding, commission, slippage, margin). Returns net profit, drawdown, win rate, profit factor, Sharpe, Sortino, CAGR, buy & hold, long/short split. detail="full" adds the equity curve, monthly returns and every trade. On perpetuals (.P) the result adds "funding": the real Binance funding paid or received by the trades.',
    inputSchema: {
      source, symbol, timeframe: tf, from: time, to: time,
      inputs: z.record(z.string(), z.any()).optional().describe('Override input values by input title, e.g. {"Fast length": 10}.'),
      properties: z.record(z.string(), z.any()).optional().describe('Override strategy() arguments, e.g. {"initial_capital": 50000, "commission_value": 0.05, "pyramiding": 2}.'),
      detail: z.enum(['summary', 'full']).optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap((a: any) => svc.backtest(a, workspaceOf(headerKey ?? a.workspaceKey))));

  server.registerTool('backtest_matrix', {
    title: 'Robustness matrix: one strategy on many symbols, periods and cost levels',
    description: 'Runs the same strategy() on every combination of symbols x periods x costMultipliers (max 48 runs, ~85 s) and returns one row per run plus an aggregate per cost level: profitable runs, runs beating buy & hold and an exposure-matched passive benchmark, mean/median/worst return, worst drawdown, total trades. Use it for out-of-sample checks across assets, yearly/walk-forward test windows and doubled fees/slippage. Perpetual (.P) rows include real funding.',
    inputSchema: {
      source, timeframe: tf,
      symbols: z.array(z.string()).min(1).max(12).describe('Symbol ids, e.g. ["BINANCE:BTCUSDT","BINANCE:ETHUSDT"].'),
      periods: z.array(z.object({ from: time, to: time, label: z.string().optional() })).max(12).optional().describe('Test windows; defaults to one window from/to.'),
      from: time, to: time,
      inputs: z.record(z.string(), z.any()).optional(),
      properties: z.record(z.string(), z.any()).optional(),
      costMultipliers: z.array(z.number().min(0).max(10)).max(4).optional().describe('Scale commission_value and slippage, e.g. [1, 2]. Default [1].'),
      portfolio: z.boolean().optional().describe('Also combine the symbols of each period into one equal-capital portfolio (no rebalancing) and compare it with an equal-weight buy & hold of the same symbols: return, CAGR, max drawdown, Calmar, Sharpe. Use it for rotation/cross-sectional strategies where each symbol script decides whether it is in the top-k.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap((a: any) => svc.backtestMatrix(a, workspaceOf(headerKey ?? a.workspaceKey))));

  server.registerTool('robustness_report', {
    title: 'Robustness report: can this backtest be trusted?',
    description: 'Scores one strategy on one symbol/period from 0 to 100 and returns a verdict (reliable, doubtful, likely_overfit, not_profitable) with one plain sentence per reason. Eight automatic checks: results by calendar year and market regime (bull/bear/sideways), double fees + realistic slippage, nearby parameters (each numeric input x0.5/x0.8/x1.2/x1.5), the same rules on 5 other liquid markets, benchmarks (buy & hold, exposure-matched buy & hold, 3-month T-bills), profit without the top 10 % trades and without the best month, a development/reserve split, and the deflated Sharpe ratio given how many variants were tried. Pass trials (or use a workspace key, which counts every backtest/optimizer variant of the same strategy title) so the score gets stricter the more you search. ~25 runs, up to ~85 s. Use it before trusting any result.',
    inputSchema: {
      source, symbol, timeframe: tf, from: time, to: time,
      inputs: z.record(z.string(), z.any()).optional(),
      properties: z.record(z.string(), z.any()).optional(),
      trials: z.number().int().min(1).max(100000).optional().describe('How many variants of this idea you have tried so far (parameter sets, rule changes, symbols). Taken as max(trials, variants counted for the workspace).'),
      holdoutPct: z.number().min(10).max(50).optional().describe('Last part of the period kept as the reserve, in % (default 30).'),
      compareSymbols: z.array(z.string()).max(8).optional().describe('Markets for the "same rules elsewhere" check; default 5 large liquid markets of the same type (spot or perpetual).'),
      workspaceKey: z.string().optional().describe('Workspace key, if the MCP connection does not send X-Workspace-Key.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap((a: any) => robustnessReport(a, workspaceOf(headerKey ?? a.workspaceKey))));

  server.registerTool('count_trials', {
    title: 'How many variants of a strategy were tried',
    description: 'Distinct variants (code, inputs, properties, symbol, timeframe) of this strategy() title that this workspace has backtested or optimized. The robustness report deflates the Sharpe ratio by this number.',
    inputSchema: { source, workspaceKey: z.string().optional() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, wrap(({ source, workspaceKey }: any) => { const ws = workspaceOf(headerKey ?? workspaceKey); return { family: familyOf(source), count: countTrials(ws, source), counting: !!ws }; }));

  server.registerTool('backtest_carry', {
    title: 'Funding carry: long spot + short perpetual (delta-neutral)',
    description: 'Simulates the cash-and-carry trade on real Binance data, hour by hour: buy the spot and short the same quantity of the USDⓈ-M perpetual when the recent average funding is high, collect every funding payment, unwind when it fades. Fees on all 4 legs, slippage, perp margin from leverage. Returns per pair x rule x period x cost level: return, CAGR, max drawdown, Sharpe, Calmar, funding income vs basis P&L vs costs, time in market, yearly returns and the worst perp loss vs margin (isolated-margin liquidation risk), plus an equal-capital portfolio across pairs. Up to 12 pairs, 8 rules, 6 periods, 3 cost levels.',
    inputSchema: {
      pairs: z.array(z.string()).min(1).max(12).describe('Coins with both a Binance spot and a USDⓈ-M perpetual market, e.g. ["BTCUSDT","ETHUSDT","SOLUSDT"].'),
      periods: z.array(z.object({ from: time, to: time, label: z.string().optional() })).max(6).optional(),
      from: time, to: time,
      rules: z.array(z.object({
        label: z.string().optional(),
        lookbackEvents: z.number().int().min(1).max(500).optional().describe('Funding events averaged for the signal (3 per day on 8h perps). Default 9.'),
        entryPct: z.number().optional().describe('Enter when the average funding per event (%) >= this. 0.01 = the baseline rate, about 11 % a year. Default 0.01.'),
        exitPct: z.number().optional().describe('Exit when the average funding per event (%) <= this. Default 0.'),
        minHoldHours: z.number().min(0).optional().describe('Minimum holding time before exiting. Default 0.'),
      })).max(8).optional().describe('Entry/exit rule sets to compare in one call. Use entryPct -1 and exitPct -1 for an always-on carry.'),
      costMultipliers: z.array(z.number().min(0).max(10)).max(3).optional().describe('Scale fees and slippage, e.g. [1, 2].'),
      spotFeePct: z.number().optional().describe('Spot taker fee per side, % (default 0.1).'),
      perpFeePct: z.number().optional().describe('Perpetual taker fee per side, % (default 0.05).'),
      slippageBps: z.number().optional().describe('Adverse slippage per leg and fill, basis points (default 2).'),
      leverage: z.number().min(1).max(5).optional().describe('Perp leverage: capital = spot notional + notional / leverage (default 1 = fully collateralised).'),
      allocationPct: z.number().optional().describe('Share of each pair account used per trade (default 100).'),
      initialCapital: z.number().optional(),
      rebalancePct: z.number().min(0).max(100).optional().describe('Resize both legs when the hedge notional drifts more than this % from equity x allocation x L/(L+1) (default 10; 0 = never, which lets leverage drift with the price).'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap((a: any) => backtestCarry(a)));

  server.registerTool('run_indicator', {
    title: 'Run a Pine indicator',
    description: 'Execute any Pine script and return the last "tail" values of every plot, aligned by bar time.',
    inputSchema: { source, symbol, timeframe: tf, from: time, to: time, inputs: z.record(z.string(), z.any()).optional(), tail: z.number().int().min(1).max(5000).optional() },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap((a: any) => svc.indicator(a)));

  server.registerTool('optimize_strategy', {
    title: 'Optimize strategy inputs',
    description: 'Search input values (grid, or random when the grid exceeds maxRuns) and rank by a metric. Optional validationSplit keeps the last part of the history out of sample and re-tests the best combination there (walk-forward check against overfitting).',
    inputSchema: {
      source, symbol, timeframe: tf, from: time, to: time,
      parameters: z.record(z.string(), z.object({ min: z.number().optional(), max: z.number().optional(), step: z.number().optional(), values: z.array(z.union([z.number(), z.string(), z.boolean()])).optional() })).describe('Keyed by input title, e.g. {"Fast length": {"min": 5, "max": 50, "step": 5}}.'),
      fixedInputs: z.record(z.string(), z.any()).optional(),
      properties: z.record(z.string(), z.any()).optional(),
      metric: z.enum(['netProfit', 'profitFactor', 'sharpe', 'sortino', 'winRate', 'maxDrawdownPct', 'calmar', 'cagr']).optional(),
      method: z.enum(['grid', 'random']).optional(),
      maxRuns: z.number().int().min(1).max(200).optional(),
      minTrades: z.number().int().min(0).optional(),
      validationSplit: z.number().min(0).max(0.5).optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap((a: any) => svc.runOptimize(a, workspaceOf(headerKey ?? a.workspaceKey))));

  server.registerTool('list_examples', {
    title: 'List example scripts',
    description: 'Ready-to-run Pine v6 strategies and indicators. Pass an id to get its full source.',
    inputSchema: { id: z.string().optional() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, wrap(({ id }: any) => (id ? svc.example(id) ?? { error: `No example ${id}` } : svc.examples())));


  // ------------------------------------------------------------ demo accounts (paper trading)
  const key = z.string().optional().describe('Workspace key (hsk_...). Optional when sent as the x-workspace-key or Authorization header.');
  const ws = (k?: string) => acct.authWorkspace(k ?? headerKey);
  const fees = z.object({
    makerPct: z.number().optional().describe('Maker fee in %, e.g. 0.1'), takerPct: z.number().optional(), slippageBps: z.number().optional().describe('Adverse slippage on market/stop fills, basis points'),
    leverage: z.number().optional().describe('Max leverage, 1 = spot-like'), allowShort: z.boolean().optional(), funding: z.boolean().optional().describe('Apply real Binance funding to perpetual positions'),
  }).optional();

  server.registerTool('create_workspace', {
    title: 'Create a demo workspace',
    description: 'Creates a private workspace for demo (paper trading) accounts and returns its secret key (hsk_...). Store it: it is shown once and is the only credential. The same key works in the web app (Accounts, Import key).',
    inputSchema: {},
    annotations: { readOnlyHint: false, openWorldHint: false },
  }, wrap(() => acct.createWorkspace()));

  server.registerTool('create_demo_account', {
    title: 'Create a demo account',
    description: 'kind="manual": a paper-trading account you trade with place_order (USD-settled, netted positions, market/limit/stop orders with attached TP/SL, maker/taker fees, slippage, leverage, real perpetual funding). kind="strategy": deploys a Pine strategy() that is forward-tested on every newly closed bar from now on with the account costs; read it with strategy_account_report.',
    inputSchema: {
      workspace_key: key, name: z.string().optional(), kind: z.enum(['manual', 'strategy']).optional(), initialCapital: z.number().optional(), fees,
      strategy: z.object({ source: z.string(), symbol: z.string(), timeframe: z.string(), inputs: z.record(z.string(), z.any()).optional(), properties: z.record(z.string(), z.any()).optional(), warmupBars: z.number().int().optional() }).optional(),
    },
    annotations: { readOnlyHint: false, openWorldHint: true },
  }, wrap(({ workspace_key, ...p }: any) => acct.createAccount(ws(workspace_key), p)));

  server.registerTool('list_demo_accounts', {
    title: 'List demo accounts', description: 'Accounts of the workspace with equity and return.',
    inputSchema: { workspace_key: key }, annotations: { readOnlyHint: true, openWorldHint: false },
  }, wrap(({ workspace_key }: any) => acct.listAccounts(ws(workspace_key))));

  server.registerTool('get_demo_account', {
    title: 'Demo account state', description: 'Equity, cash, unrealized PnL, margin, open positions (with live mark price) and open orders; for strategy accounts the forward-test equity and open trades.',
    inputSchema: { workspace_key: key, account_id: z.string() }, annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(({ workspace_key, account_id }: any) => acct.getAccount(ws(workspace_key), account_id)));

  server.registerTool('place_order', {
    title: 'Place a demo order',
    description: 'Manual accounts only. Size with qty (base units), notional (USD) or equityPct (% of equity times leverage). type market fills now at the live price plus slippage (taker); limit rests and fills at its price (maker); stop triggers then fills like market. tp/sl attach reduce-only take-profit and stop-loss orders (one cancels the other). Demo accounts trade USD/USDT/USDC pairs.',
    inputSchema: {
      workspace_key: key, account_id: z.string(), symbol, side: z.enum(['buy', 'sell']), type: z.enum(['market', 'limit', 'stop']).optional(),
      qty: z.number().optional(), notional: z.number().optional(), equityPct: z.number().optional(), price: z.number().optional(), stop: z.number().optional(),
      tp: z.number().optional(), sl: z.number().optional(), reduceOnly: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, openWorldHint: true },
  }, wrap(({ workspace_key, account_id, ...o }: any) => acct.order(ws(workspace_key), account_id, o)));

  server.registerTool('cancel_order', {
    title: 'Cancel a demo order', description: 'Cancel an open order.',
    inputSchema: { workspace_key: key, account_id: z.string(), order_id: z.string() }, annotations: { readOnlyHint: false, openWorldHint: false },
  }, wrap(({ workspace_key, account_id, order_id }: any) => acct.cancel(ws(workspace_key), account_id, order_id)));

  server.registerTool('close_position', {
    title: 'Close a demo position', description: 'Close all (default) or pct % of the position on a symbol at market.',
    inputSchema: { workspace_key: key, account_id: z.string(), symbol, pct: z.number().min(1).max(100).optional() }, annotations: { readOnlyHint: false, openWorldHint: true },
  }, wrap(({ workspace_key, account_id, symbol, pct }: any) => acct.close(ws(workspace_key), account_id, symbol, pct)));

  server.registerTool('account_history', {
    title: 'Demo account history', description: 'Fills (with fee and realized PnL), closed orders, funding payments and the equity curve.',
    inputSchema: { workspace_key: key, account_id: z.string(), limit: z.number().int().optional() }, annotations: { readOnlyHint: true, openWorldHint: false },
  }, wrap(({ workspace_key, account_id, limit }: any) => acct.history(ws(workspace_key), account_id, limit)));

  server.registerTool('strategy_account_report', {
    title: 'Forward-test report', description: 'Full report (metrics, equity curve, monthly returns) and trades of a strategy demo account since deployment.',
    inputSchema: { workspace_key: key, account_id: z.string() }, annotations: { readOnlyHint: true, openWorldHint: false },
  }, wrap(({ workspace_key, account_id }: any) => { const r = acct.strategyReport(ws(workspace_key), account_id); return { ...r, source: undefined }; }));

  server.registerTool('update_demo_account', {
    title: 'Update, pause, reset or archive a demo account', description: 'action: rename (name), fees (fees), pause, resume, reset (wipe history, restart from initial capital) or archive.',
    inputSchema: { workspace_key: key, account_id: z.string(), action: z.enum(['rename', 'fees', 'pause', 'resume', 'reset', 'archive']), name: z.string().optional(), fees },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, wrap(({ workspace_key, account_id, action, name, fees }: any) => {
    const w = ws(workspace_key);
    if (action === 'reset') return acct.resetAccount(w, account_id);
    if (action === 'archive') return acct.archiveAccount(w, account_id);
    if (action === 'pause' || action === 'resume') return acct.updateAccount(w, account_id, { status: action === 'pause' ? 'paused' : 'active' });
    return acct.updateAccount(w, account_id, { name, fees });
  }));

  server.registerResource('guide', 'hindsight://guide', { title: 'Hindsight guide for agents', mimeType: 'text/markdown' },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: PINE_GUIDE }] }));

  for (const ex of EXAMPLES) {
    server.registerResource(`example-${ex.id}`, `hindsight://examples/${ex.id}`, { title: ex.name, description: ex.description, mimeType: 'text/plain' },
      async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/plain', text: ex.source }] }));
  }
  return server;
}
