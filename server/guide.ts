export const PINE_GUIDE = `# Hindsight for agents

Hindsight backtests Pine Script v6 on real crypto market data. Free, no account, no API key.

## Connect

- MCP (Streamable HTTP): https://hindsight.aminox.dev/mcp
  - Claude Code: \`claude mcp add --transport http hindsight https://hindsight.aminox.dev/mcp\`
  - Codex (~/.codex/config.toml): \`[mcp_servers.hindsight]\` with \`url = "https://hindsight.aminox.dev/mcp"\`
- REST: https://hindsight.aminox.dev/api/v1 (OpenAPI at /api/v1/openapi.json)

## Data

| Prefix | Market | History |
|---|---|---|
| BINANCE:XXXUSDT | Binance spot, all active pairs | since each pair's listing (BTCUSDT 2017-08-17) |
| BINANCE:XXXUSDT.P | Binance USDⓈ-M perpetuals | since listing (BTCUSDT.P 2019-09-08) |
| BITSTAMP:BTCUSD | Bitstamp spot | BTC/USD since 2011-08-18, the longest real BTC series |
| COINBASE:BTC-USD | Coinbase spot | since 2015-07-20 |
| BINANCE:XXXUSDT.P (delisted) | Delisted USDⓈ-M perpetuals, found with search_symbols delisted=true (or ?delisted=true) | from listing to final settlement, funding included |
| BINANCE:XXXUSDT.P_FUNDING | Funding rate of a perpetual, % per event (hourly bars, only where an event exists; volume = summed funding of the bar) | since the perp's first funding |
| BINANCE:XXXUSDT.P_PREMIUM | Premium index of a perpetual: (perp − index) / index, OHLC fractions | since about 2020 |

Bars are UTC, open-time stamped, never synthetic. Timeframes: any number of minutes ("1", "5",
"45", "240"), "1D", "1W", "1M" or multiples ("2D"). Non-native timeframes are aggregated from
finer real bars. Weeks start Monday 00:00 UTC.

## Execution model (TradingView compatible)

- Scripts run once per bar on closed bars. Market orders fill on the next bar's open.
- \`strategy.entry/order/exit/close/close_all/cancel\`, stop, limit, trailing (points/offset),
  pyramiding, \`default_qty_type\` (fixed, cash, percent_of_equity), commission (percent,
  cash per contract or per order), slippage, margin_long/short and margin calls.
- Override any strategy() argument with \`properties\` and any input by title with \`inputs\`.
- \`request.security\` works with other timeframes and symbols from the data table above.
- Supported language: v6 and v5, types/UDT, methods, enums, arrays, matrices, maps, loops,
  switch, tuples, libraries via import, plots, fills, shapes, labels, lines, boxes, tables.

## Workflow

1. \`search_symbols\` to get exact ids.
2. \`validate_pine\` to check syntax and discover input titles.
3. \`run_backtest\` (detail="summary" first, "full" for curves and trades).
4. \`optimize_strategy\` with \`validationSplit: 0.3\` to avoid overfitting.
5. \`backtest_matrix\` to re-test the chosen settings on other symbols, yearly or out-of-sample windows and costMultipliers [1, 2]. With \`portfolio: true\` it also combines the symbols into one equal-capital portfolio and compares it with an equal-weight buy & hold (CAGR, drawdown, Calmar, Sharpe).

6. \`robustness_report\` before trusting any result: a 0-100 score and a verdict (reliable / doubtful / likely_overfit / not_profitable) with one sentence per reason, from eight checks (years and market regimes, double fees + realistic slippage, nearby parameters, the same rules on 5 other markets, buy & hold / exposure-matched / T-bill benchmarks, profit without the top 10 % trades and the best month, a development/reserve split, and the deflated Sharpe ratio). Pass \`trials\` (how many variants you tried) or send a workspace key on every call so variants are counted: the more you search, the stricter it gets.

7. \`backtest_carry\`: delta-neutral funding carry (long spot + short perpetual of the same coin) on real hourly data, with entry/exit rules on the recent average funding, fees on all four legs and the isolated-margin liquidation risk.

Backtests on perpetuals (.P) report real funding separately (\`funding\` in run_backtest, included in backtest_matrix rows): the broker emulator, like TradingView, does not charge it.

## Demo accounts (paper trading)

1. \`create_workspace\` once: returns a secret key (\`hsk_...\`). Send it as \`workspace_key\`,
   or as the \`x-workspace-key\` header (REST and MCP). The web app imports the same key.
2. \`create_demo_account\` with \`kind: "manual"\` to trade by hand, or \`kind: "strategy"\` with a
   Pine \`strategy()\` to forward-test it on every new closed bar from now on.
3. Costs per account: \`fees: { makerPct, takerPct, slippageBps, leverage, allowShort, funding }\`
   (defaults 0.1 % / 0.1 % / 2 bps / 1x / shorts allowed / real perpetual funding).
4. \`place_order\` (market, limit, stop; size by qty, notional or equityPct; attached tp/sl),
   \`get_demo_account\`, \`account_history\`, \`strategy_account_report\`.

Ledger: USD-settled, one netted position per symbol, equity = cash + unrealized PnL, margin =
notional / leverage, liquidation when equity falls to 5 % of the margin in use.

## Limits

One run: up to 500k bars and 90 s. Optimisation: up to 200 combinations or 85 s (partial results are returned with timedOut=true). Results are cached.
Pine Script® is a trademark of TradingView, Inc. Hindsight is not affiliated with TradingView.
`;
