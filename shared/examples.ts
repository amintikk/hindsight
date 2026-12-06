export interface Example { id: string; name: string; kind: 'strategy' | 'indicator'; description: string; source: string }

export const EXAMPLES: Example[] = [
  {
    id: 'ema-cross',
    name: 'EMA Cross',
    kind: 'strategy',
    description: 'Trend following with two exponential moving averages. Long on golden cross, flat on death cross.',
    source: `//@version=6
strategy("EMA Cross", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=100, commission_type=strategy.commission.percent, commission_value=0.1)

fastLen = input.int(21, "Fast length", minval=1)
slowLen = input.int(55, "Slow length", minval=2)

fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)

if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if ta.crossunder(fast, slow)
    strategy.close("Long")

plot(fast, "Fast", color.new(#0a84ff, 0), 2)
plot(slow, "Slow", color.new(#ff9f0a, 0), 2)
`,
  },
  {
    id: 'rsi-reversion',
    name: 'RSI Mean Reversion',
    kind: 'strategy',
    description: 'Buys oversold dips above the 200 EMA, with ATR-based stop loss and take profit.',
    source: `//@version=6
strategy("RSI Mean Reversion", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=50, commission_type=strategy.commission.percent, commission_value=0.1)

rsiLen   = input.int(14, "RSI length", minval=2)
oversold = input.int(30, "Oversold", minval=1, maxval=50)
atrMult  = input.float(2.0, "Stop (ATR)", step=0.25)
rr       = input.float(1.5, "Reward / risk", step=0.25)

trend = ta.ema(close, 200)
rsi   = ta.rsi(close, rsiLen)
atr   = ta.atr(14)

if close > trend and ta.crossover(rsi, oversold) and strategy.position_size == 0
    stop = close - atr * atrMult
    strategy.entry("Long", strategy.long)
    strategy.exit("Exit", "Long", stop=stop, limit=close + (close - stop) * rr)

plot(trend, "EMA 200", color.new(#8e8e93, 0), 2)
plotshape(ta.crossover(rsi, oversold) and close > trend, "Signal", shape.triangleup, location.belowbar, color.new(#30d158, 0), size=size.tiny)
`,
  },
  {
    id: 'supertrend',
    name: 'Supertrend Long/Short',
    kind: 'strategy',
    description: 'Always in the market, flipping long and short with the Supertrend direction.',
    source: `//@version=6
strategy("Supertrend Long/Short", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=100, commission_type=strategy.commission.percent, commission_value=0.05)

atrLen = input.int(10, "ATR length", minval=1)
factor = input.float(3.0, "Factor", step=0.1)

[st, dir] = ta.supertrend(factor, atrLen)

if ta.change(dir) < 0
    strategy.entry("Long", strategy.long)
if ta.change(dir) > 0
    strategy.entry("Short", strategy.short)

plot(dir < 0 ? st : na, "Up", color.new(#30d158, 0), 2, plot.style_linebr)
plot(dir > 0 ? st : na, "Down", color.new(#ff453a, 0), 2, plot.style_linebr)
`,
  },
  {
    id: 'bb-breakout',
    name: 'Bollinger Breakout',
    kind: 'strategy',
    description: 'Volatility breakout above the upper band with a trailing stop measured in ATR.',
    source: `//@version=6
strategy("Bollinger Breakout", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=100, commission_type=strategy.commission.percent, commission_value=0.1)

len   = input.int(20, "Length", minval=2)
mult  = input.float(2.0, "Deviations", step=0.1)
trail = input.float(3.0, "Trailing stop (ATR)", step=0.25)

[mid, upper, lower] = ta.bb(close, len, mult)
atr = ta.atr(14)

if ta.crossover(close, upper)
    strategy.entry("Long", strategy.long)
strategy.exit("Trail", "Long", trail_points=atr * trail / syminfo.mintick, trail_offset=atr * trail / syminfo.mintick)

p1 = plot(upper, "Upper", color.new(#0a84ff, 30))
p2 = plot(lower, "Lower", color.new(#0a84ff, 30))
plot(mid, "Basis", color.new(#8e8e93, 0))
fill(p1, p2, color.new(#0a84ff, 92))
`,
  },
  {
    id: 'macd-mtf',
    name: 'MACD with Daily Filter',
    kind: 'strategy',
    description: 'MACD crossovers confirmed by the daily trend through request.security.',
    source: `//@version=6
strategy("MACD with Daily Filter", overlay=false, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=100, commission_type=strategy.commission.percent, commission_value=0.1)

htf      = input.timeframe("D", "Filter timeframe")
trendLen = input.int(50, "Filter EMA", minval=2)

[macd, signal, hist] = ta.macd(close, 12, 26, 9)
htfUp = request.security(syminfo.tickerid, htf, close > ta.ema(close, trendLen), lookahead=barmerge.lookahead_off)

if ta.crossover(macd, signal) and htfUp
    strategy.entry("Long", strategy.long)
if ta.crossunder(macd, signal)
    strategy.close("Long")

plot(macd, "MACD", color.new(#0a84ff, 0), 2)
plot(signal, "Signal", color.new(#ff9f0a, 0), 2)
plot(hist, "Histogram", hist >= 0 ? color.new(#30d158, 40) : color.new(#ff453a, 40), style=plot.style_columns)
`,
  },
  {
    id: 'donchian-turtle',
    name: 'Donchian Turtle',
    kind: 'strategy',
    description: 'Classic channel breakout with pyramiding and a shorter exit channel.',
    source: `//@version=6
strategy("Donchian Turtle", overlay=true, pyramiding=3, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=30, commission_type=strategy.commission.percent, commission_value=0.1)

entryLen = input.int(55, "Entry channel", minval=2)
exitLen  = input.int(20, "Exit channel", minval=2)

hi = ta.highest(high, entryLen)[1]
lo = ta.lowest(low, exitLen)[1]

if close > hi
    strategy.entry("Long", strategy.long)
if close < lo
    strategy.close_all()

plot(hi, "Entry", color.new(#30d158, 0), 1, plot.style_stepline)
plot(lo, "Exit", color.new(#ff453a, 0), 1, plot.style_stepline)
`,
  },
  {
    id: 'auto-fibonacci',
    name: 'Auto Fibonacci',
    kind: 'indicator',
    description: 'Retracement and extension levels of the latest swing, redrawn automatically. For manual Fibonacci use the drawing toolbar.',
    source: `//@version=6
indicator("Auto Fibonacci", overlay=true, max_lines_count=60, max_labels_count=60)

len    = input.int(144, "Swing lookback", minval=10)
showEx = input.bool(true, "Show extensions")

hi     = ta.highest(high, len)
lo     = ta.lowest(low, len)
hiBar  = ta.highestbars(high, len)
loBar  = ta.lowestbars(low, len)
upMove = hiBar > loBar

var lines  = array.new_line()
var labels = array.new_label()

if barstate.islast
    while array.size(lines) > 0
        line.delete(array.pop(lines))
    while array.size(labels) > 0
        label.delete(array.pop(labels))
    levels = array.from(0.0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0)
    if showEx
        array.push(levels, 1.272)
        array.push(levels, 1.618)
    rng = hi - lo
    for i = 0 to array.size(levels) - 1
        lv = array.get(levels, i)
        p  = upMove ? hi - rng * lv : lo + rng * lv
        c  = lv == 0.618 ? #ff9f0a : lv == 0.5 ? #8e8e93 : color.new(#0a84ff, 25)
        array.push(lines, line.new(bar_index - len, p, bar_index + 8, p, color=c, width=lv == 0.618 ? 2 : 1))
        array.push(labels, label.new(bar_index + 8, p, str.tostring(lv, "0.000") + "   " + str.tostring(p, format.mintick), style=label.style_label_left, color=color.new(color.black, 100), textcolor=c, size=size.small))
`,
  },
  {
    id: 'pivot-points',
    name: 'Pivot Points',
    kind: 'indicator',
    description: 'Classic floor pivots (P, R1-R3, S1-S3) from the previous day, week or month.',
    source: `//@version=6
indicator("Pivot Points", overlay=true)

tf = input.timeframe("D", "Pivot timeframe")
[ph, pl, pc] = request.security(syminfo.tickerid, tf, [high[1], low[1], close[1]], lookahead=barmerge.lookahead_on)

pp = (ph + pl + pc) / 3
r1 = 2 * pp - pl
s1 = 2 * pp - ph
r2 = pp + (ph - pl)
s2 = pp - (ph - pl)
r3 = ph + 2 * (pp - pl)
s3 = pl - 2 * (ph - pp)

plot(pp, "P", #8e8e93, 2, plot.style_stepline)
plot(r1, "R1", color.new(#ff453a, 20), 1, plot.style_stepline)
plot(r2, "R2", color.new(#ff453a, 40), 1, plot.style_stepline)
plot(r3, "R3", color.new(#ff453a, 60), 1, plot.style_stepline)
plot(s1, "S1", color.new(#30d158, 20), 1, plot.style_stepline)
plot(s2, "S2", color.new(#30d158, 40), 1, plot.style_stepline)
plot(s3, "S3", color.new(#30d158, 60), 1, plot.style_stepline)
`,
  },
  {
    id: 'trend-dashboard',
    name: 'Trend Dashboard',
    kind: 'indicator',
    description: 'Indicator with a table summarising trend, momentum and volatility on the last bar.',
    source: `//@version=6
indicator("Trend Dashboard", overlay=true)

ema50  = ta.ema(close, 50)
ema200 = ta.ema(close, 200)
rsi    = ta.rsi(close, 14)
atrPct = ta.atr(14) / close * 100

plot(ema50, "EMA 50", color.new(#0a84ff, 0), 2)
plot(ema200, "EMA 200", color.new(#bf5af2, 0), 2)

var table t = table.new(position.top_right, 2, 3, bgcolor=color.new(#1c1c1e, 10), border_width=0)
if barstate.islast
    t.cell(0, 0, "Trend", text_color=color.gray)
    t.cell(1, 0, ema50 > ema200 ? "Bullish" : "Bearish", text_color=ema50 > ema200 ? #30d158 : #ff453a)
    t.cell(0, 1, "RSI", text_color=color.gray)
    t.cell(1, 1, str.tostring(rsi, "#.0"), text_color=color.white)
    t.cell(0, 2, "ATR %", text_color=color.gray)
    t.cell(1, 2, str.tostring(atrPct, "#.00"), text_color=color.white)
`,
  },
];
