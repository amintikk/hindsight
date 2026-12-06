# Hindsight

> Context captured on 2026-12-06 from the owner's answers in the design review (direction, scope, theme) and from the codebase. Items marked *(assumed)* were inferred, not stated.

## What it is
A free, open-source (AGPL-3.0) Pine Script v6 backtester for crypto, at https://hindsight.aminox.dev. It runs strategies on the full real history of 2,700+ markets (Binance spot and USDⓈ-M perpetuals, Bitstamp since 2011, Coinbase since 2015). It has an optimizer with out-of-sample checks, a robustness report (8 checks, a 0–100 score and a plain-language verdict: reliable, doubtful, likely overfit or not profitable), bar replay, demo accounts and forward tests, and an MCP server plus REST API for AI agents. There are no accounts, plans or paywalls.

## Users
- Retail and semi-pro crypto traders who already write Pine Script for TradingView and want to know whether a strategy is real before risking money. They work at chart screens, often in long evening sessions. *(assumed from the product)*
- Developers and AI agents that call the MCP or REST API to search markets, backtest, optimise and score robustness.

## The product's point of view
The name is the thesis: any strategy looks genius in hindsight. Hindsight reports the drawdown, the benchmark and the luck next to the profit, and calls a result doubtful when it is.

## Brand commitments
- Honest numbers only. Every figure shown on the site comes from a real Hindsight run or from live data. Nothing is invented and nothing is rounded up.
- Not affiliated with TradingView. Pine Script® is TradingView's trademark.
- Dark is the default theme on every surface, with light as an option (owner, 2026-12-06).
- Visual direction: a forensic report or lab notebook. The robustness verdict leads, and the chart is presented as evidence (owner, 2026-12-06).
- Interface copy is in English.

## Anti-references
The app keeps its glass overlays on the chart, at the owner's request. On marketing pages, avoid the generic AI or SaaS launch look: gradient text, aurora blobs, neon glows, glass cards, bento grids of icon tiles, pulsing badges, fake macOS windows, stat strips and marquees.
