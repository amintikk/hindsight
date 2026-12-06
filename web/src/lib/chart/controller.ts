import { Vela, createTheme, drawingTypes, registerDrawingType } from '@luxalgo/vela';
import { PineWorkerEngine } from '@luxalgo/vela-pinets';
import { buildReport } from '../../../../shared/report.ts';
import type { Trade } from '../../../../shared/types.ts';
import { parseTf, tfKey, tfMs } from '../../../../shared/timeframes.ts';
import { api } from '../api.ts';
import { app, isDark, type InputSchema, type Range } from '../state.svelte.ts';
import { createProvider, store } from './provider.ts';
import { restyleDrawings } from './icons.ts';
import { noteTrial } from '../trials.ts';

restyleDrawings(drawingTypes as any, registerDrawingType);

const MAIN_ID = 'hs-main';
const INDICATORS_KEY = 'hs.indicators';
// Bars the chart (and so every Pine script on it) works over. PineTS re-runs the whole history on
// each load and rebuilds the full plot model on every live update, so cost grows linearly with this:
// 500k bars meant ~20 s per run and a worker saturated by live ticks. 100k keeps a run to a couple
// of seconds; deeper backtests go through the server API (MAX_BACKTEST_BARS).
const MAX_BARS = 100_000;
const RANGE_MS: Record<Range, number> = { MAX: Infinity, '5Y': 5 * 365.25 * 864e5, '1Y': 365.25 * 864e5, '6M': 182.6 * 864e5, '3M': 91.3 * 864e5, '1M': 30.44 * 864e5 };

function css(name: string) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

function theme() {
  const dark = isDark();
  return createTheme({
    base: dark ? 'dark' : 'light',
    accent: css('--accent') || '#6b6bff',
    radius: 'md',
    font: "'Inter Variable', -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
    colors: { background: css('--chart-bg') || (dark ? '#0b0b0f' : '#ffffff') },
  } as any);
}

function convertTrades(raw: any[]): Trade[] {
  return raw.map((t) => ({
    id: String(t.id),
    side: t.side === 'short' ? 'short' : 'long',
    qty: Math.abs(Number(t.qty)),
    entryId: String(t.entry?.id ?? ''),
    entryTime: Number(t.entry?.time),
    entryPrice: Number(t.entry?.price),
    exitId: t.open ? undefined : String(t.exit?.id ?? ''),
    exitTime: t.open ? undefined : Number(t.exit?.time),
    exitPrice: t.open ? undefined : Number(t.exit?.price),
    open: !!t.open,
    pnl: Number(t.pnl ?? 0),
    commission: Number(t.commission ?? 0),
    mae: Math.abs(Number(t.maxDrawdown ?? 0)),
    mfe: Math.abs(Number(t.maxRunup ?? 0)),
  }));
}

function schema(list: any[] | undefined): InputSchema[] {
  return (list ?? []).map((i) => ({ key: String(i.key), title: i.title, type: String(i.type), defval: i.defval, min: i.min, max: i.max, step: i.step, options: i.options, group: i.group, tooltip: i.tooltip }));
}

export class ChartController {
  chart: any = null;
  private handle: any = null;
  private requestedBars = 0;
  private runStarted = 0;
  private reportTimer: any = null;
  private latestRun: any = null;
  private buildGen = 0;
  private marketGen = 0;
  private offs: (() => void)[] = [];
  private firstAvailable = new Map<string, number>();
  private engine: PineWorkerEngine | null = null;

