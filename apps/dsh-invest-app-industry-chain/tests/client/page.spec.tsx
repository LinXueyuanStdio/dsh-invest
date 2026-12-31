// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { InvestDataApi, InvestNavEntry, ClientCtx } from 'dsh-invest/client/service';
import { apply } from '../../src/client/index.tsx';
import { ChainPage } from '../../src/client/page.tsx';
import { prewarm, useFeed } from '../../src/client/data.ts';
import { Source } from '../../src/client/details.tsx';
import { applyColorScheme, colorSchemeService } from '../../../../packages/dsh-invest/src/client/color-scheme.ts';

type Api = InvestDataApi['scene'];
type Handlers = Parameters<Api['subscribe']>;
let root: Root, host: HTMLDivElement;
const one = (selector: string) => host.querySelector<HTMLButtonElement>(selector)!;
const click = (selector: string) => act(() => one(selector).click());
const step = (ms = 1) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const quote = (symbol: string, changePct: number) => ({
  symbol,
  changePct,
  price: 22,
  previousClose: 20,
  open: 20,
  high: 23,
  low: 19,
  amount: 3200000,
  marketTime: '2026-12-04 15:00:00',
});
function feed() {
  const calls: {
    id: string;
    params: unknown;
    send: Handlers[2];
    close: ReturnType<typeof vi.fn>;
    fail: () => void;
  }[] = [];
  const scene: Api = {
    subscribe(id, params, send, error, status) {
      const close = vi.fn();
      calls.push({ id, params, send, close, fail: () => status?.('down') });
      if (id === 'chain:quotes')
        send({ data: { quotes: [quote('sz300750', 10), quote('sz300014', -2)] }, asOf: 123, source: 'test' });
      return close;
    },
    peek: () => undefined,
    refresh: vi.fn(),
  };
  return { calls, api: { scene } as InvestDataApi };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  applyColorScheme('cn');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it('服务晚到才注册席位，卸载时撤销页面与预热', () => {
  const handlers = new Map<string, Parameters<NonNullable<ClientCtx['inject']>>[1]>();
  const { calls, api } = feed();
  const off = vi.fn(),
    register = vi.fn((_: InvestNavEntry) => off);
  apply({
    inject([key], cb) {
      handlers.set(key!, cb);
    },
    effect() {},
  } as ClientCtx);
  expect(register).not.toHaveBeenCalled();
  handlers.get('invest')!({
    get: () => ({ features: ['nav'], nav: { register }, pages: { register }, data: api }),
  });
  expect(register).not.toHaveBeenCalled();
  const cleanup = handlers.get('invest')!({
    get: () => ({ features: ['nav', 'datasets'], nav: { register }, pages: { register }, data: api, colorScheme: colorSchemeService }),
  });
  expect(register.mock.calls[0]![0].id).toBe('chain');
  expect(register.mock.calls[1]![0]).toMatchObject({ kind: 'chain:focus' });
  for (const [entry] of register.mock.calls) {
    expect(entry.component!({ params: {} } as never)).toHaveProperty('props.colorScheme', colorSchemeService);
  }
  cleanup?.();
  step(2700);
  expect(off).toHaveBeenCalledTimes(2);
  expect(calls).toHaveLength(0);
});
it('预热兼容同步回放，首帧后立即退订', () => {
  const { calls, api } = feed();
  const stop = prewarm(api, 'chain:quotes', {}, 50);
  step(51);
  stop();
  expect(calls[0]!.close).toHaveBeenCalledOnce();
});

function TrendProbe({ api, ticker }: { api: InvestDataApi; ticker: string }) {
  const feed = useFeed(api, 'chain:trend', { ticker });
  return <button onClick={feed.refresh}>{[feed.state, feed.source, feed.asOf, feed.value?.points.length].join('/')}</button>;
}

it('来源提示区分未配置与重试后的合法空结果', () => {
  const { api } = feed();
  let attempts = 0;
  api.scene.subscribe = (_id, _params, send, error) => {
    if (++attempts === 1) error?.({ code: 'unconfigured', message: '', retryable: false });
    else send({ data: { ticker: '123', points: [] }, source: 'test', asOf: 42 });
    return () => {};
  };
  function TrendSource() {
    const trend = useFeed(api, 'chain:trend', { ticker: '123' });
    return <Source feed={trend} locale="zh" label="分时" />;
  }
  act(() => root.render(<TrendSource />));
  step();
  expect(one('.ic-source').textContent).toContain('未配置');
  click('.ic-source button');
  step();
  expect(one('.ic-source').textContent).toContain('test 暂无数据');
  expect(attempts).toBe(2);
});

it('首帧失败仍能恢复同参数的持久化快照，重试换源后拒绝更早的旧帧', async () => {
  const { api } = feed();
  const cache = { data: { ticker: '123', points: [{ time: '09:30', price: 0 }] }, asOf: 1, source: 'old' };
  let restored = false;
  let push!: Handlers[2];
  let status!: Handlers[4];
  const stop = vi.fn();
  api.scene.peek = () => restored ? cache : { ...cache, version: 2 };
  api.ready = async () => { restored = true; };
  api.scene.subscribe = (_id, _params, send, error, onStatus) => {
    push = send;
    status = onStatus;
    error?.({ code: 'upstream-error', message: 'offline', retryable: true });
    return stop;
  };
  act(() => root.render(<TrendProbe api={api} ticker="123" />));
  expect(one('button').textContent).toBe('loading///');
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(one('button').textContent).toBe('stale/old/1/1');
  const old = push;
  click('button');
  step();
  expect(stop).toHaveBeenCalledOnce();
  expect(api.scene.refresh).toHaveBeenCalledWith('chain:trend', { ticker: '123' });
  act(() => push({ data: { ticker: '123', points: [] }, asOf: 2, source: 'new', degraded: true }));
  act(() => old(cache));
  act(() => push({ ...cache, stale: true }));
  expect(one('button').textContent).toBe('ready/new/2/0');
  act(() => status?.('retrying'));
  expect(one('button').textContent).toBe('stale/new/2/0');
  act(() => push({ ...cache, asOf: 3, source: 'recovered' }));
  expect(one('button').textContent).toBe('ready/recovered/3/1');
  act(() => root.render(<TrendProbe api={api} ticker="456" />));
  expect(stop).toHaveBeenCalledTimes(2);
  expect(one('button').textContent).toBe('loading///');
});

it('缓存损坏不阻止慢首帧，超时可重试，迟到的新帧可恢复，离开后不再回读', async () => {
  const { api } = feed();
  const stop = vi.fn();
  let push!: Handlers[2];
  let release!: () => void;
  api.ready = () => new Promise<void>((resolve) => { release = resolve; });
  api.scene.peek = vi.fn(() => ({ data: { ticker: '123', points: [null] }, asOf: 5 }));
  api.scene.subscribe = (_id, _params, send) => { push = send; return stop; };
  act(() => root.render(<TrendProbe api={api} ticker="123" />));
  step();
  expect(one('button').textContent).toBe('loading///');
  step(22001);
  expect(one('button').textContent).toBe('error///');
  click('button');
  step();
  expect(one('button').textContent).toBe('loading///');
  expect(api.scene.refresh).toHaveBeenCalledOnce();
  act(() => push({ data: { ticker: '123', points: [] }, asOf: 6, source: 'new' }));
  expect(one('button').textContent).toBe('ready/new/6/0');
  act(() => root.render(null));
  vi.mocked(api.scene.peek).mockClear();
  await act(async () => release());
  expect(stop).toHaveBeenCalledTimes(2);
  expect(api.scene.peek).not.toHaveBeenCalled();
});
it('报价、配色、筛选和详情联动，切换时不复用旧分时', () => {
  const { api, calls } = feed();
  const ask = vi.fn(() => true);
  act(() => root.render(<ChainPage data={api} colorScheme={colorSchemeService} locale="zh" ask={ask} open={() => true} />));
  step(500);
  const tag = one('[data-node=battery] strong');
  expect(tag.textContent).toBe('+4.00%');
  click('.ic-metrics button:nth-child(2)');
  expect(tag.textContent).toBe('100.00%');
  click('.ic-metrics button:first-child');
  const before = tag.style.color;
  act(() => applyColorScheme('intl'));
  expect(tag.style.color).not.toBe(before);
  const first = calls.find((c) => c.id === 'chain:trend')!;
  expect(first.params).toEqual({ ticker: '300750' });
  const event = {
    data: {
      ticker: '300750',
      points: [
        { time: '09:30', price: 10 },
        { time: '09:31', price: 11 },
      ],
    },
    asOf: 200,
  };
  act(() => first.send(event));
  expect(one('.ic-spark')).toBeTruthy();
  click('[data-node=foil]');
  expect(first.close).toHaveBeenCalledOnce();
  act(() => first.send(event));
  expect(one('.ic-spark')).toBeNull();
  click('.ic-ai');
  expect(ask.mock.calls[0]).toEqual([expect.stringContaining('锂电铜箔')]);
  click('.ic-bar [role=tab]:nth-of-type(2)');
  click('.ic-filters [role=tab]:nth-of-type(4)');
  expect(host.querySelectorAll('tbody tr')).toHaveLength(1);
  expect(one('tbody').textContent).toContain('亿纬锂能');
  click('tbody button');
  expect(one('.ic-firms [aria-pressed=true]').textContent).toContain('亿纬锂能');
  step(500);
  expect(calls.filter((c) => c.id === 'chain:trend').at(-1)!.params).toEqual({ ticker: '300014' });
});
it('断线保留旧值和标记，主动重试刷新，切链立即清空', () => {
  const { api, calls } = feed();
  act(() => root.render(<ChainPage data={api} locale="en" ask={() => false} open={() => true} />));
  step();
  act(() => calls.find((c) => c.id === 'chain:quotes')!.fail());
  expect(one('.ic-status').textContent).toContain('Stale');
  expect(one('[data-node=battery]').textContent).toContain('+4.00%');
  click('.ic-status button');
  step();
  expect(api.scene.refresh).toHaveBeenCalledWith(
    'chain:quotes',
    expect.objectContaining({ symbols: expect.stringContaining('sz300750') }),
  );
  click('.ic-switch button:nth-child(2)');
  expect(one('h2').textContent).toBe('Modules');
  expect(one('.ic-status').textContent).toContain('Loading');
});
it('海外公司联动交易所目录、本币、日线，港股与台股分开筛选，停用国内资金流', () => {
  const { api, calls } = feed();
  const open = vi.fn(() => true);
  act(() =>
    root.render(
      <ChainPage
        data={api}
        locale="zh"
        ask={() => true}
        open={open}
        initial={{ chain: 'semiconductor', node: 'fab' }}
      />,
    ),
  );
  step(500);
  const send = (id: string, data: unknown) =>
    act(() => calls.find((c) => c.id === id)!.send({ data, source: 'fixture', asOf: 12 }));
  send('chain:catalog', {
    chain: 'semiconductor',
    listings: { '2330.TW': { venue: 'twse', ticker: '2330', market: 'stock', name: '台積電' } },
  });
  send('chain:global', {
    quotes: [
      {
        symbol: '2330.TW',
        marketTime: '2026-01-12 13:30:00',
        price: 908,
        currency: 'TWD',
        changePct: 2.53,
        closes: [880, 908],
      },
      {
        symbol: '005930.KS',
        marketTime: '2026-01-12 14:30:00',
        price: 78000,
        currency: 'KRW',
        changePct: 0.5,
        closes: [77900, 78000],
      },
    ],
  });
  expect(one('h2').textContent).toBe('晶圆制造');
  expect(one('.ic-firms').textContent).toContain('TWD');
  expect(one('.ic-spark')).toBeTruthy();
  expect(calls.some((c) => ['chain:flow', 'chain:trend'].includes(c.id))).toBe(false);
  click('.ic-link');
  expect(open.mock.calls[0]).toMatchObject([{ listing: { venue: 'twse', ticker: '2330' } }]);
  click('.ic-bar [role=tab]:nth-of-type(2)');
  // 升序也保持同币种相邻，不按名义单价跨币种比较。
  click('.ic-table th:nth-child(3) button');
  click('.ic-table th:nth-child(3) button');
  expect(one('tbody tr').textContent).toContain('KRW');
  act(() =>
    Array.from(host.querySelectorAll<HTMLButtonElement>('.ic-markets button'))
      .find((b) => b.textContent === '台湾')!
      .click(),
  );
  expect(one('tbody').textContent).toContain('2382.TW');
  expect(one('tbody').textContent).not.toContain('ASML.AS');
  act(() => {
    const input = host.querySelector('input[type=search]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '台积电');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(one('tbody').textContent).toContain('台積電');
  expect(one('tbody').textContent).not.toContain('2382.TW');
});

it('从分图发现产品并定位新增公司，按需读取证据，切换空环节与跨图时状态不残留', () => {
  const { api, calls } = feed();
  act(() =>
    root.render(
      <ChainPage
        data={api}
        locale="zh"
        ask={() => true}
        open={() => true}
        initial={{ chain: 'chip-fab', node: 'chip-pad' }}
      />,
    ),
  );
  step(650);
  expect(one('h2').textContent).toBe('抛光垫');
  expect(one('.ic-connections').textContent).toContain('暂无环节样本');
  const listing = { venue: 'krx', market: 'stock', ticker: '1234A0', name: '신규', products: 'CMP pad' };
  const c = { symbol: '1234A0.KQ', listing, matches: [{ kind: 'products', node: 'chip-pad', term: 'CMP pad' }] };
  act(() =>
    calls
      .find((r) => r.id === 'chain:catalog')!
      .send({ data: { chain: 'chip-fab', listings: {}, found: [c] }, asOf: 1, source: 'test' }),
  );
  click('.ic-bar [role=tab]:last-child');
  expect(one('.ic-results').textContent).toContain('신규');
  click('.ic-results .ic-match');
  expect(one('.ic-firms').textContent).toContain('1234A0.KQ');
  expect(calls.some((r) => r.id === 'chain:evidence')).toBe(false);
  click('.ic-evidence button');
  step(10);
  const ref = calls.find((r) => r.id === 'chain:evidence')!;
  expect(ref.params).toEqual({ venue: 'krx', ticker: '1234A0', chain: 'chip-fab', locale: 'zh' });
  click('.ic-connections .ic-links button');
  expect(one('[data-map=chip-materials]').getAttribute('aria-pressed')).toBe('true');
  expect(ref.close).toHaveBeenCalledOnce();
  expect(one('.ic-body').textContent).not.toContain('신규');
});
