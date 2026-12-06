import { StreamLanguage, HighlightStyle, syntaxHighlighting, indentUnit } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import type { CompletionContext, Completion } from '@codemirror/autocomplete';

const KEYWORDS = new Set(['if', 'else', 'for', 'to', 'by', 'in', 'while', 'switch', 'var', 'varip', 'import', 'export', 'method', 'type', 'enum', 'and', 'or', 'not', 'return', 'break', 'continue', 'as']);
const TYPES = new Set(['int', 'float', 'bool', 'string', 'color', 'series', 'simple', 'const', 'input', 'label', 'line', 'box', 'table', 'array', 'matrix', 'map', 'linefill', 'polyline', 'chart.point']);
const CONSTANTS = new Set(['true', 'false', 'na', 'open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'time', 'time_close', 'bar_index', 'last_bar_index', 'timenow']);
const NAMESPACES = new Set(['ta', 'math', 'str', 'array', 'matrix', 'map', 'strategy', 'request', 'input', 'color', 'plot', 'shape', 'location', 'size', 'label', 'line', 'box', 'table', 'position', 'barstate', 'syminfo', 'timeframe', 'session', 'chart', 'display', 'format', 'currency', 'extend', 'xloc', 'yloc', 'hline', 'barmerge', 'order', 'alert', 'log', 'runtime', 'dayofweek', 'text', 'font', 'scale', 'adjustment', 'earnings', 'dividends', 'splits', 'polyline', 'linefill', 'ticker']);

export const pineLanguage = StreamLanguage.define({
  name: 'pine',
  startState: () => ({}),
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match('//')) { stream.skipToEnd(); return stream.string.includes('@version') ? 'meta' : 'comment'; }
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^'(?:[^'\\]|\\.)*'?/)) return 'string';
    if (stream.match(/^#[0-9a-fA-F]{6,8}\b/)) return 'color';
    if (stream.match(/^\d+(\.\d+)?([eE][-+]?\d+)?/) || stream.match(/^\.\d+/)) return 'number';
    if (stream.match(/^(=>|:=|==|!=|<=|>=|\?|:|\+=|-=|\*=|\/=|%=)/)) return 'operator';
    if (stream.match(/^[+\-*/%<>=]/)) return 'operator';
    const m = stream.match(/^[A-Za-z_][\w]*/) as RegExpMatchArray | null;
    if (m) {
      const w = m[0];
      if (KEYWORDS.has(w)) return 'keyword';
      if (CONSTANTS.has(w)) return 'atom';
      if (NAMESPACES.has(w) && stream.peek() === '.') return 'namespace';
      if (TYPES.has(w)) return 'typeName';
      if (stream.match(/^\s*\(/, false)) return 'function';
      if (stream.string.charAt(stream.start - 1) === '.') return 'property';
      return 'variable';
    }
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: '//' } },
  tokenTable: { meta: t.meta, namespace: t.namespace, color: t.color, property: t.propertyName, function: t.function(t.variableName), typeName: t.typeName },
});

export const pineHighlight = HighlightStyle.define([
  { tag: t.comment, color: 'var(--cm-comment)', fontStyle: 'italic' },
  { tag: t.meta, color: 'var(--cm-meta)' },
  { tag: t.keyword, color: 'var(--cm-keyword)', fontWeight: '600' },
  { tag: t.string, color: 'var(--cm-string)' },
  { tag: t.number, color: 'var(--cm-number)' },
  { tag: t.color, color: 'var(--cm-number)' },
  { tag: t.atom, color: 'var(--cm-atom)' },
  { tag: t.namespace, color: 'var(--cm-namespace)' },
  { tag: t.typeName, color: 'var(--cm-type)' },
  { tag: t.function(t.variableName), color: 'var(--cm-function)' },
  { tag: t.propertyName, color: 'var(--cm-function)' },
  { tag: t.operator, color: 'var(--cm-operator)' },
]);

