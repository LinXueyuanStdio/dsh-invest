/**
 * 数据源层的单测:CSV 解析 + `user-file` provider + 通用注册表。
 *
 * 这一层刻意**不碰网络、不碰真实文件系统**:provider 的 IO 是从
 * {@link ProviderPorts} 递进去的,所以测试递一个假的就够。这不是为了让测试好写,
 * 而是那句红线("不许绕过服务面自己取数")的收益之一 —— 约束写在类型里,
 * 于是"绕过"这件事在测试里也做不到。
 */

import { describe, expect, it } from 'vitest';
import { epochMs } from '../../src/shared/market/time.ts';
import { instrumentId } from '../../src/shared/market/ids.ts';
import { createRegistry } from '../../src/shared/registry.ts';
import { planProvider, type ProviderDescriptor } from '../../src/shared/market/coverage.ts';
import { parseBarCsv, createUserFileProvider, type ProviderPorts } from '../../src/host/providers/index.ts';
import type { SeriesRequest } from '../../src/shared/market/series.ts';

/** 一份能用的 CSV。 */
const CSV = [
  'eventTime,open,high,low,close,volume',
  '2020-01-03,100.8,102,100.2,101.5,110000',
  '2020-01-02,100.1,101,99.5,100.8,123456',
].join('\n');

/** 造一个假的 ports。 */
function makePorts(options: {
  readonly text?: string;
  readonly readThrows?: unknown;
  readonly at?: number;
} = {}): ProviderPorts & { readonly warnings: string[] } {
  const warnings: string[] = [];
  return {
    warnings,
    readTextFile: async () => {
      if (options.readThrows !== undefined) throw options.readThrows;
      return options.text ?? CSV;
    },
    getJson: async () => ({}),
    now: () => epochMs(options.at ?? 1_700_000_000_000),
    warn: (message) => { warnings.push(message); },
  };
}

/** 一个指向上面那份 CSV 的 provider。 */
function makeProvider(ports: ProviderPorts, patch: Partial<Parameters<typeof createUserFileProvider>[0]> = {}) {
  return createUserFileProvider({
    id: 'user:my-csv',
    label: { zh: '我的 CSV', en: 'My CSV' },
    instrumentId: instrumentId('inst-1'),
    venue: 'SSE',
    assetClass: 'equity',
    resolution: '1d',
    fields: ['open', 'high', 'low', 'close', 'volume'],
    filePath: '/tmp/bars.csv',
    ...patch,
  }, ports);
}

/** 一次读取请求。 */
function request(patch: Partial<SeriesRequest> = {}): SeriesRequest {
  return {
    instrumentId: instrumentId('inst-1'),
    resolution: '1d',
    asOf: { kind: 'latest' },
    fields: ['close'],
    range: {},
    ...patch,
  };
}