  async init(el: HTMLElement) {
    const bars = await this.barsFor(app.symbol.id, app.tf, app.range);
    this.chart = new Vela(el, {
      symbol: app.symbol.id,
      timeframe: app.tf,
      bars,
      live: true,
      theme: theme(),
      upColor: css('--up') || '#30d158',
      downColor: css('--down') || '#ff453a',
      animations: { liveBar: true, intro: { style: 'settle', duration: 700 } },
      drawings: { toolbar: true },
    });
    this.requestedBars = bars;
    // phones: start with the drawing toolbar folded so the chart gets the full width
    if (app.mobile) requestAnimationFrame(() => (el.querySelector('.vela-dtb-collapse') as HTMLElement | null)?.click());
    this.engine = new PineWorkerEngine();
    this.chart.registerEngine('pine', this.engine);
    for (const ex of ['BINANCE', 'BITSTAMP', 'COINBASE']) this.chart.data.registerProvider(ex.toLowerCase(), createProvider(ex));

    this.offs.push(this.chart.on('script:run', (run: any) => this.onRun(run)));
    this.offs.push(this.chart.on('history:progress', (p: any) => {
      const loaded = p?.loaded ?? p?.bars ?? 0;
      app.loadProgress = loaded ? `Loading history · ${loaded.toLocaleString()} bars` : 'Loading history';
    }));
    this.offs.push(this.chart.on('replay:step', (s: any) => { app.replay.cursor = s?.cursorTime ?? null; app.replay.remaining = s?.remaining ?? 0; }));
    this.offs.push(this.chart.on('replay:end', () => { app.replay = { active: false, playing: false, picking: false, cursor: null, remaining: 0 }; }));
    // replay start picking: a click (or tap) on the plot gives the open time of the bar under it
    this.offs.push(this.chart.renderer.onClick((e: { time: number | null }) => {
      if (app.replay.picking && e.time != null) void this.replayStart(e.time);
    }));
    this.offs.push(store.onBar((key, last) => {
      if (key === store.key(app.symbol.id, tfKey(app.tf))) app.price = last.c;
    }));

    await this.chart.ready();
    await this.restoreIndicators();
    for (const ev of ['indicator:added', 'indicator:removed', 'indicator:inputs', 'indicator:visibility']) {
      this.offs.push(this.chart.on(ev, () => this.saveIndicators()));
    }
    this.loadDrawings(app.symbol.id);
    const autosave = setInterval(() => this.saveDrawings(), 3000);
    this.offs.push(() => clearInterval(autosave));
    this.updateLoaded();
    this.refreshChange();
    // the newest chunk is on screen; the pill stays up while older history streams in
    const gen = this.marketGen;
    this.chart.historyComplete().then(() => {
      if (gen !== this.marketGen) return; // a market switch owns the loading state now
      app.loading = false;
      app.loadProgress = '';
      this.updateLoaded();
    });
  }

  private updateLoaded() {
    const bars = this.reportBars();
    app.barsLoaded = bars.length;
    app.firstBar = bars[0]?.t ?? null;
    const last = bars[bars.length - 1];
    if (last) app.price = last.c;
  }

  /** How many bars to request for a range (genesis-aware for "MAX"). */
  async barsFor(symbol: string, tf: string, range: Range): Promise<number> {
    const ms = tfMs(parseTf(tf));
    let span = RANGE_MS[range];
    if (!Number.isFinite(span)) {
      // the listing date is the same on every timeframe: ask once per symbol
      let first = this.firstAvailable.get(symbol);
      if (first == null) {
        try {
          first = (await api.candles({ symbol, tf, limit: 1 })).firstAvailable;
          this.firstAvailable.set(symbol, first);
        } catch {}
      }
      span = first != null ? Date.now() - first : 5 * 365.25 * 864e5;
    }
    return Math.max(300, Math.min(MAX_BARS, Math.ceil(span / ms) + 2));
  }

  async setMarket(opts: { symbol?: string; tf?: string; range?: Range }) {
    if (!this.chart) return;
    const symbol = opts.symbol ?? app.symbol.id;
    const tf = opts.tf ?? app.tf;
    const range = opts.range ?? app.range;
    const gen = ++this.marketGen;
    app.loading = true;
    app.loadProgress = 'Loading history';
    const bars = await this.barsFor(symbol, tf, range);
    if (gen !== this.marketGen) return; // superseded while resolving the depth
    this.requestedBars = bars;
    // A run still computing belongs to the old market and the worker cannot interrupt it: it
    // would finish first and delay the new run by its whole duration. The market switch restarts
    // every script session anyway, so drop the worker; the next execute spawns a fresh one.
    if (app.running) this.engine?.terminate();
    clearTimeout(this.reportTimer);
    this.reportTimer = null;
    if (this.handle) { app.running = true; this.runStarted = performance.now(); app.run = null; }
    const symbolChanged = symbol !== this.chart.market?.symbol;
    if (symbolChanged) this.saveDrawings();
    await this.chart.setMarket({ symbol, timeframe: tf, bars });
    if (gen !== this.marketGen) return;
    if (symbolChanged) this.loadDrawings(symbol);
    this.updateLoaded();
    if (opts.symbol) this.refreshChange();
    // setMarket resolves once the newest chunk is painted; older history keeps streaming in
    await this.chart.historyComplete();
    if (gen !== this.marketGen) return;
    app.loading = false;
    app.loadProgress = '';
    this.updateLoaded();
  }

