import './landing.css';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 2 : 0 });

// ---------------------------------------------------------------- scroll reveal + sticky nav
const io = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
}, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
document.querySelectorAll('.reveal').forEach((el, i) => {
  (el as HTMLElement).style.transitionDelay = `${Math.min(i % 6, 5) * 60}ms`;
  io.observe(el);
});
const nav = document.querySelector('.nav');
const onScroll = () => nav?.classList.toggle('scrolled', scrollY > 8);
addEventListener('scroll', onScroll, { passive: true }); onScroll();

// ---------------------------------------------------------------- spotlight on cards
document.querySelectorAll<HTMLElement>('.card').forEach((c) => c.addEventListener('pointermove', (e) => {
  const r = c.getBoundingClientRect();
  c.style.setProperty('--mx', `${e.clientX - r.left}px`); c.style.setProperty('--my', `${e.clientY - r.top}px`);
}));

// ---------------------------------------------------------------- agent tabs + copy
const tabs = document.querySelectorAll<HTMLButtonElement>('.tabs [role=tab]');
tabs.forEach((t) => t.addEventListener('click', () => {
  tabs.forEach((x) => x.setAttribute('aria-selected', String(x === t)));
  document.querySelectorAll<HTMLElement>('.term pre').forEach((p) => { p.hidden = p.dataset.panel !== t.dataset.tab; });
}));
document.querySelector<HTMLButtonElement>('.copy')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  const pre = document.querySelector<HTMLElement>('.term pre:not([hidden])');
  const text = (pre?.innerText ?? '').split('\n').map((l) => l.replace(/^\$ /, '')).join('\n').trim();
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied ✓'; btn.classList.add('done'); }
  catch { btn.textContent = 'Select & copy'; }
  setTimeout(() => { btn.textContent = 'Copy'; btn.classList.remove('done'); }, 1800);
});

// ---------------------------------------------------------------- live market count
fetch('/api/v1/health').then((r) => r.json()).then((h) => {
  if (h?.symbols > 1000) document.querySelectorAll('[data-symbols]').forEach((el) => { el.textContent = h.symbols.toLocaleString('en-US'); });
}).catch(() => {});

// ---------------------------------------------------------------- hero chart: real BTC/USD weekly candles since 2011
type Bar = { t: number; o: number; h: number; l: number; c: number };
const canvas = document.getElementById('hero-chart') as HTMLCanvasElement | null;
const tip = document.getElementById('chart-tip') as HTMLDivElement | null;

function ema(v: number[], n: number) {
  const k = 2 / (n + 1); const out: number[] = []; let e = v[0];
  v.forEach((x, i) => { e = i === 0 ? x : x * k + e * (1 - k); out.push(e); });
  return out;
}

async function loadBars(): Promise<Bar[]> {
  const r = await fetch('/api/v1/candles?symbol=BITSTAMP:BTCUSD&tf=1W&from=1313625600000&limit=1500');
  if (!r.ok) throw new Error(String(r.status));
  const d = await r.json();
  return (d.bars as number[][]).map(([t, o, h, l, c]) => ({ t, o, h, l, c })).filter((b) => b.l > 0);
}