describe('CSV 解析', () => {
  it('按表头取列,并按时间升序返回(行序无关)', () => {
    const bars = parseBarCsv(CSV, ['close']);
    expect(bars.map((bar) => bar.eventTime)).toEqual([
      Date.parse('2020-01-02'), Date.parse('2020-01-03'),
    ]);
    expect(bars[0]).toEqual({
      eventTime: Date.parse('2020-01-02'),
      open: 100.1, high: 101, low: 99.5, close: 100.8, volume: 123456,
    });
  });

  it('可选列缺席时字段保持缺席(而不是 0)', () => {
    const bars = parseBarCsv('eventTime,open,high,low,close\n2020-01-02,1,2,0.5,1.5', ['close']);
    expect(bars[0]).toEqual({
      eventTime: Date.parse('2020-01-02'), open: 1, high: 2, low: 0.5, close: 1.5,
    });
    expect('volume' in (bars[0] as object)).toBe(false);
  });

  it('amount 与 openInterest 列存在时被读进来', () => {
    const text = 'eventTime,open,high,low,close,amount,openInterest\n2020-01-02,1,2,0.5,1.5,999,42';
    expect(parseBarCsv(text, ['close'])).toEqual([{
      eventTime: Date.parse('2020-01-02'),
      open: 1, high: 2, low: 0.5, close: 1.5, amount: 999, openInterest: 42,
    }]);
  });

  it('CRLF 与空行都容错', () => {
    const text = 'eventTime,open,high,low,close\r\n2020-01-02,1,2,0.5,1.5\r\n\r\n';
    expect(parseBarCsv(text, ['close'])).toHaveLength(1);
  });

  it('epoch 毫秒也接受', () => {
    const bars = parseBarCsv('eventTime,open,high,low,close\n1700000000000,1,2,0.5,1.5', ['close']);
    expect(bars[0]?.eventTime).toBe(1_700_000_000_000);
  });

  it('带 Z 的 ISO-8601 也接受', () => {
    const bars = parseBarCsv('eventTime,open,high,low,close\n2020-01-02T03:04:05Z,1,2,0.5,1.5', ['close']);
    expect(bars[0]?.eventTime).toBe(Date.parse('2020-01-02T03:04:05Z'));
  });

  it('空文件、缺必需列、未知列都要报错 —— 静默忽略的代价远高于报错', () => {
    expect(() => parseBarCsv('', ['close'])).toThrow('文件是空的');
    expect(() => parseBarCsv('eventTime,open,high,low\n2020-01-02,1,2,0.5', ['close'])).toThrow('缺少必需的列 close');
    expect(() => parseBarCsv('eventTime,open,high,low,close,closee\n2020-01-02,1,2,0.5,1.5,9', ['close']))
      .toThrow('未知的列 "closee"');
  });

  it('这次读取要的列文件里没有 ⇒ 报错(而不是静默给 undefined)', () => {
    expect(() => parseBarCsv('eventTime,open,high,low,close\n2020-01-02,1,2,0.5,1.5', ['volume']))
      .toThrow('需要 volume 这一列');
  });

  it('单元格数量与表头不符 ⇒ 报错(带行号)', () => {
    expect(() => parseBarCsv('eventTime,open,high,low,close\n2020-01-02,1,2,0.5', ['close']))
      .toThrow('第 2 行:有 4 个单元格');
  });

  it('坏时间戳分三种:格式不对 / 格式对着但日期不存在', () => {
    expect(() => parseBarCsv('eventTime,open,high,low,close\n昨天,1,2,0.5,1.5', ['close']))
      .toThrow('既不是 epoch 毫秒');
    expect(() => parseBarCsv('eventTime,open,high,low,close\n2020-13-01,1,2,0.5,1.5', ['close']))
      .toThrow('不是一个真实存在的时刻');
  });

  it('坏数字:空单元格与非有限数分别报', () => {
    expect(() => parseBarCsv('eventTime,open,high,low,close\n2020-01-02,,2,0.5,1.5', ['close']))
      .toThrow('open 是空的');
    expect(() => parseBarCsv('eventTime,open,high,low,close\n2020-01-02,1,2,0.5,abc', ['close']))
      .toThrow('close "abc" 不是有限数');
  });

  it('同一时刻出现两次 ⇒ 报错(用户文件里的重复是数据错误,不是"取最后一根")', () => {
    const text = 'eventTime,open,high,low,close\n2020-01-02,1,2,0.5,1.5\n2020-01-02,1,2,0.5,1.6';
    expect(() => parseBarCsv(text, ['close'])).toThrow('出现了两次');
  });
});

