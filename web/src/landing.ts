import './landing.css';

document.documentElement.classList.replace('no-js', 'js');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 2 : 0 });

// ---------------------------------------------------------------- agent tabs + copy
const tabs = [...document.querySelectorAll<HTMLButtonElement>('.tabs [role=tab]')];
function select(t: HTMLButtonElement) {
  for (const x of tabs) {
    const on = x === t;
    x.setAttribute('aria-selected', String(on));
    x.tabIndex = on ? 0 : -1;
    const panel = document.getElementById(x.getAttribute('aria-controls') ?? '');
    if (panel) panel.hidden = !on;
  }
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => select(t));
  t.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    const next = tabs[(i + d + tabs.length) % tabs.length];
    select(next); next.focus(); e.preventDefault();
  });
});
const status = document.querySelector<HTMLElement>('.copied');
document.querySelector<HTMLButtonElement>('.copy')?.addEventListener('click', async () => {
  const pre = document.querySelector<HTMLElement>('.term-sheet pre:not([hidden])');
  const text = (pre?.innerText ?? '').split('\n').map((l) => l.replace(/^\$ /, '')).join('\n').trim();
  try { await navigator.clipboard.writeText(text); if (status) status.textContent = 'Copied to the clipboard.'; }
  catch { if (status) status.textContent = 'Copy failed: select the text and copy it by hand.'; }
  setTimeout(() => { if (status) status.textContent = ''; }, 2400);
});

// ---------------------------------------------------------------- live market count
fetch('/api/v1/health').then((r) => r.json()).then((h) => {
  if (h?.symbols > 1000) document.querySelectorAll('[data-symbols]').forEach((el) => { el.textContent = h.symbols.toLocaleString('en-US'); });
}).catch(() => {});

// ---------------------------------------------------------------- Exhibit A
// The trades of the real Hindsight run quoted on the page (EMA Cross 21/55, BINANCE:BTCUSDT 1D,
// 0.1% commission): [entry day, exit day, won], days since the Unix epoch.
const TRADES: [number, number, number][] = [[17652,17670,0],[17737,17753,0],[17779,17780,0],[17955,18139,1],[18275,18331,0],[18382,18382,0],[18382,18518,1],[18525,18527,0],[18546,18763,1],[18842,18899,1],[18903,18966,1],[19077,19099,0],[19301,19306,0],[19371,19500,1],[19531,19587,0],[19638,19645,0],[19647,19846,1],[19861,19898,0],[19928,19940,0],[19990,20141,1],[20204,20331,1],[20347,20358,0],[20363,20379,0],[20561,20606,0],[20686,20686,0],[20686,20763,1]];
const DAY = 86_400_000;
const START = 1502928000000; // 17 Aug 2017, first BTCUSDT daily candle
const END = 1796515200000;   // 6 Dec 2026, end of the quoted run

type Bar = { t: number; c: number };
const canvas = document.getElementById('exhibit-chart') as HTMLCanvasElement | null;
const tip = document.getElementById('plot-tip') as HTMLDivElement | null;
const stamp = document.getElementById('stamp');
const css = getComputedStyle(document.documentElement);
const v = (name: string) => css.getPropertyValue(name).trim();

async function loadBars(): Promise<Bar[]> {
  const r = await fetch(`/api/v1/candles?symbol=BINANCE:BTCUSDT&tf=1D&from=${START}&to=${END}&limit=5000`);
  if (!r.ok) throw new Error(String(r.status));
  const d = await r.json();
  return (d.bars as number[][]).map(([t, , , , c]) => ({ t, c })).filter((b) => b.c > 0 && b.t <= END);
}

function land() { stamp?.classList.add('landed'); }

