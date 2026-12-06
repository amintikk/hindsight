<script lang="ts">
  import { app } from '../lib/state.svelte.ts';
  import Modal from './Modal.svelte';
  import Logo from './Logo.svelte';
</script>

<Modal bind:open={app.aboutOpen} title="" width={560}>
  <div class="hero">
    <Logo size={56} />
    <h1>Hindsight</h1>
    <p>Pine Script v6 backtesting on real crypto history. No plans, no bar limits, no sign-up.</p>
  </div>

  <div class="label sec">Data</div>
  <div class="card">
    <div class="kv"><span>Binance spot</span><span class="muted">every active pair, since listing</span></div>
    <div class="kv"><span>Binance perpetuals</span><span class="muted">USDⓈ-M, since listing</span></div>
    <div class="kv"><span>Bitstamp</span><span class="muted">BTC/USD since August 2011</span></div>
    <div class="kv"><span>Coinbase</span><span class="muted">since July 2015</span></div>
    <div class="kv"><span>Names and logos</span><span class="muted">CoinGecko</span></div>
  </div>
  <p class="small muted">Bars are the exchanges' own OHLCV in UTC. Timeframes they do not publish are aggregated from finer real bars. Nothing is interpolated.</p>

  <div class="label sec">Engine</div>
  <p class="small muted">Scripts run with <b>PineTS</b> (LuxAlgo) and the chart is <b>Vela</b> (LuxAlgo), both open source. Orders follow TradingView's broker emulator: market orders fill on the next bar open, with stops, limits, trailing, pyramiding, commission, slippage and margin.</p>

  <div class="label sec">License</div>
  <p class="small muted">Hindsight is free software under the GNU AGPL-3.0, as required by PineTS. Source code: <a href="https://github.com/amintikk/hindsight" target="_blank" rel="noopener">github.com/amintikk/hindsight</a>.</p>

  <p class="legal faint">Pine Script® and TradingView® are trademarks of TradingView, Inc. Hindsight is an independent project, not affiliated with TradingView, Binance, Bitstamp, Coinbase or CoinGecko. Charts by Vela™ by LuxAlgo, equity curves by TradingView Lightweight Charts™. Backtests describe the past and are not investment advice.</p>
</Modal>

<style>
  .hero { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 6px; padding: 6px 0 4px; }
  h1 { margin: 8px 0 0; font-size: 26px; font-weight: 700; letter-spacing: -0.035em; }
  .hero p { margin: 0; color: var(--text-2); max-width: 380px; font-size: 13.5px; }
  .sec { margin: 22px 0 8px; }
  .card { background: var(--surface-2); border-radius: 14px; padding: 2px 14px; }
  .kv { display: flex; justify-content: space-between; gap: 12px; padding: 9px 0; }
  .kv + .kv { border-top: 1px solid var(--hairline); }
  .small { font-size: 12.5px; line-height: 1.55; margin: 8px 0; }
  .small b { color: var(--text); font-weight: 600; }
  a.btn { text-decoration: none; }
  .legal { font-size: 11px; line-height: 1.5; margin-top: 22px; }
</style>
