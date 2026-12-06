<img src="assets/icon.svg" width="64" height="64" alt="">

# Hindsight

Pine Script v6 backtesting on real crypto history, for traders and AI agents.
Live at **https://hindsight.aminox.dev**.

- Full history from each market's first day: Binance spot and USDⓈ-M perpetuals, Bitstamp
  (BTC/USD since 2011), Coinbase (since 2015). 2,700+ markets, searchable by coin name.
- Native Pine Script v6 (PineTS): strategies with TradingView's broker emulation, indicators,
  `request.security`, drawings and tables on a Vela chart, bar replay, custom timeframes.
- Strategy tester: KPIs, equity vs buy & hold, drawdown, long/short breakdown, trade list with
  CSV export, monthly returns, and an optimizer with out-of-sample validation.
- Demo accounts: separate paper-trading accounts with live prices, maker/taker fees, slippage,
  leverage and real perpetual funding; or a Pine strategy forward-tested 24/7 on every closed bar.
- 75+ built-in indicators, Pine indicators (auto Fibonacci, pivots…) and every Fibonacci, Gann and
  pattern drawing tool, saved per symbol.
- Agents: MCP server at `/mcp`, REST API at `/api/v1` (OpenAPI), guide at `/llms.txt`.

## Layout

| Path | What |
|---|---|
| `server/` | Fastify API, MCP, candle cache (node:sqlite), exchange adapters, PineTS worker pool, optimizer |
| `server/accounts/` | Demo accounts: ledger, order matching, funding, forward tests, daily backup |
| `shared/` | Timeframes, report metrics, examples: used by server and web |
| `web/` | `index.html` + `src/landing.*`: static landing at `/` (SEO). `app.html` + Svelte 5 app at `/app` (Vela chart, CodeMirror Pine editor, tester). `404.html` for unknown paths |
| `docs/PLAN.md` | Research, tests and architecture decisions |

## Develop

```bash
npm install
npm run dev:server     # API on :8080 (PORT/DB_PATH env to change)
npm run dev:web        # Vite on :5792, proxies /api and /mcp to :8080
npm run build          # web -> dist/
npm test
```

The server runs TypeScript directly with Node 24 type stripping (no parameter properties,
enums or namespaces). Deployment: `~/docker/hindsight` (see its README).

## License

AGPL-3.0-only (required by PineTS and vela-pinets). Pine Script® is a trademark of
TradingView, Inc.; this project is not affiliated with TradingView.
