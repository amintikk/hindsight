export function openapi(base: string) {
  const time = { oneOf: [{ type: 'string', format: 'date-time' }, { type: 'integer', description: 'epoch ms' }] };
  const run = {
    type: 'object',
    required: ['source', 'symbol', 'timeframe'],
    properties: {
      source: { type: 'string', description: 'Pine Script v6/v5 source' },
      symbol: { type: 'string', example: 'BINANCE:BTCUSDT' },
      timeframe: { type: 'string', example: '240' },
      from: time, to: time,
      inputs: { type: 'object', additionalProperties: true, description: 'Overrides by input title' },
      properties: { type: 'object', additionalProperties: true, description: 'Overrides of strategy() arguments' },
    },
  };
  return {
    openapi: '3.1.0',
    info: { title: 'Hindsight API', version: '1.0.0', description: 'Pine Script v6 backtesting on real crypto history. Also available as an MCP server at /mcp.' },
    servers: [{ url: base }],
    components: { securitySchemes: { workspaceKey: { type: 'apiKey', in: 'header', name: 'x-workspace-key' } } },
    paths: {
      '/api/v1/symbols': { get: { summary: 'Search symbols', parameters: [
        { name: 'q', in: 'query', schema: { type: 'string' } },
        { name: 'limit', in: 'query', schema: { type: 'integer', maximum: 200 } },
        { name: 'exchange', in: 'query', schema: { type: 'string', enum: ['BINANCE', 'BINANCE_FUTURES', 'BITSTAMP', 'COINBASE'] } },
        { name: 'type', in: 'query', schema: { type: 'string', enum: ['spot', 'perpetual'] } },
        { name: 'delisted', in: 'query', schema: { type: 'boolean' }, description: 'Only delisted Binance perpetuals (with listedAt/delistedAt)' },
      ], responses: { 200: { description: 'Symbols' } } } },
      '/api/v1/symbols/{id}': { get: { summary: 'Symbol details', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Symbol' } } } },
      '/api/v1/candles': { get: { summary: 'OHLCV bars', description: 'Without from: latest `limit` bars. With from (0 = first bar): pages forward, follow `next`.', parameters: [
        { name: 'symbol', in: 'query', required: true, schema: { type: 'string' } },
        { name: 'tf', in: 'query', required: true, schema: { type: 'string' } },
        { name: 'from', in: 'query', schema: { type: 'string' } },
        { name: 'to', in: 'query', schema: { type: 'string' } },
        { name: 'limit', in: 'query', schema: { type: 'integer', maximum: 50000 } },
      ], responses: { 200: { description: 'Bars as [time, open, high, low, close, volume]' } } } },
      '/api/v1/backtest': { post: { summary: 'Backtest a strategy', requestBody: { content: { 'application/json': { schema: { ...run, properties: { ...run.properties, detail: { type: 'string', enum: ['summary', 'full'] } } } } } }, responses: { 200: { description: 'Summary, optional report and trades' } } } },
      '/api/v1/robustness': { post: { summary: 'Robustness report: 0-100 score and verdict (reliable, doubtful, likely_overfit, not_profitable) with plain-language reasons. Eight checks: years and regimes, double costs, nearby parameters, other markets, benchmarks (buy & hold, exposure-matched, T-bills), profit concentration, development/reserve split, deflated Sharpe. Send X-Workspace-Key so every backtest/optimizer variant of the strategy title is counted as a trial.', requestBody: { content: { 'application/json': { schema: { ...run, properties: { ...run.properties, trials: { type: 'integer', description: 'Variants of this idea tried so far' }, holdoutPct: { type: 'number', minimum: 10, maximum: 50 }, compareSymbols: { type: 'array', items: { type: 'string' }, maxItems: 8 } } } } } }, responses: { 200: { description: 'score, verdict, label, headline, reasons, strengths, checks[] (id, status, score, max, summary, details), trials, method' } } } },
      '/api/v1/trials': { post: { summary: 'Variants of a strategy (by its strategy() title) counted for the workspace in X-Workspace-Key', requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['source'], properties: { source: { type: 'string' } } } } } }, responses: { 200: { description: 'family, count, counting' } } } },
      '/api/v1/trials/record': { post: { summary: 'Count a variant tried elsewhere (e.g. a backtest run in the browser). Requires X-Workspace-Key.', requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['source', 'symbol', 'timeframe'], properties: { source: { type: 'string' }, symbol: { type: 'string' }, timeframe: { type: 'string' }, inputs: { type: 'object' }, properties: { type: 'object' } } } } } }, responses: { 200: { description: 'family, count' } } } },
      '/api/v1/backtest/matrix': { post: { summary: 'One strategy on symbols x periods x cost multipliers (max 48 runs)', requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['source', 'symbols', 'timeframe'], properties: {
        source: { type: 'string' }, timeframe: { type: 'string' }, symbols: { type: 'array', items: { type: 'string' }, maxItems: 12 },
        periods: { type: 'array', maxItems: 12, items: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, label: { type: 'string' } } } },
        from: { type: 'string' }, to: { type: 'string' }, inputs: { type: 'object' }, properties: { type: 'object' },
        costMultipliers: { type: 'array', maxItems: 4, items: { type: 'number', minimum: 0, maximum: 10 } }, portfolio: { type: 'boolean' } } } } } }, responses: { 200: { description: 'Per-run rows and an aggregate per cost multiplier' } } } },
      '/api/v1/carry': { post: { summary: 'Funding carry backtest: long spot + short perpetual (see MCP tool backtest_carry)', requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['pairs'], properties: {
        pairs: { type: 'array', items: { type: 'string' }, maxItems: 12 }, periods: { type: 'array', maxItems: 6, items: { type: 'object' } }, from: { type: 'string' }, to: { type: 'string' },
        rules: { type: 'array', maxItems: 8, items: { type: 'object', properties: { label: { type: 'string' }, lookbackEvents: { type: 'integer' }, entryPct: { type: 'number' }, exitPct: { type: 'number' }, minHoldHours: { type: 'number' } } } },
        costMultipliers: { type: 'array', maxItems: 3, items: { type: 'number' } }, spotFeePct: { type: 'number' }, perpFeePct: { type: 'number' }, slippageBps: { type: 'number' },
        leverage: { type: 'number', minimum: 1, maximum: 5 }, allocationPct: { type: 'number' }, initialCapital: { type: 'number' }, rebalancePct: { type: 'number' } } } } } }, responses: { 200: { description: 'Rows per pair x rule x period x cost level and an equal-capital portfolio' } } } },
      '/api/v1/indicator': { post: { summary: 'Run an indicator', requestBody: { content: { 'application/json': { schema: { ...run, properties: { ...run.properties, tail: { type: 'integer', maximum: 5000 } } } } } }, responses: { 200: { description: 'Plot values' } } } },
      '/api/v1/optimize': { post: { summary: 'Optimize inputs', requestBody: { content: { 'application/json': { schema: { ...run, required: [...run.required, 'parameters'], properties: { ...run.properties,
        parameters: { type: 'object', additionalProperties: { type: 'object', properties: { min: { type: 'number' }, max: { type: 'number' }, step: { type: 'number' }, values: { type: 'array' } } } },
        metric: { type: 'string', enum: ['netProfit', 'profitFactor', 'sharpe', 'sortino', 'winRate', 'maxDrawdownPct', 'calmar', 'cagr'] },
        maxRuns: { type: 'integer', maximum: 200 }, validationSplit: { type: 'number', maximum: 0.5 }, minTrades: { type: 'integer' },
      } } } } }, responses: { 200: { description: 'Ranked results' } } } },
      '/api/v1/validate': { post: { summary: 'Validate Pine source', requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { source: { type: 'string' } } } } } }, responses: { 200: { description: 'Inputs and properties or error' } } } },
      '/api/v1/workspaces': { post: { summary: 'Create a demo workspace (returns its secret key, shown once)', responses: { 200: { description: '{ workspaceId, key }' } } } },
      '/api/v1/accounts': {
        get: { summary: 'List demo accounts', security: [{ workspaceKey: [] }], responses: { 200: { description: 'Accounts' } } },
        post: { summary: 'Create a demo account (manual or strategy forward test)', security: [{ workspaceKey: [] }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: {
          name: { type: 'string' }, kind: { type: 'string', enum: ['manual', 'strategy'] }, initialCapital: { type: 'number' },
          fees: { type: 'object', properties: { makerPct: { type: 'number' }, takerPct: { type: 'number' }, slippageBps: { type: 'number' }, leverage: { type: 'number' }, allowShort: { type: 'boolean' }, funding: { type: 'boolean' } } },
          strategy: { type: 'object', properties: { source: { type: 'string' }, symbol: { type: 'string' }, timeframe: { type: 'string' }, inputs: { type: 'object' }, properties: { type: 'object' }, warmupBars: { type: 'integer' } } },
        } } } } }, responses: { 200: { description: 'Account' } } },
      },
      '/api/v1/accounts/{id}': {
        get: { summary: 'Account state (equity, positions with live marks, open orders)', security: [{ workspaceKey: [] }], responses: { 200: { description: 'State' } } },
        patch: { summary: 'Rename, pause/resume (status) or change fees', security: [{ workspaceKey: [] }], responses: { 200: { description: 'Account' } } },
        delete: { summary: 'Archive the account', security: [{ workspaceKey: [] }], responses: { 200: { description: 'ok' } } },
      },
      '/api/v1/accounts/{id}/orders': { post: { summary: 'Place an order (market, limit, stop; qty, notional or equityPct; tp/sl)', security: [{ workspaceKey: [] }], requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['symbol', 'side'], properties: {
        symbol: { type: 'string' }, side: { type: 'string', enum: ['buy', 'sell'] }, type: { type: 'string', enum: ['market', 'limit', 'stop'] }, qty: { type: 'number' }, notional: { type: 'number' }, equityPct: { type: 'number' },
        price: { type: 'number' }, stop: { type: 'number' }, tp: { type: 'number' }, sl: { type: 'number' }, reduceOnly: { type: 'boolean' } } } } } }, responses: { 200: { description: 'Order' } } } },
      '/api/v1/accounts/{id}/orders/{orderId}': { delete: { summary: 'Cancel an open order', security: [{ workspaceKey: [] }], responses: { 200: { description: 'Order' } } } },
      '/api/v1/accounts/{id}/close': { post: { summary: 'Close a position at market ({ symbol, pct? })', security: [{ workspaceKey: [] }], responses: { 200: { description: 'Order' } } } },
      '/api/v1/accounts/{id}/history': { get: { summary: 'Fills, closed orders, funding and equity curve', security: [{ workspaceKey: [] }], responses: { 200: { description: 'History' } } } },
      '/api/v1/accounts/{id}/report': { get: { summary: 'Forward-test report and trades (strategy accounts)', security: [{ workspaceKey: [] }], responses: { 200: { description: 'Report' } } } },
      '/api/v1/accounts/{id}/reset': { post: { summary: 'Wipe history and restart from the initial capital', security: [{ workspaceKey: [] }], responses: { 200: { description: 'Account' } } } },
      '/api/v1/examples': { get: { summary: 'Example scripts', responses: { 200: { description: 'List' } } } },
      '/api/v1/examples/{id}': { get: { summary: 'Example source', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Example' } } } },
    },
  };
}