  private async refreshChange() {
    try {
      const r = await api.candles({ symbol: app.symbol.id, tf: '1D', limit: 2 });
      const prev = r.bars.length >= 2 ? r.bars[r.bars.length - 2][4] : null;
      const last = r.bars[r.bars.length - 1]?.[4];
      if (prev && last) { app.change = ((last - prev) / prev) * 100; app.price ??= last; }
    } catch {}
  }

  setTheme() {
    if (!this.chart) return;
    this.chart.setTheme(theme());
  }

  resize() { this.chart?.resize(); }

  /** Run (or hot-swap) the editor script on the chart. */
  async run(source: string) {
    if (!this.chart) return;
    app.error = null;
    app.running = true;
    this.runStarted = performance.now();
    if (this.handle && this.chart.indicators().some((h: any) => h.id === MAIN_ID)) {
      const r = await this.handle.updateCode(source);
      if (!r.ok) { app.running = false; app.error = r.error?.message ?? String(r.error); return; }
      this.syncSchema();
      return;
    }
    const res = await this.chart.runIndicator(source, { id: MAIN_ID });
    if (!res.ok) { app.running = false; app.error = res.error?.message ?? String(res.error); this.handle = null; return; }
    this.handle = res.handle;
    this.handle.on('error', ({ error }: any) => { app.running = false; app.error = error?.message ?? String(error); });
    this.syncSchema();
  }

  private syncSchema() {
    if (!this.handle) return;
    app.inputs = schema(this.handle.inputs);
    app.props = schema(this.handle.props);
    const iv: Record<string, unknown> = {};
    for (const i of app.inputs) iv[i.key] = app.inputValues[i.key] ?? i.defval;
    app.inputValues = iv;
    const pv: Record<string, unknown> = {};
    for (const p of app.props) pv[p.key] = app.propValues[p.key] ?? p.defval;
    app.propValues = pv;
  }

  setInput(key: string, value: unknown) {
    if (!this.handle) return;
    app.inputValues[key] = value;
    app.running = true; this.runStarted = performance.now();
    this.handle.setInput(key, value);
  }