function draw(bars: Bar[]) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d')!;
  const ink = v('--ink'), ink3 = v('--ink-3'), rule = v('--rule'), uv = v('--uv'), pass = v('--pass'), fail = v('--fail');
  const font = `500 11px ${v('--mono')}`;
  const t0 = bars[0].t, t1 = bars[bars.length - 1].t;
  const lo = Math.log(Math.min(...bars.map((b) => b.c)) * 0.85), hi = Math.log(Math.max(...bars.map((b) => b.c)) * 1.08);
  const closes = bars.map((b) => b.c);
  const ema = (n: number) => { const k = 2 / (n + 1); const out: number[] = []; let e = 0;
    closes.forEach((x, i) => { e = i < n ? (e * i + x) / (i + 1) : x * k + e * (1 - k); out.push(e); }); return out; };
  const fast = ema(21), slow = ema(55);
  const spans = TRADES.map(([a, b, won]) => ({ a: a * DAY, b: b * DAY + DAY, won: !!won }));
  let W = 0, H = 0, progress = reduced ? 1 : 0, hover = -1;
  const pad = { l: 16, r: 70, t: 18, b: 30 };
  const X = (t: number) => pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r);
  const Y = (p: number) => pad.t + (1 - (Math.log(p) - lo) / (hi - lo)) * (H - pad.t - pad.b);

  function resize() {
    const r = canvas!.getBoundingClientRect(); const dpr = Math.min(devicePixelRatio || 1, 2);
    W = r.width; H = r.height; canvas!.width = Math.round(W * dpr); canvas!.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function frame() {
    ctx.clearRect(0, 0, W, H);
    const tNow = t0 + (t1 - t0) * progress;
    ctx.font = font; ctx.textBaseline = 'middle';
    // price grid, log scale
    for (const p of [1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000]) {
      if (Math.log(p) < lo || Math.log(p) > hi) continue;
      const y = Math.round(Y(p)) + 0.5;
      ctx.strokeStyle = rule; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke();
      ctx.fillStyle = ink3; ctx.textAlign = 'left'; ctx.fillText(p >= 1000 ? `${p / 1000}k` : String(p), W - pad.r + 10, y);
    }
    // year ticks
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const step = W < 560 ? 2 : 1;
    for (let y = 2018; y <= 2026; y += step) {
      const x = X(Date.UTC(y, 0, 1)); if (x < pad.l + 12 || x > W - pad.r - 12) continue;
      ctx.fillStyle = ink3; ctx.fillText(String(y), x, H - 9);
      ctx.strokeStyle = rule; ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, H - pad.b); ctx.lineTo(Math.round(x) + 0.5, H - pad.b + 5); ctx.stroke();
    }
    // trades: shaded spans, revealed with the trace
    for (const s of spans) {
      if (s.a > tNow) break;
      const x0 = X(s.a), x1 = Math.max(X(Math.min(s.b, tNow)), x0 + 1.5);
      const col = s.won ? pass : fail;
      ctx.globalAlpha = 0.11; ctx.fillStyle = col; ctx.fillRect(x0, pad.t, x1 - x0, H - pad.t - pad.b);
      ctx.globalAlpha = 1; ctx.fillRect(x0, H - pad.b - 3, x1 - x0, 3);
    }
    // EMA lines of the strategy: slow in grey, fast in the accent
    const line = (vals: number[], col: string, w: number, from: number) => {
      ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath();
      for (let i = from; i < bars.length && bars[i].t <= tNow; i++) { const x = X(bars[i].t), y = Y(vals[i]); if (i === from) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
    };
    line(slow, ink3, 1.5, 55);
    line(fast, uv, 1.75, 21);
    // price trace
    ctx.strokeStyle = ink; ctx.globalAlpha = 0.9; ctx.lineWidth = 1; ctx.lineJoin = 'round'; ctx.beginPath();
    let last = bars[0];
    for (let i = 0; i < bars.length && bars[i].t <= tNow; i++) {
      const b = bars[i]; const x = X(b.t), y = Y(b.c);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      last = b;
    }
    ctx.stroke(); ctx.globalAlpha = 1;
    // current price tag on the axis
    const ly = Y(last.c);
    ctx.fillStyle = uv; ctx.fillRect(W - pad.r + 4, ly - 9, pad.r - 6, 18);
    ctx.fillStyle = v('--uv-ink'); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(fmt(last.c), W - pad.r + 9, ly);
    // crosshair
    if (hover >= 0 && progress >= 1) {
      const x = Math.round(X(bars[hover].t)) + 0.5;
      ctx.strokeStyle = ink3; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, H - pad.b); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(X(bars[hover].t), Y(bars[hover].c), 3, 0, Math.PI * 2); ctx.fill();
    }
  }

  resize(); frame();
  new ResizeObserver(() => { resize(); frame(); }).observe(canvas);
  if (reduced) land();
  else {
    const start = performance.now(), dur = 1600;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / dur); progress = 1 - Math.pow(2, -10 * k); if (k >= 1) progress = 1;
      frame();
      if (k < 1) requestAnimationFrame(tick); else land();
    };
    requestAnimationFrame(tick);
  }

  canvas.addEventListener('pointermove', (e) => {
    if (!tip || progress < 1) return;
    const r = canvas.getBoundingClientRect(); const px = e.clientX - r.left;
    const t = t0 + ((px - pad.l) / (W - pad.l - pad.r)) * (t1 - t0);
    let i = Math.round((t - t0) / DAY); i = Math.max(0, Math.min(bars.length - 1, i));
    while (i > 0 && bars[i].t > t) i--;
    hover = i; frame();
    const b = bars[i];
    const s = spans.find((x) => b.t >= x.a && b.t < x.b);
    const date = new Date(b.t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    tip.hidden = false;
    tip.innerHTML = `<b>${date}</b> · close ${fmt(b.c)}<br>${s ? `in a trade that <span style="color:${s.won ? pass : fail}">${s.won ? 'won' : 'lost'}</span>` : 'flat'}`;
    tip.style.left = `${Math.min(Math.max(X(b.t), 110), W - 110)}px`;
    tip.style.top = `${Math.max(Y(b.c), 64)}px`;
  });
  canvas.addEventListener('pointerleave', () => { hover = -1; if (tip) tip.hidden = true; frame(); });
}

if (canvas) {
  loadBars()
    .then((bars) => { if (bars.length > 300) draw(bars); else throw new Error('few bars'); })
    .catch(() => { canvas.parentElement?.classList.add('fail'); land(); });
}