const FUNCS: Record<string, string[]> = {
  ta: ['sma', 'ema', 'rma', 'wma', 'vwma', 'hma', 'alma', 'swma', 'linreg', 'rsi', 'macd', 'stoch', 'atr', 'tr', 'bb', 'bbw', 'kc', 'kcw', 'dmi', 'adx', 'supertrend', 'sar', 'cci', 'mfi', 'mom', 'roc', 'cmo', 'tsi', 'wpr', 'obv', 'vwap', 'pvt', 'accdist', 'crossover', 'crossunder', 'cross', 'highest', 'lowest', 'highestbars', 'lowestbars', 'pivothigh', 'pivotlow', 'change', 'cum', 'stdev', 'variance', 'dev', 'median', 'mode', 'percentrank', 'percentile_linear_interpolation', 'correlation', 'barssince', 'valuewhen', 'rising', 'falling', 'cog', 'range'],
  strategy: ['entry', 'exit', 'close', 'close_all', 'order', 'cancel', 'cancel_all', 'long', 'short', 'position_size', 'position_avg_price', 'equity', 'netprofit', 'openprofit', 'closedtrades', 'opentrades', 'wintrades', 'losstrades', 'initial_capital', 'percent_of_equity', 'fixed', 'cash', 'commission.percent', 'commission.cash_per_order', 'commission.cash_per_contract', 'max_drawdown', 'grossprofit', 'grossloss'],
  math: ['abs', 'max', 'min', 'round', 'floor', 'ceil', 'sqrt', 'pow', 'log', 'log10', 'exp', 'sign', 'avg', 'sum', 'random', 'round_to_mintick', 'pi', 'e', 'sin', 'cos', 'tan', 'todegrees', 'toradians'],
  input: ['int', 'float', 'bool', 'string', 'source', 'timeframe', 'symbol', 'session', 'color', 'price', 'time', 'enum', 'text_area'],
  request: ['security', 'security_lower_tf'],
  str: ['tostring', 'tonumber', 'format', 'length', 'contains', 'replace', 'split', 'substring', 'upper', 'lower', 'startswith', 'endswith', 'pos', 'trim'],
  array: ['new_float', 'new_int', 'new_bool', 'new_string', 'from', 'push', 'pop', 'shift', 'unshift', 'get', 'set', 'size', 'sum', 'avg', 'max', 'min', 'sort', 'slice', 'includes', 'indexof', 'clear', 'concat', 'copy', 'stdev', 'median'],
  color: ['new', 'rgb', 'red', 'green', 'blue', 'orange', 'yellow', 'purple', 'aqua', 'white', 'black', 'gray', 'silver', 'teal', 'lime', 'navy', 'fuchsia', 'maroon', 'olive'],
  barstate: ['isfirst', 'islast', 'ishistory', 'isrealtime', 'isconfirmed', 'isnew'],
  syminfo: ['tickerid', 'ticker', 'mintick', 'currency', 'basecurrency', 'timezone', 'pointvalue'],
  timeframe: ['period', 'multiplier', 'isintraday', 'isdaily', 'isweekly', 'ismonthly', 'in_seconds', 'change'],
  plot: ['style_line', 'style_linebr', 'style_stepline', 'style_histogram', 'style_columns', 'style_area', 'style_circles', 'style_cross'],
  shape: ['triangleup', 'triangledown', 'circle', 'cross', 'xcross', 'diamond', 'square', 'arrowup', 'arrowdown', 'labelup', 'labeldown', 'flag'],
  location: ['abovebar', 'belowbar', 'top', 'bottom', 'absolute'],
  label: ['new', 'set_text', 'set_xy', 'delete', 'style_label_up', 'style_label_down', 'style_none'],
  line: ['new', 'set_xy1', 'set_xy2', 'delete', 'style_solid', 'style_dashed', 'style_dotted'],
  box: ['new', 'set_lefttop', 'set_rightbottom', 'delete'],
  table: ['new', 'cell', 'clear', 'delete'],
};
const GLOBALS = ['indicator', 'strategy', 'plot', 'plotshape', 'plotchar', 'plotarrow', 'plotcandle', 'plotbar', 'hline', 'fill', 'bgcolor', 'barcolor', 'alert', 'alertcondition', 'nz', 'na', 'fixnan', 'timestamp', 'year', 'month', 'dayofmonth', 'dayofweek', 'hour', 'minute', 'library', 'max_bars_back'];

export function pineCompletions(ctx: CompletionContext) {
  const ns = ctx.matchBefore(/[A-Za-z_]+\.[\w.]*$/);
  if (ns) {
    const [space, ...rest] = ns.text.split('.');
    const list = FUNCS[space];
    if (!list) return null;
    return { from: ns.from + space.length + 1, options: list.map((label): Completion => ({ label, type: /^[a-z_]+$/.test(label) && !['long', 'short'].includes(label) ? 'function' : 'constant' })), validFor: /^[\w.]*$/ };
  }
  const word = ctx.matchBefore(/[A-Za-z_]\w*$/);
  if (!word || (word.from === word.to && !ctx.explicit)) return null;
  const options: Completion[] = [
    ...GLOBALS.map((label) => ({ label, type: 'function' })),
    ...Object.keys(FUNCS).map((label) => ({ label, type: 'namespace' })),
    ...[...KEYWORDS].map((label) => ({ label, type: 'keyword' })),
    ...[...CONSTANTS].map((label) => ({ label, type: 'variable' })),
  ];
  return { from: word.from, options, validFor: /^\w*$/ };
}

export const pineIndent = indentUnit.of('    ');
export const pineSyntax = syntaxHighlighting(pineHighlight);
