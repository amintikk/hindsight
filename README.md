<img src="assets/icon.svg" width="64" height="64" alt="">

# Hindsight

Free, open-source Pine Script v6 backtester on real crypto history, for traders and AI agents.
Live at **https://hindsight.aminox.dev**. No accounts, no plans, no paywall.

Any strategy looks genius in hindsight. Hindsight reports the drawdown, the benchmark and the
luck next to the profit, and calls a result doubtful when it is.

## What it does

- **Real history** from each market's first day: Binance spot and USD-M perpetuals, Bitstamp
  (BTC/USD since 2011), Coinbase (since 2015). 2,700+ markets, searchable by coin name.
- **Native Pine Script v6** (PineTS): strategies with TradingView-style broker emulation,
  indicators, `request.security`, drawings and tables on a Vela chart, bar replay from any
  bar you pick, custom timeframes.
- **Strategy tester**: KPIs, equity vs buy & hold, drawdown, long/short breakdown, trade list
  with CSV export, monthly returns, and an optimizer with out-of-sample validation.
- **Robustness report**: 8 checks (years and market regimes, higher costs, nearby parameters,
  other markets, benchmarks, profit concentration, development vs reserve period, luck vs
  skill via the deflated Sharpe ratio), a 0–100 score and a plain verdict: *reliable*, *doubtful*, *likely overfit* or *not profitable*.
  The deflated Sharpe counts how many variants of an idea you have tried, so the hundredth
  tweak that finally works is treated as the luck it probably is.
- **Demo accounts**: paper-trading accounts with live prices, maker/taker fees, slippage,
  leverage and real perpetual funding, or a Pine strategy forward-tested 24/7 on every closed
  bar. They live in an optional private workspace key stored in your browser.
- **Indicators and drawings**: 75+ built-in indicators, Pine indicators (auto Fibonacci,
  pivots…) and every Fibonacci, Gann and pattern drawing tool, saved per symbol.
- **For AI agents**: MCP server at `/mcp`, REST API at `/api/v1`
  ([OpenAPI](https://hindsight.aminox.dev/api/v1/openapi.json)), guide at
  [`/llms.txt`](https://hindsight.aminox.dev/llms.txt).

## Layout

| Path | What |
|---|---|
| `server/` | Fastify API, MCP, candle cache (node:sqlite), exchange adapters, PineTS worker pool, optimizer, robustness report and trial counter |
| `server/accounts/` | Demo accounts: ledger, order matching, funding, forward tests, daily backup |
| `shared/` | Timeframes, report metrics, examples: used by server and web |
| `web/` | `index.html` + `src/landing.*`: static landing at `/` (SEO). `app.html` + Svelte 5 app at `/app` (Vela chart, CodeMirror Pine editor, tester). `404.html` for unknown paths |
| `docs/PLAN.md` | Research, tests and architecture decisions |
| `PRODUCT.md`, `DESIGN.md` | Product brief and visual system (the "case file" look: Archivo, warm graphite, one violet accent, dark by default) |

## Develop

```bash
npm install
npm run dev:server     # API on :8080 (PORT/DB_PATH env to change)
npm run dev:web        # Vite on :5792, proxies /api and /mcp to :8080
npm run build          # web -> dist/
npm test
npm run check          # type-check
```

The server runs TypeScript directly with Node 24 type stripping (no parameter properties,
enums or namespaces). The `Dockerfile` builds the production image.

## Also by the same developer

[**Kronos WebGPU**](https://kronos.aminox.dev/en/): a free test bench for open AI price
forecasters that runs in your browser. Pick a pair, generate dozens of possible futures and
backtest the forecasts against what really happened. The models are not mine: Kronos is by
Yu Shi and colleagues (AAAI 2026, MIT licence) and Chronos-Bolt is by Amazon; I built the
platform that runs and tests them.

## License

AGPL-3.0-only (required by PineTS and vela-pinets). Pine Script® is a trademark of
TradingView, Inc.; this project is not affiliated with TradingView. Hindsight is an
educational research tool: backtests describe the past and are not financial advice.