  setInputs(values: Record<string, unknown>) {
    if (!this.handle) return;
    // values may be keyed by title (optimizer): map to keys
    const byTitle = new Map(app.inputs.map((i) => [i.title ?? i.key, i.key]));
    const mapped: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(values)) mapped[byTitle.get(k) ?? k] = v;
    Object.assign(app.inputValues, mapped);
    app.running = true; this.runStarted = performance.now();
    this.handle.setInputs(mapped);
  }

  setProp(key: string, value: unknown) {
    if (!this.handle) return;
    app.propValues[key] = value;
    app.running = true; this.runStarted = performance.now();
    this.handle.setProp(key, value);
  }

  removeScript() {
    this.handle?.remove();
    this.handle = null;
    app.run = null;
    app.inputs = [];
    app.props = [];
  }

  addIndicator(source: string) {
    return this.chart?.runIndicator(source);
  }

  private reportBars() {
    const all = store.get(store.key(app.symbol.id, tfKey(app.tf)));
    return this.requestedBars && all.length > this.requestedBars ? all.slice(-this.requestedBars) : all;
  }

  private onRun(run: any) {
    if (run.id !== MAIN_ID) return;
    if (run.complete === false) return;
    this.latestRun = run;
    // Don't key this off run.cause: on a live chart a tick that lands while the script is still
    // computing relabels its result as 'tick' (and the stream's idle recomputes come back as
    // 'history'). What matters is whether the user is waiting for this result.
    if (app.running) {
      clearTimeout(this.reportTimer);
      this.reportTimer = null;
      this.buildFromRun(run, true);
      return;
    }
    // live refinements: refresh the report at most every 15 s, from the newest run
    if (this.reportTimer) return;
    this.reportTimer = setTimeout(() => {
      this.reportTimer = null;
      if (this.latestRun && !app.running) this.buildFromRun(this.latestRun, false);
    }, 15_000);
  }

  /** `timed`: the run the user was waiting for (its duration is shown and it counts as a trial). */
  private async buildFromRun(run: any, timed: boolean) {
    const ms = timed ? Math.round(performance.now() - this.runStarted) : app.run?.ms ?? 0;
    const build = ++this.buildGen;
    const bars = this.reportBars();
    if (run.kind === 'strategy' && run.strategy) {
      const raw = await run.trades();
      if (build !== this.buildGen) return; // a newer run is being reported
      const trades = convertTrades(raw);
      const ic = Number(run.strategy.initialCapital ?? 10_000);
      const report = buildReport(bars, trades, ic);
      app.run = { kind: 'strategy', title: run.title, report, trades, ms, bars: bars.length };
      if (timed) noteTrial();
    } else {
      app.run = { kind: 'indicator', title: run.title, report: null, trades: [], ms, bars: bars.length };
    }
    // only now: clearing it earlier left a gap with neither the spinner nor the new report
    if (timed) app.running = false;
    app.error = null;
    this.updateLoaded();
  }

  // ---------------------------------------------------------------- replay
  /** Enter (or leave) start picking: the next click on a bar starts the replay there. */
  replayPick(on: boolean) {
    if (!this.chart) return;
    if (on) {
      if (app.replay.playing) { this.chart.replay.pause(); app.replay.playing = false; }
      this.chart.drawings?.setTool?.(null); // the click must pick a bar, not place a drawing point
    }
    app.replay.picking = on;
  }

  /** Start the replay at `from` (or seek there when already replaying). Returns false if there
   *  would be nothing left to replay. */
  async replayStart(from: number): Promise<boolean> {
    if (!this.chart) return false;
    const b = this.chart.replay.bounds;
    if (b && from >= b.last) return false;
    app.replay.picking = false;
    await this.chart.replay.start({ from: b ? Math.max(from, b.first) : from });
    const st = this.chart.replay.state;
    app.replay = { active: true, playing: false, picking: false, cursor: st?.cursorTime ?? from, remaining: st?.remaining ?? 0 };
    return true;
  }
  replayStep() { this.chart?.replay.step(); }
  replayToggle(intervalMs = 400) {
    if (!this.chart) return;
    if (app.replay.playing) { this.chart.replay.pause(); app.replay.playing = false; }
    else { this.chart.replay.play(intervalMs); app.replay.playing = true; }
  }
  replaySpeed(ms: number) { if (app.replay.playing) this.chart?.replay.play(ms); }
  replayStop() { this.chart?.replay.stop(); app.replay = { active: false, playing: false, picking: false, cursor: null, remaining: 0 }; }

  // ---------------------------------------------------------------- indicators & drawings
  async nativeCatalog(): Promise<any[]> {
    try { return (await this.chart?.availableNativeIndicators()) ?? []; } catch { return []; }
  }
  addNative(type: string) { return this.chart?.addNativeIndicator(type); }
  activeIndicators(): any[] { return this.chart?.indicators() ?? []; }
  setDrawingTool(type: string | null) { this.chart?.drawings.setTool(type); }

  // The indicators the user added (built-in or Pine, with their inputs and visibility) are
  // kept across timeframe/symbol switches by the chart itself; this saves them across reloads.
  // The editor's script (hs-main) and the auto-added volume are not part of the list.
  private restoring = false;

  private saveIndicators() {
    if (!this.chart || this.restoring) return;
    const list = this.chart.indicators()
      .filter((h: any) => h.id !== MAIN_ID && h.nativeType !== 'volume')
      .map((h: any) => ({
        native: h.nativeType ?? undefined,
        source: h.nativeType ? undefined : h.source,
        inputs: typeof h.inputValues === 'function' ? h.inputValues() : undefined,
        props: typeof h.propValues === 'function' ? h.propValues() : undefined,
        visible: h.visible !== false,
      }))
      .filter((e: any) => e.native || e.source);
    try { localStorage.setItem(INDICATORS_KEY, JSON.stringify(list)); } catch {}
  }

  private async restoreIndicators() {
    let list: any[] = [];
    try { list = JSON.parse(localStorage.getItem(INDICATORS_KEY) ?? '[]'); } catch {}
    if (!Array.isArray(list) || !list.length) return;
    this.restoring = true;
    try {
      await Promise.all(list.map(async (e) => {
        try {
          let h: any = null;
          if (e.native) h = this.chart.addNativeIndicator(e.native, { inputs: e.inputs });
          else if (typeof e.source === 'string') {
            const r = await this.chart.runIndicator(e.source, { inputs: e.inputs, props: e.props });
            h = r.ok ? r.handle : null;
          }
          if (!h) return;
          if (e.native && e.props && Object.keys(e.props).length) h.setProps?.(e.props);
          if (e.visible === false) h.setVisible?.(false);
        } catch (err) { console.warn('indicator restore failed', err); }
      }));
    } finally { this.restoring = false; }
  }

  private overlayIds = new Set<string>();
  private overlaySig = '';
  private drawingsKey = '';
  private drawingsSaved = '';

  private userDrawings() {
    const doc = this.chart?.drawings.toJSON();
    if (doc && Array.isArray(doc.drawings)) doc.drawings = doc.drawings.filter((d: any) => !this.overlayIds.has(d.id));
    return doc;
  }

  /** Persist the user's drawings per symbol (overlays excluded). */
  saveDrawings() {
    if (!this.chart || !this.drawingsKey) return;
    try {
      const doc = this.userDrawings();
      const json = JSON.stringify(doc);
      if (json !== this.drawingsSaved) { localStorage.setItem(this.drawingsKey, json); this.drawingsSaved = json; }
    } catch {}
  }

  loadDrawings(symbol: string) {
    if (!this.chart) return;
    this.saveDrawings();
    this.drawingsKey = `hs.drawings.${symbol}`;
    try {
      const raw = localStorage.getItem(this.drawingsKey);
      const overlays = [...this.overlayIds];
      this.chart.drawings.clear();
      this.overlayIds.clear();
      this.overlaySig = '';
      void overlays;
      if (raw) this.chart.drawings.fromJSON(JSON.parse(raw));
      this.drawingsSaved = raw ?? '';
    } catch (e) { console.warn('drawings restore failed', e); }
  }

  /** Entry, TP/SL and resting orders of the selected demo account as locked lines. */
  syncOverlays(lines: { price: number; color: string; text: string; dashed?: boolean }[]) {
    if (!this.chart) return;
    const sig = JSON.stringify(lines);
    if (sig === this.overlaySig) return;
    this.overlaySig = sig;
    for (const id of this.overlayIds) { try { this.chart.drawings.remove(id); } catch {} }
    this.overlayIds.clear();
    const t = Date.now();
    for (const l of lines) {
      try {
        const d = this.chart.drawings.add('hline', {
          paneId: 'price',
          anchors: [{ time: t, price: l.price }],
          style: { lineColor: l.color, lineWidth: l.dashed ? 1 : 2, lineStyle: l.dashed ? 'dashed' : 'solid' },
          props: { text: l.text, showPrice: true },
          text: l.text,
        });
        if (d?.id) { this.overlayIds.add(d.id); this.chart.drawings.lock(d.id); }
      } catch (e) { console.warn('overlay failed', e); }
    }
  }

  destroy() { this.saveDrawings(); this.offs.forEach((o) => o()); this.chart?.destroy(); }
}

export const controller = new ChartController();
