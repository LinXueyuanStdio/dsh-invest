/** 编辑器内置策略。菜单参数、输入表单与回测使用同一组 Pine 声明。 */
type Parameter = readonly [key: string, label: string, value: number, kind?: 'float' | 'level'];

export function pineTemplates(locale: 'zh' | 'en') {
  const pick = (zh: string, en: string) => locale === 'zh' ? zh : en;
  const fast = pick('快线周期', 'Fast length');
  const slow = pick('慢线周期', 'Slow length');
  const length = pick('计算周期', 'Length');
  const width = pick('通道倍数', 'Channel multiplier');
  const atr = pick('ATR 周期', 'ATR length');

  function strategy(id: string, title: string, rule: string, params: readonly Parameter[], logic: string) {
    const inputs = params.map(([key, label, value, kind]) => {
      const type = kind === 'float' ? 'float' : 'int';
      const bounds = kind === 'float' ? 'minval=0.1, step=0.1' : kind === 'level' ? 'minval=1, maxval=99' : 'minval=1';
      return `${key} = input.${type}(${value}, "${label}", ${bounds})`;
    });
    return {
      id, title, rule,
      hint: params.map(([, , value]) => value).join(' / '),
      source: [
        '//@version=6', '// ' + rule,
        `strategy("${title}", overlay=true, initial_capital=100000)`,
        '', ...inputs, '', logic, '',
        'if enterLong', '    strategy.entry("L", strategy.long)',
        'if exitLong', '    strategy.close("L")',
      ].join('\n'),
    };
  }

  return [
    strategy('sma', pick('双均线示例', 'SMA crossover'),
      pick('快线上穿慢线开多，下穿平仓。', 'Buy when the fast SMA crosses above the slow SMA. Exit on the reverse cross.'),
      [['fastLength', fast, 10], ['slowLength', slow, 30]],
      `fast = ta.sma(close, fastLength)
slow = ta.sma(close, slowLength)
enterLong = ta.crossover(fast, slow)
exitLong = ta.crossunder(fast, slow)
plot(fast, "Fast SMA", color=color.orange)
plot(slow, "Slow SMA", color=color.blue)`),
    strategy('ema', pick('EMA 趋势回调', 'EMA pullback'),
      pick('快线在慢线上方时，收盘价重新上穿快线开多，跌破慢线平仓。', 'In an uptrend, buy a recovery above the fast EMA. Exit below the slow EMA.'),
      [['fastLength', fast, 20], ['slowLength', slow, 50]],
      `fast = ta.ema(close, fastLength)
slow = ta.ema(close, slowLength)
recover = ta.crossover(close, fast)
enterLong = fast > slow and recover
exitLong = close < slow
plot(fast, "Fast EMA", color=color.orange)
plot(slow, "Slow EMA", color=color.blue)`),
    strategy('macd', pick('MACD 金叉', 'MACD crossover'),
      pick('MACD 上穿信号线开多，下穿平仓。', 'Buy when MACD crosses above its signal line. Exit on the reverse cross.'),
      [['fastLength', fast, 12], ['slowLength', slow, 26], ['signalLength', pick('信号周期', 'Signal length'), 9]],
      `macdLine = ta.ema(close, fastLength) - ta.ema(close, slowLength)
signalLine = ta.ema(macdLine, signalLength)
enterLong = ta.crossover(macdLine, signalLine)
exitLong = ta.crossunder(macdLine, signalLine)`),
    strategy('rsi', pick('RSI 超卖反弹', 'RSI rebound'),
      pick('RSI 向上脱离超卖区开多，达到离场阈值平仓。', 'Buy when RSI crosses out of oversold territory. Exit at the target RSI.'),
      [['length', length, 14], ['oversold', pick('超卖阈值', 'Oversold'), 30, 'level'], ['target', pick('离场阈值', 'Exit RSI'), 55, 'level']],
      `strength = ta.rsi(close, length)
enterLong = ta.crossover(strength, oversold)
exitLong = strength >= target`),
    strategy('stoch', pick('随机指标交叉', 'Stochastic crossover'),
      pick('平滑后的 K 线上穿 D 线开多，下穿平仓。', 'Buy when smoothed %K crosses above %D. Exit on the reverse cross.'),
      [['length', length, 14], ['smoothK', pick('K 平滑周期', 'K smoothing'), 3], ['smoothD', pick('D 平滑周期', 'D smoothing'), 3]],
      `k = ta.sma(ta.stoch(close, high, low, length), smoothK)
d = ta.sma(k, smoothD)
enterLong = ta.crossover(k, d)
exitLong = ta.crossunder(k, d)`),
    strategy('bollinger', pick('布林带均值回归', 'Bollinger reversion'),
      pick('收盘价从下轨下方回到带内开多，回升至中轨平仓。', 'Buy a recovery above the lower band. Exit at the middle band.'),
      [['length', length, 20], ['mult', pick('标准差倍数', 'Std. deviations'), 2, 'float']],
      `basis = ta.sma(close, length)
lower = basis - mult * ta.stdev(close, length)
recover = ta.crossover(close, lower)
enterLong = recover and close < basis
exitLong = close >= basis
plot(basis, "Basis", color=color.blue)
plot(lower, "Lower band", color=color.orange)`),
    strategy('donchian', pick('唐奇安通道突破', 'Donchian breakout'),
      pick('收盘价突破前期最高价开多，跌破前期最低价平仓。通道不含当前 K 线。', 'Buy a close above the prior high. Exit below the prior low. Both exclude the current bar.'),
      [['entryLength', pick('突破周期', 'Entry length'), 20], ['exitLength', pick('离场周期', 'Exit length'), 10]],
      `upper = ta.highest(high, entryLength)[1]
lower = ta.lowest(low, exitLength)[1]
enterLong = close > upper
exitLong = close < lower
plot(upper, "Prior high", color=color.blue)
plot(lower, "Prior low", color=color.orange)`),
    strategy('keltner', pick('肯特纳通道突破', 'Keltner breakout'),
      pick('收盘价向上突破 EMA 加 ATR 构成的上轨开多，跌破中轨平仓。', 'Buy a breakout above the EMA plus an ATR multiple. Exit below the EMA.'),
      [['length', pick('EMA 周期', 'EMA length'), 20], ['atrLength', atr, 10], ['mult', width, 1.5, 'float']],
      `basis = ta.ema(close, length)
upper = basis + mult * ta.atr(atrLength)
enterLong = ta.crossover(close, upper)
exitLong = close < basis
plot(basis, "Basis", color=color.blue)
plot(upper, "Upper band", color=color.orange)`),
    strategy('volume', pick('放量突破', 'Volume breakout'),
      pick('放量突破前期最高价开多，跌破收盘均线平仓。均量和前高均不含当前 K 线。', 'Buy a breakout on above-average volume. Exit below the SMA. Prior highs and volume exclude the current bar.'),
      [['length', pick('突破与均线周期', 'Breakout and SMA length'), 20], ['volumeMult', pick('放量倍数', 'Volume multiplier'), 1.5, 'float']],
      `priorHigh = ta.highest(high, length)[1]
priorVolume = ta.sma(volume, length)[1]
basis = ta.sma(close, length)
enterLong = close > priorHigh and volume > priorVolume * volumeMult
exitLong = close < basis
plot(priorHigh, "Prior high", color=color.blue)
plot(basis, "SMA", color=color.orange)`),
  ];
}

/** 未指定语言的旧版编辑器也从同一份模板新建。 */
export const DEFAULT_PINE = pineTemplates('zh')[0]!.source;