describe('user-file provider', () => {
  it('描述符声明了它只服务一个标的、一个频率', () => {
    const provider = makeProvider(makePorts());
    expect(provider.descriptor).toMatchObject({
      id: 'user:my-csv',
      kind: 'user-file',
      freshness: 'historical-only',
      credentials: 'none',
      instruments: ['inst-1'],
    });
    expect(provider.descriptor.capabilities[0]?.resolutions).toEqual(['1d']);
  });

  it('读成功:返回带 as-of 与新信息的序列', async () => {
    const provider = makeProvider(makePorts({ at: 1_700_000_000_999 }));
    const result = await provider.series(request({ fields: ['close', 'volume'] }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      resolution: '1d',
      revision: 1,
      fetchedAt: 1_700_000_000_999,
      stale: false,
      providerId: 'user:my-csv',
    });
    expect(result.value.bars).toHaveLength(2);
  });

  it('别的标的 / 别的频率 / 缺字段 ⇒ not-covered(不可重试,换源才有用)', async () => {
    const provider = makeProvider(makePorts());
    const foreign = await provider.series(request({ instrumentId: instrumentId('inst-2') }));
    expect(foreign.ok === false && foreign.error.code).toBe('not-covered');
    const frequency = await provider.series(request({ resolution: '1m' }));
    expect(frequency.ok === false && frequency.error.code).toBe('not-covered');
    const field = await provider.series(request({ fields: ['bid'] }));
    expect(field.ok === false && field.error.code).toBe('not-covered');
    if (!field.ok) expect(field.error.message).toContain('bid');
    expect(await provider.series(request())).toMatchObject({ ok: true });
  });

  it('读不到文件 ⇒ upstream-error(可重试:文件可能正在被写)', async () => {
    const provider = makeProvider(makePorts({ readThrows: new Error('ENOENT') }));
    const result = await provider.series(request());
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('upstream-error');
      expect(result.error.retryable).toBe(true);
      expect(result.error.message).toContain('ENOENT');
      expect(result.error.providerId).toBe('user:my-csv');
    }
  });

  it('读不到文件且抛的不是 Error 也要能读出来', async () => {
    const provider = makeProvider(makePorts({ readThrows: 'boom' }));
    const result = await provider.series(request());
    if (!result.ok) expect(result.error.message).toContain('boom');
    expect(result.ok).toBe(false);
  });

  it('文件坏了 ⇒ malformed-source(不可重试:得有人去改它)', async () => {
    const provider = makeProvider(makePorts({ text: 'eventTime,open\n2020-01-02,1' }));
    const result = await provider.series(request());
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('malformed-source');
      // 关键:界面不该给一个永远点不好的"重试"。
      expect(result.error.retryable).toBe(false);
      expect(result.error.message).toContain('缺少必需的列');
    }
  });

  it('区间:last 优先于 from/to(语义是"最近 N 根",不是"先截再取尾")', async () => {
    const provider = makeProvider(makePorts());
    const last = await provider.series(request({ range: { last: 1, from: epochMs(0) } }));
    if (last.ok) expect(last.value.bars).toHaveLength(1);
    const from = await provider.series(request({ range: { from: epochMs(Date.parse('2020-01-03')) } }));
    if (from.ok) expect(from.value.bars).toHaveLength(1);
    const to = await provider.series(request({ range: { to: epochMs(Date.parse('2020-01-02')) } }));
    if (to.ok) expect(to.value.bars).toHaveLength(1);
    // last 比行数大时不越界。
    const huge = await provider.series(request({ range: { last: 99 } }));
    if (huge.ok) expect(huge.value.bars).toHaveLength(2);
  });

  it('选源阶段就会跳过它:标的对不上时不会被选中', () => {
    const descriptor: ProviderDescriptor = makeProvider(makePorts()).descriptor;
    const base = {
      venue: 'SSE', assetClass: 'equity' as const, resolution: '1d' as const, fields: ['close'] as const,
    };
    expect(planProvider([descriptor], { ...base, instrumentId: instrumentId('inst-1') }).kind).toBe('serve');
    expect(planProvider([descriptor], { ...base, instrumentId: instrumentId('inst-2') }).kind).toBe('missing');
  });
});

describe('通用注册表', () => {
  /** 一个最简单的注册项。 */
  interface Item { readonly id: string }

  it('注册/取/列,并按注册顺序', () => {
    const registry = createRegistry<Item>('测试项', () => { /* 不该被调用 */ });
    const off = registry.register({ id: 'a' });
    registry.register({ id: 'b' });
    expect(registry.get('a')).toEqual({ id: 'a' });
    expect(registry.get('missing')).toBeUndefined();
    expect(registry.list().map((item) => item.id)).toEqual(['a', 'b']);
    off();
    expect(registry.list().map((item) => item.id)).toEqual(['b']);
  });

  it('同 id 重复注册必须抛 —— 静默覆盖会让"两个插件都以为自己成功了"', () => {
    const registry = createRegistry<Item>('测试项', () => { /* 不该被调用 */ });
    registry.register({ id: 'a' });
    expect(() => registry.register({ id: 'a' })).toThrow("id 'a' 已经注册过了");
  });

  it('disposer 做身份检查:旧实例的清理不该删掉新实例', () => {
    const registry = createRegistry<Item>('测试项', () => { /* 不该被调用 */ });
    const first = { id: 'a' };
    const off = registry.register(first);
    off();
    registry.register({ id: 'a' });
    // 再调一次旧 disposer:此时挂着的不是它,不许删。
    off();
    expect(registry.get('a')).toEqual({ id: 'a' });
  });

  it('订阅者抛错被隔离,而且**说出来**(不吞掉,也不向上冒)', () => {
    const warnings: string[] = [];
    const registry = createRegistry<Item>('provider', (message) => { warnings.push(message); });
    const seen: string[] = [];
    registry.subscribe(() => { seen.push('坏订阅者'); throw new Error('读错字段'); });
    registry.subscribe(() => { seen.push('好订阅者'); });
    registry.register({ id: 'a' });
    // 坏订阅者在前,但好订阅者仍然收到了通知。
    expect(seen).toEqual(['坏订阅者', '好订阅者']);
    expect(warnings[0]).toContain('provider: 订阅者抛错,已隔离(读错字段)');
  });

  it('订阅者抛非 Error 也要读得出来;退订后不再收到通知', () => {
    const warnings: string[] = [];
    const registry = createRegistry<Item>('x', (message) => { warnings.push(message); });
    const off = registry.subscribe(() => { throw 'boom'; });
    registry.register({ id: 'a' });
    expect(warnings[0]).toContain('boom');
    off();
    registry.register({ id: 'b' });
    expect(warnings).toHaveLength(1);
  });
});
