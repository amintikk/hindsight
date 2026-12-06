import type { SymbolInfo, Trade } from '../../../shared/types.ts';
import type { Report } from '../../../shared/report.ts';
import { EXAMPLES } from '../../../shared/examples.ts';

function load<T>(k: string, d: T): T {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; }
}
export function save(k: string, v: unknown) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
}

export interface SavedScript { id: string; name: string; source: string; updated: number }

export interface InputSchema { key: string; title?: string; type: string; defval: unknown; min?: number; max?: number; step?: number; options?: unknown[]; group?: string; tooltip?: string }

export interface RunState {
  kind: 'strategy' | 'indicator';
  title: string;
  report: Report | null;
  trades: Trade[];
  ms: number;
  bars: number;
}

const DEFAULT_SYMBOL: SymbolInfo = {
  id: 'BINANCE:BTCUSDT', exchange: 'BINANCE', ticker: 'BTCUSDT', base: 'BTC', quote: 'USDT', type: 'spot',
  name: 'Bitcoin', rank: 1, mintick: 0.01, pricescale: 100,
  logo: 'https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png',
};

export type Range = 'MAX' | '5Y' | '1Y' | '6M' | '3M' | '1M';

/** Phone layout: one full-screen view at a time, switched from the bottom tab bar. */
const MOBILE_MQ = '(max-width: 760px)';
export type MobileView = 'chart' | 'panel' | 'results';

export const app = $state({
  symbol: load<SymbolInfo>('hs.symbol', DEFAULT_SYMBOL),
  tf: load<string>('hs.tf', '1D'),
  range: load<Range>('hs.range', 'MAX'),
  theme: load<'system' | 'dark' | 'light'>('hs.themePref', 'dark'),
  source: load<string>('hs.source', EXAMPLES[0].source),
  scriptId: load<string | null>('hs.scriptId', null),
  saved: load<SavedScript[]>('hs.saved', []),
  panelOpen: typeof window !== 'undefined' && window.innerWidth < 1000 ? false : load<boolean>('hs.panelOpen', true),
  panel: 'editor' as 'editor' | 'trade' | 'library' | 'settings',
  testerOpen: load<boolean>('hs.testerOpen', true),
  testerTab: 'overview' as 'overview' | 'performance' | 'trades' | 'returns' | 'robustness' | 'optimizer' | 'account',
  indicatorsOpen: false,
  searchOpen: false,
  agentsOpen: false,
  aboutOpen: false,
  running: false,
  loading: true,
  loadProgress: '',
  error: null as string | null,
  run: null as RunState | null,
  inputs: [] as InputSchema[],
  props: [] as InputSchema[],
  inputValues: {} as Record<string, unknown>,
  propValues: {} as Record<string, unknown>,
  price: null as number | null,
  change: null as number | null,
  firstBar: null as number | null,
  barsLoaded: 0,
  // picking: waiting for the user to click the bar (or choose the date) the replay starts from
  replay: { active: false, playing: false, picking: false, cursor: null as number | null, remaining: 0 },
  toast: null as { text: string; tone?: 'up' | 'down'; action?: { label: string; run: () => void } } | null,
  mobile: typeof window !== 'undefined' && matchMedia(MOBILE_MQ).matches,
  mview: 'chart' as MobileView,
  moreOpen: false,
});

if (typeof window !== 'undefined') {
  matchMedia(MOBILE_MQ).addEventListener('change', (e) => { app.mobile = e.matches; app.mview = 'chart'; app.moreOpen = false; });
}

/** Phone navigation: show the chart, a side-panel tab, or the strategy tester. */
export function go(view: MobileView, panel?: typeof app.panel) {
  if (panel) app.panel = panel;
  app.mview = view;
  app.moreOpen = false;
}

export function persist() {
  save('hs.symbol', app.symbol);
  save('hs.tf', app.tf);
  save('hs.range', app.range);
  save('hs.themePref', app.theme);
  save('hs.source', app.source);
  save('hs.scriptId', app.scriptId);
  save('hs.saved', app.saved);
  save('hs.panelOpen', app.panelOpen);
  save('hs.testerOpen', app.testerOpen);
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, tone?: 'up' | 'down', action?: { label: string; run: () => void }) {
  app.toast = { text, tone, action };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (app.toast = null), action ? 6000 : 3200);
}

export function applyTheme() {
  const root = document.documentElement;
  if (app.theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = app.theme;
  try { localStorage.setItem('hs.theme', app.theme === 'system' ? '' : app.theme); } catch {}
}

export function isDark() {
  if (app.theme === 'dark') return true;
  if (app.theme === 'light') return false;
  return matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Open the strategy tester (bottom dock on desktop, full screen on phones). */
export function showTester(tab?: typeof app.testerTab) {
  if (tab) app.testerTab = tab;
  if (app.mobile) go('results');
  else app.testerOpen = true;
}

/** Open a side-panel tab (right column on desktop, full screen on phones). */
export function showPanel(panel: typeof app.panel) {
  if (app.mobile) go('panel', panel);
  else { app.panel = panel; app.panelOpen = true; }
}
