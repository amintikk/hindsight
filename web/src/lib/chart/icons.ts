// Makes the chart's icons (Vela) match the rest of the UI (Lucide, 24px grid, 2px stroke).
//
// Vela keeps its icon registry in a page-wide Map (globalThis[Symbol.for('@luxalgo/vela-ui')]
// ['icons@1']) and many toolbar buttons read it once, when the module loads. So this file must
// be imported BEFORE anything imports '@luxalgo/vela' (see main.ts): it creates the Map first,
// filled with our icons, and ignores Vela's later attempts to overwrite them. Icons we do not
// redraw keep Vela's shape with the stroke weight normalised to ours.
// Drawing tools carry their icon in their own registry; restyleDrawings() re-registers them.
import { DRAWING_ICONS, REGISTRY_ICONS } from './icons.gen.ts';

const ROOT = Symbol.for('@luxalgo/vela-ui');
const KEY = 'icons@1';

export const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

/** Same visual weight as Lucide's 2/24 for Vela's 16px (1.2) and 24px (1.8) glyphs. */
function normalise(markup: string) {
  if (/viewBox="0 0 16 16"/.test(markup)) return markup.replace(/stroke-width="1\.2"/, 'stroke-width="1.35"');
  return markup.replace(/stroke-width="1\.8"/, 'stroke-width="2"');
}

class IconRegistry extends Map<string, string> {
  set(id: string, markup: string) {
    if (REGISTRY_ICONS[id] !== undefined && this.has(id)) return this;
    return super.set(id, normalise(markup));
  }
}

function install() {
  const g = globalThis as any;
  const bag = g[ROOT] ?? (g[ROOT] = Object.create(null));
  if (bag[KEY] instanceof IconRegistry) return;
  const reg = new IconRegistry();
  for (const [id, markup] of (bag[KEY] as Map<string, string> | undefined) ?? []) reg.set(id, markup);
  for (const [id, body] of Object.entries(REGISTRY_ICONS)) Map.prototype.set.call(reg, id, svg(body));
  bag[KEY] = reg;
}
install();

type DrawingMeta = { type: string; icon: string };
/** Call once after '@luxalgo/vela' has loaded, before the first chart is created. */
export function restyleDrawings(list: () => DrawingMeta[], register: (meta: any) => void) {
  for (const meta of list()) {
    const body = DRAWING_ICONS[meta.type];
    const icon = body !== undefined ? svg(body) : normalise(meta.icon);
    if (icon !== meta.icon) register({ ...meta, icon });
  }
}