function drawChart(bars: Bar[]) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d')!;
  const closes = bars.map((b) => b.c);
  const f = ema(closes, 21), s = ema(closes, 55);
  const sig: { i: number; buy: boolean }[] = [];
  for (let i = 56; i < bars.length; i++) {
    if (f[i - 1] <= s[i - 1] && f[i] > s[i]) sig.push({ i, buy: true });
    if (f[i - 1] >= s[i - 1] && f[i] < s[i]) sig.push({ i, buy: false });
  }
  const lo = Math.log(Math.min(...bars.map((b) => b.l))), hi = Math.log(Math.max(...bars.map((b) => b.h)));
  let W = 0, H = 0, progress = reduced ? 1 : 0, hover = -1;
  const pad = { l: 14, r: 64, t: 44, b: 26 };
  const X = (i: number) => pad.l + (i + 0.5) * ((W - pad.l - pad.r) / bars.length);
  const Y = (p: number) => pad.t + (1 - (Math.log(p) - lo) / (hi - lo)) * (H - pad.t - pad.b);

  function resize() {
    const r = canvas!.getBoundingClientRect(); const dpr = Math.min(devicePixelRatio || 1, 2);
    W = r.width; H = r.height; canvas!.width = W * dpr; canvas!.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function frame() {
    ctx.clearRect(0, 0, W, H);
    const n = Math.max(1, Math.floor(bars.length * progress));
    // grid + log price labels
    ctx.font = '500 11px ui-monospace, SF Mono, Menlo, monospace'; ctx.textBaseline = 'middle';
    for (const p of [10, 100, 1000, 10000, 100000]) {
      if (Math.log(p) < lo || Math.log(p) > hi) continue;
      const y = Y(p); ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke();
      ctx.fillStyle = 'rgba(235,235,245,0.4)'; ctx.fillText('$' + fmt(p), W - pad.r + 8, y);
    }
    ctx.textBaseline = 'alphabetic';
    let lastYear = 0; const every = W < 640 ? 4 : 2;
    bars.forEach((b, i) => {
      const yr = new Date(b.t).getUTCFullYear();
      if (yr !== lastYear && (yr - 2011) % every === 0) { ctx.fillStyle = 'rgba(235,235,245,0.32)'; ctx.fillText(String(yr), X(i) - 12, H - 8); }
      lastYear = yr;
    });
    // area under close
    const g = ctx.createLinearGradient(0, pad.t, 0, H - pad.b);
    g.addColorStop(0, 'rgba(123,108,255,0.28)'); g.addColorStop(1, 'rgba(123,108,255,0)');
    ctx.beginPath(); ctx.moveTo(X(0), H - pad.b);
    for (let i = 0; i < n; i++) ctx.lineTo(X(i), Y(bars[i].c));
    ctx.lineTo(X(n - 1), H - pad.b); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
    // candles
    const bw = Math.max(1, ((W - pad.l - pad.r) / bars.length) * 0.62);
    for (let i = 0; i < n; i++) {
      const b = bars[i]; const up = b.c >= b.o; const x = X(i);
      ctx.strokeStyle = ctx.fillStyle = up ? 'rgba(48,209,88,0.85)' : 'rgba(255,69,58,0.85)';
      ctx.beginPath(); ctx.moveTo(x, Y(b.h)); ctx.lineTo(x, Y(b.l)); ctx.lineWidth = 1; ctx.stroke();
      const y1 = Y(Math.max(b.o, b.c)), y2 = Y(Math.min(b.o, b.c));
      ctx.fillRect(x - bw / 2, y1, bw, Math.max(1, y2 - y1));
    }
    // EMAs
    for (const [line, col] of [[f, '#64b5ff'], [s, '#ff9f0a']] as const) {
      ctx.beginPath(); for (let i = 0; i < n; i++) i ? ctx.lineTo(X(i), Y(line[i])) : ctx.moveTo(X(i), Y(line[i]));
      ctx.strokeStyle = col; ctx.lineWidth = 1.8; ctx.stroke();
    }
    // signals
    for (const { i, buy } of sig) {
      if (i >= n) break;
      const x = X(i), y = buy ? Y(bars[i].l) + 12 : Y(bars[i].h) - 12;
      ctx.fillStyle = buy ? '#30d158' : '#ff453a';
      ctx.beginPath();
      if (buy) { ctx.moveTo(x, y - 5); ctx.lineTo(x + 5, y + 4); ctx.lineTo(x - 5, y + 4); }
      else { ctx.moveTo(x, y + 5); ctx.lineTo(x + 5, y - 4); ctx.lineTo(x - 5, y - 4); }
      ctx.fill();
    }
    // last price tag
    const last = bars[n - 1]; const ly = Y(last.c);
    ctx.fillStyle = '#7b6cff'; ctx.beginPath(); ctx.roundRect(W - pad.r + 2, ly - 10, pad.r - 6, 20, 6); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(fmt(last.c), W - pad.r + 7, ly); ctx.textBaseline = 'alphabetic';
    // crosshair
    if (hover >= 0 && progress >= 1) {
      const x = X(hover); ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(x, pad.t - 10); ctx.lineTo(x, H - pad.b); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  resize(); frame();
  new ResizeObserver(() => { resize(); frame(); }).observe(canvas);
  if (!reduced) {
    const t0 = performance.now(); const dur = 2600;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur); progress = 1 - Math.pow(1 - k, 3); frame();
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect(); const px = e.clientX - r.left;
    const i = Math.round((px - pad.l) / ((W - pad.l - pad.r) / bars.length) - 0.5);
    if (i < 0 || i >= bars.length || !tip) return;
    hover = i; frame();
    const b = bars[i]; const d = new Date(b.t).toISOString().slice(0, 10);
    tip.hidden = false;
    tip.innerHTML = `<b>${d}</b><br>O ${fmt(b.o)} · H ${fmt(b.h)}<br>L ${fmt(b.l)} · C <span style="color:${b.c >= b.o ? '#30d158' : '#ff453a'}">${fmt(b.c)}</span>`;
    tip.style.left = `${Math.min(Math.max(X(i), 90), W - 90)}px`; tip.style.top = `${Math.max(Y(b.h), 70)}px`;
  });
  canvas.addEventListener('pointerleave', () => { hover = -1; if (tip) tip.hidden = true; frame(); });

  const lastEl = document.querySelector('[data-last]');
  if (lastEl) lastEl.textContent = `$${fmt(bars[bars.length - 1].c)}`;
}

// draw when the hero is near the viewport (it is, on load), after fonts settle
if (canvas) {
  loadBars().then((bars) => { if (bars.length > 60) drawChart(bars); else throw new Error('few bars'); })
    .catch(() => { canvas.closest('.chart-box')?.classList.add('chart-fail'); });
}
