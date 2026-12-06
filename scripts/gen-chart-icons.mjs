#!/usr/bin/env node
// Generates web/src/lib/chart/icons.gen.ts: the chart (Vela) icon set redrawn in the
// same style as the rest of the UI (Lucide, 24px grid, 2px round stroke).
// Lucide paths are read from the installed @lucide/svelte package, so the chart
// always matches the app's icon version. Run: npm run icons:chart
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lucideDir = join(root, 'node_modules/@lucide/svelte/dist/icons');

const attrs = (o) => Object.entries(o).map(([k, v]) => `${k}="${v}"`).join(' ');
function lucide(name, extra = {}) {
  const src = readFileSync(join(lucideDir, `${name}.svelte`), 'utf8');
  const m = src.match(/__iconData = (\{.*?\});\n/s);
  if (!m) throw new Error(`no icon data in ${name}`);
  return JSON.parse(m[1]).node.map(([tag, a]) => `<${tag} ${attrs({ ...a, ...extra })}/>`).join('');
}
const filled = (name) => lucide(name, { fill: 'currentColor' });

// Small building blocks for the custom glyphs.
const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="2" fill="currentColor" stroke="none"/>`;
const dots = (...pts) => pts.map(([x, y]) => dot(x, y)).join('');
const p = (d, extra = '') => `<path d="${d}"${extra ? ' ' + extra : ''}/>`;
const soft = 'fill="currentColor" fill-opacity=".22"';
const dashed = 'stroke-dasharray="2 3.5"';
const pencil = p('M4 20l1-4 9.5-9.5 3 3L8 19Z') + p('m12.5 8.5 3 3');

// Registry icons (Vela's registerIcon ids): toolbar, legends, menus, dialogs.
const registry = {
  // chart styles: drawn without axes, like the originals
  'style-candles': p('M8 3v3M8 16v5M16 3v2M16 15v4') + `<rect x="5" y="6" width="6" height="10" rx="1"/>` + `<rect x="13" y="5" width="6" height="10" rx="1" fill="currentColor"/>`,
  'style-bars': p('M8 4v16M5 8h3M8 16h3M16 3v15M13 6h3M16 14h3'),
  'style-line': p('m3 17 5-6 4 4 9-10'),
  'style-linemarkers': p('m3 17 5-6 4 4 9-10') + dots([3, 17], [8, 11], [12, 15], [21, 5]),
  'style-stepline': p('M3 18h4v-6h5v3h4V6h5'),
  'style-area': p('m3 15 5-6 4 4 9-9') + p('m3 15 5-6 4 4 9-9v16H3Z', `${soft} stroke="none"`),
  'style-baseline': p('M3 12h18', dashed) + p('m3 16 4-7 4 5 4-9 6 8'),
  'style-columns': p('M5 20v-5M10 20V8M15 20v-8M20 20V4'),
  'style-heikinashi': p('M8 4v3M8 15v4M16 6v3M16 17v3') + `<rect x="5" y="7" width="6" height="8" rx="1" ${soft}/>` + `<rect x="13" y="9" width="6" height="8" rx="1" fill="currentColor"/>`,
  indicators: lucide('activity'),
  undo: lucide('undo-2'),
  redo: lucide('redo-2'),
  objects: lucide('layers'),
  clock: lucide('clock'),
  calendar: lucide('calendar'),
  datawindow: lucide('table-properties'),
  camera: lucide('camera'),
  gear: lucide('settings'),
  search: lucide('search'),
  bell: lucide('bell'),
  'market-open': lucide('sun'),
  'market-pre': lucide('sunrise'),
  'market-post': lucide('sunset'),
  'market-extended': lucide('sun-moon'),
  'market-closed': lucide('moon'),
  'market-holiday': lucide('calendar-off'),
  'chevron-right': lucide('chevron-right'),
  'chevron-left': lucide('chevron-left'),
  'chevron-down': lucide('chevron-down'),
  'chevron-up': lucide('chevron-up'),
  'chevrons-right': lucide('chevrons-right'),
  'chevrons-left': lucide('chevrons-left'),
  replay: lucide('rewind'),
  check: lucide('check'),
  close: lucide('x'),
  pin: lucide('pin'),
  'pin-filled': filled('pin'),
  eye: lucide('eye'),
  'eye-off': lucide('eye-off'),
  lock: lucide('lock'),
  unlock: lucide('lock-open'),
  trash: lucide('trash'),
  group: lucide('group'),
  ungroup: lucide('ungroup'),
  clone: lucide('copy'),
  'arrow-up': lucide('arrow-up'),
  'arrow-down': lucide('arrow-down'),
  'move-vertical': lucide('move-vertical'),
  move: lucide('move'),
  pen: lucide('pencil'),
  wave: p('m3 16 4.5-8 4.5 8 4.5-8L21 16'),
  'folder-plus': lucide('folder-plus'),
  'folder-minus': lucide('folder-minus'),
  collapse: lucide('square-minus'),
  expand: lucide('square-plus'),
  plus: lucide('plus'),
  minus: lucide('minus'),
  maximize: lucide('maximize'),
  restore: lucide('minimize'),
  star: lucide('star'),
  'star-filled': filled('star'),
  grip: lucide('grip-vertical'),
  kebab: lucide('ellipsis-vertical'),
  burger: lucide('menu'),
  info: lucide('info'),
  help: lucide('circle-question-mark'),
  reset: lucide('rotate-ccw'),
  'circle-check': lucide('circle-check'),
  'circle-info': lucide('info'),
  'circle-plus': lucide('circle-plus'),
  'triangle-alert': lucide('triangle-exclamation-point'),
  'circle-x': lucide('circle-x'),
  loader: lucide('loader-circle'),
  'pane-collapse': lucide('minimize-2'),
  'pane-expand': lucide('maximize-2'),
  cursor: lucide('mouse-pointer-2'),
  ruler: lucide('ruler'),
  magnet: lucide('magnet'),
  eraser: lucide('eraser'),
  'pen-lock': pencil + `<rect x="14" y="17" width="8" height="5" rx="1"/>` + p('M16 17v-1.5a2 2 0 0 1 4 0V17'),
  'pen-sync': pencil + p('M14.5 18.5a3.5 3.5 0 0 1 6.3-2.1') + p('M21 14v2.5h-2.5') + p('M21.5 18.5a3.5 3.5 0 0 1-6.3 2.1') + p('M15 23v-2.5h2.5'),
  brush: lucide('brush'),
  bucket: lucide('paint-bucket'),
  type: lucide('type'),
  bold: p('M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8'),
  italic: lucide('italic'),
  'price-delta': lucide('arrow-up-down'),
  'date-delta': lucide('arrow-left-right'),
  'bring-front': lucide('bring-to-front'),
  'send-back': lucide('send-to-back'),
  'r-squared': `<text x="2.5" y="17.5" font-size="14" font-weight="600" font-family="Inter Variable, Inter, system-ui, sans-serif" fill="currentColor" stroke="none">R²</text>`,
  bands: p('M3 6c4-2 7 2 10 0s5-2 8-1') + p('M3 12c4-2 7 2 10 0s5-2 8-1', dashed) + p('M3 18c4-2 7 2 10 0s5-2 8-1'),
};

// Drawing tool icons (registerDrawingType metas, keyed by type). Line tools show their
// anchor points; anything missing here keeps Vela's glyph with the stroke normalised.
const fib = (ys, x2 = 21) => ys.map((y) => `M3 ${y}h${x2 - 3}`).join('');
const drawings = {
  trendline: p('M5 19 19 5') + dots([5, 19], [19, 5]),
  hline: p('M3 12h18') + dot(12, 12),
  ray: p('M6 18 21 5') + dot(6, 18),
  extendedline: p('M3 21 21 3') + dots([8, 16], [16, 8]),
  vline: p('M12 3v18') + dot(12, 12),
  hray: p('M6 12h15') + dot(6, 12),
  crossline: p('M3 12h18M12 3v18') + dot(12, 12),
  infoline: p('M4 20l8-8') + dots([4, 20], [12, 12]) + `<rect x="13" y="3" width="8" height="6" rx="1.5"/>`,
  trendangle: p('M4 19 19 6') + p('M4 19h16', dashed) + p('M11 19a7 7 0 0 0-1.7-4.6') + dots([4, 19], [19, 6]),
  box: `<rect x="4" y="6" width="16" height="12" rx="2"/>`,
  text: lucide('type'),
  callout: lucide('message-square'),
  note: lucide('sticky-note'),
  pricenote: `<rect x="11" y="4" width="10" height="7" rx="1.5"/>` + p('M11 9.5 5 17') + dot(4.5, 17.5),
  comment: lucide('message-circle'),
  pricelabel: lucide('tag'),
  signpost: lucide('signpost'),
  parallelchannel: p('M3 13 21 5M3 20l18-8') + dots([3, 13], [21, 5]),
  disjointchannel: p('M3 6l18 4M3 19l18-5') + dots([3, 6], [21, 10]),
  flattopbottom: p('M3 6h18M3 19l18-8') + dots([3, 19], [21, 11]),
  regressionchannel: p('M3 9l18-5M3 20l18-5') + p('M3 14.5l18-5', dashed),
  pitchfork: dot(4, 12) + p('M4 12h6M10 5v14M10 5h11M10 12h11M10 19h11'),
  schiffpitchfork: dot(4, 17) + p('M4 17l6-5M10 5v14M10 5h11M10 12h11M10 19h11'),
  modifiedschiffpitchfork: dot(5, 15) + p('M5 15l5-3M10 5v14M10 5h11M10 12h11M10 19h11'),
  insidepitchfork: dot(4, 12) + p('M4 12h6M10 7v10M10 7h11M10 12h11M10 17h11'),
  arrow: lucide('arrow-up-right'),
  ellipse: `<ellipse cx="12" cy="12" rx="9" ry="6"/>`,
  triangle: lucide('triangle'),
  polyline: p('m3 17 6-8 4 5 8-9') + dots([3, 17], [9, 9], [13, 14], [21, 5]),
  freehand: lucide('signature'),
  highlighter: lucide('highlighter'),
  circle: `<circle cx="12" cy="12" r="8.5"/>` + dot(12, 12),
  rotatedrect: p('M4.5 14.5 9 5.5l10.5 5-4.5 9Z'),
  path: p('m3 19 5-7 4 3 8-10') + p('M15 5h5v5'),
  arc: p('M4 18a8 8 0 0 1 16 0') + dots([4, 18], [20, 18]),
  curve: p('M4 19C6 6 18 6 20 19') + dots([4, 19], [20, 19]),
  arrowmarkup: lucide('arrow-big-up'),
  arrowmarkdown: lucide('arrow-big-down'),
  flagmark: lucide('flag'),
  iconstamp: lucide('sticker'),
  fibretracement: p(fib([4, 9, 14, 20])),
  fibextension: p(fib([4, 9])) + p(fib([14, 20], 14)) + p('M17 14l4 6', dashed),
  fibextensiontrend: p('M3 20l5-9 4 5') + p('M14 4h7M14 10h7M14 16h7'),
  fibfan: p('M4 20 20 4M4 20l16-9M4 20l16-4') + dot(4, 20),
  fibtimezones: p('M3 4v16M6 4v16M10 4v16M17 4v16'),
  fibchannel: p('M3 11l18-8M3 16l18-8M3 21l18-8'),
  fibspeedfan: p('M4 20 20 4M4 20l16-8M4 20l8-16M4 4v16h16') + dot(4, 20),
  trendfibtime: p('M3 20l5-11') + p('M11 4v16M15 4v16M20 4v16'),
  fibcircles: `<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="9.5"/>`,
  fibarcs: p('M8 20a4 4 0 0 1 8 0M4 20a8 8 0 0 1 16 0') + dot(12, 20),
  fibwedge: p('M4 20h16M4 20 15 5') + p('M12 20a8 8 0 0 0-3.2-6.4M17 20a13 13 0 0 0-5.2-10.4'),
  fibspiral: p('M13 12a2 2 0 1 1-2-2 4 4 0 0 1 4 4 6 6 0 0 1-9 5.2 9 9 0 0 1 .5-15'),
  gannfan: p('M4 20h16M4 20l16-7M4 20 20 6M4 20l7-16M4 20V4') + dot(4, 20),
  gannbox: `<rect x="4" y="4" width="16" height="16" rx="2"/>` + p('M4 12h16M12 4v16'),
  gannsquare: `<rect x="4" y="4" width="16" height="16" rx="2"/>` + p('M4 20 20 4M4 20l16-8M4 20l8-16'),
  xabcd: p('m3 18 4-11 4 7 4-9 6 11') + dots([3, 18], [7, 7], [11, 14], [15, 5], [21, 16]),
  abcd: p('m3 17 6-10 6 8 6-10') + dots([3, 17], [9, 7], [15, 15], [21, 5]),
  elliottimpulse: p('m3 19 4-8 3 4 5-10 3 4 3-3'),
  elliottcorrection: p('m3 7 6 10 4-5 8 8'),
  headshoulders: p('m3 18 3-6 3 4 3-11 3 11 3-4 3 6'),
  gartley: p('m3 18 4-11 4 7 4-9 6 11') + p('M3 18l18-2', dashed),
  bat: p('m3 18 4-12 4 9 4-11 6 12') + p('M3 18l18-2', dashed),
  butterfly: p('m3 16 4-10 4 8 4-10 6 15') + p('M3 16l18 3', dashed),
  crab: p('m3 15 4-10 4 9 4-8 6 13') + p('M3 15l18 4', dashed),
  shark: p('m3 17 4-7 4 9 4-15 6 11') + p('M3 17l18-2', dashed),
  cypher: p('m3 18 4-11 4 6 4-10 6 12') + p('M3 18l18-3', dashed),
  datepricerange: `<rect x="3" y="3" width="18" height="18" rx="2" ${dashed}/>` + p('M8 16 16 8M11 8h5v5'),
  position: `<rect x="4" y="3" width="16" height="18" rx="2"/>` + p('M4 11h16') + `<rect x="4" y="3" width="16" height="8" rx="2" ${soft} stroke="none"/>`,
  magnifier: lucide('zoom-in'),
  anchoredvwap: p('M5 3v18') + p('M5 16c4 0 5-9 8-9s3 5 8 3') + dot(5, 16),
  fixedrangevp: p('M4 4v16M4 7h10M4 11h15M4 15h8M4 19h12'),
  fairvaluegap: p('M6 15v6M12 3v18M18 2v6') + `<rect x="3" y="9" width="18" height="6" rx="1.5" ${soft}/>`,
  orderblock: p('M7 4v3M7 17v3') + `<rect x="4" y="7" width="6" height="10" rx="1"/>` + `<rect x="10" y="9" width="11" height="6" rx="1" ${soft}/>`,
  liquidity: p('M3 7h11', dashed) + p('m17 4 4 4m0-4-4 4') + p('m3 20 5-6 4 3 5-7'),
};

const out = `// Generated by scripts/gen-chart-icons.mjs from @lucide/svelte. Do not edit by hand.
export const REGISTRY_ICONS: Record<string, string> = ${JSON.stringify(registry, null, 2)};

export const DRAWING_ICONS: Record<string, string> = ${JSON.stringify(drawings, null, 2)};
`;
writeFileSync(join(root, 'web/src/lib/chart/icons.gen.ts'), out);
console.log(`chart icons: ${Object.keys(registry).length} registry, ${Object.keys(drawings).length} drawing`);
