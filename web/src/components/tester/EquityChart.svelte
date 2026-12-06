<script lang="ts">
  import { createChart, AreaSeries, LineSeries, BaselineSeries, type IChartApi, type UTCTimestamp } from 'lightweight-charts';
  import type { Report } from '../../../../shared/report.ts';
  import { app } from '../../lib/state.svelte.ts';

  let { report, showBH = true, showDD = true }: { report: Report; showBH?: boolean; showDD?: boolean } = $props();
  let host: HTMLDivElement;
  let chart: IChartApi | null = null;
  let eq: any, bh: any, dd: any;

  const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  function style() {
    if (!chart) return;
    const text = css('--chart-text'), grid = css('--chart-grid');
    chart.applyOptions({
      layout: { background: { color: 'transparent' }, textColor: text, fontFamily: 'Inter Variable, system-ui, sans-serif', fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: grid } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false },
      crosshair: { vertLine: { color: css('--hairline-strong'), labelBackgroundColor: css('--surface-solid') }, horzLine: { color: css('--hairline-strong'), labelBackgroundColor: css('--surface-solid') } },
    });
    const accent = css('--accent');
    eq?.applyOptions({ baseValue: { type: 'price', price: report.initialCapital }, topLineColor: css('--up'), topFillColor1: hex(css('--up'), 0.28), topFillColor2: hex(css('--up'), 0.02), bottomLineColor: css('--down'), bottomFillColor1: hex(css('--down'), 0.02), bottomFillColor2: hex(css('--down'), 0.28) });
    bh?.applyOptions({ color: hex(css('--text-2'), 0.7) });
    dd?.applyOptions({ lineColor: hex(css('--down'), 0.8), topColor: hex(css('--down'), 0.05), bottomColor: hex(css('--down'), 0.35) });
    void accent;
  }

  function hex(c: string, a: number) {
    if (c.startsWith('#') && (c.length === 7)) { const n = parseInt(c.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
    if (c.startsWith('rgba')) return c.replace(/,\s*[\d.]+\)$/, `,${a})`);
    if (c.startsWith('rgb(')) return c.replace('rgb(', 'rgba(').replace(')', `,${a})`);
    return c;
  }

  $effect(() => {
    chart = createChart(host, { autoSize: true, handleScale: { axisPressedMouseMove: false }, localization: { priceFormatter: (p: number) => Math.abs(p) >= 1e6 ? (p / 1e6).toFixed(2) + 'M' : p.toLocaleString('en-US', { maximumFractionDigits: 2 }) } });
    eq = chart.addSeries(BaselineSeries, { lineWidth: 2, priceLineVisible: false, lastValueVisible: true });
    bh = chart.addSeries(LineSeries, { lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    dd = chart.addSeries(AreaSeries, { lineWidth: 1, priceScaleId: 'dd', priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'custom', formatter: (p: number) => p.toFixed(1) + '%' } });
    chart.priceScale('dd').applyOptions({ scaleMargins: { top: 0.78, bottom: 0 }, visible: false });
    chart.priceScale('right').applyOptions({ scaleMargins: { top: 0.06, bottom: 0.26 } });
    style();
    return () => { chart?.remove(); chart = null; };
  });

  $effect(() => {
    if (!chart) return;
    const c = report.curve;
    const seen = new Set<number>();
    const pts = c.filter((p) => { const s = Math.floor(p[0] / 1000); if (seen.has(s)) return false; seen.add(s); return true; });
    eq.setData(pts.map((p) => ({ time: Math.floor(p[0] / 1000) as UTCTimestamp, value: p[1] })));
    bh.setData(showBH ? pts.map((p) => ({ time: Math.floor(p[0] / 1000) as UTCTimestamp, value: p[3] })) : []);
    dd.setData(showDD ? pts.map((p) => ({ time: Math.floor(p[0] / 1000) as UTCTimestamp, value: p[2] })) : []);
    style();
    chart.timeScale().fitContent();
  });

  $effect(() => { app.theme; const id = setTimeout(style, 50); return () => clearTimeout(id); });
</script>

<div class="eq" bind:this={host}></div>

<style>
  .eq { width: 100%; height: 100%; min-height: 160px; }
</style>
