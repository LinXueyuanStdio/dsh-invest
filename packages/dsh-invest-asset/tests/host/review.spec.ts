import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createReviewApi } from '../../src/client/review-api.ts';
import { createReviewStore, reviewRoute } from '../../src/host/review.ts';
import { apply } from '../../src/index.ts';
import { attributionOf, REVIEW_PATH, samplesOf } from '../../src/shared/review.ts';
import { ACCOUNT_WIRE, STRATEGY_WIRE } from '../client/helpers/fixtures.ts';

describe('资产历史与交易笔记', () => {
  let home: string;
  let store: ReturnType<typeof createReviewStore>;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'asset-review-'));
    store = createReviewStore(home);
  });
  afterEach(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });

  it('只捕获有完整数值的单币种账户，忽略策略、混币与未知权益', () => {
    const executor = { executorId: 'paper', pluginId: 'p', kind: 'stock', venue: 'cn', mode: 'paper', currency: 'mixed' } as const;
    const rows = samplesOf([STRATEGY_WIRE, ACCOUNT_WIRE, { ...ACCOUNT_WIRE, equity: undefined },
      { ...ACCOUNT_WIRE, executor }, { ...ACCOUNT_WIRE, realizedPnl: NaN }]);
    expect(rows).toEqual([{ account: 'paper-main', label: 'Paper · Main', currency: '', at: ACCOUNT_WIRE.asOf,
      equity: 10500, open: 700, realized: 120 }]);
  });

  it('按本地日取最近时点，跨重启按工作区、账户和币种隔离，出入金差额不计入账本盈亏', () => {
    const first = { account: 'a', label: 'A', currency: 'USD', at: new Date(2026, 1, 1, 12).getTime(), equity: 200, open: 10, realized: 20 };
    const second = { ...first, at: new Date(2026, 1, 2, 12).getTime(), equity: 310, open: 5, realized: 35 };
    store.capture('one', [second, { ...second, at: second.at - 1000, equity: 300 }, first,
      { ...first, currency: 'EUR' }, { ...first, account: 'b' }]);
    store.capture('two', [first]);
    store.close();
    store = createReviewStore(home);
    const history = store.history('one');
    expect(history).toHaveLength(3);
    expect(history[0]!.points.map((p) => p.equity)).toEqual([200, 310]);
    expect(attributionOf(history[0]!.points)).toEqual({ realized: 15, open: -5, change: 110, pnl: 10, residual: 100 });
    expect(attributionOf(store.history('two')[0]!.points)).toBeUndefined();
  });

  it('宿主注册认证路由，卸载时注销', () => {
    let active: unknown;
    let dispose: (() => void) | undefined;
    const web = { register(route: unknown) { active = route; return () => { active = undefined; }; } };
    apply({
      inject(deps, callback) {
        expect(deps).toEqual(['webServer', 'invest']);
        dispose = callback({ get: (name) => name === 'invest' ? { homeDir: home } : web });
      },
      effect() {},
    });
    try {
      expect(active).toMatchObject({ path: REVIEW_PATH, kind: 'prefix', auth: 'required' });
    } finally {
      dispose?.();
    }
    expect(active).toBeUndefined();
  });

  it.each(['active', 'persisted'])('会话 %s 的净值与笔记读写不受旧工作区路径影响', async (sid) => {
    const a = join(home, 'A');
    const b = join(home, 'B');
    const route = reviewRoute(store, { get: (name) => name === 'sessions'
      ? { get: (id: string) => id === 'active' ? { header: { cwd: a } } : undefined }
      : name === 'sessionQuery' ? {
        filterSessions: async (filters: { values: string[] }[]) => {
          if (filters[0]?.values[0] === 'unknown') return [];
          expect(filters).toEqual([{ kind: 'id', values: ['persisted'] }]);
          return [{ header: { cwd: a } }];
        },
      } : undefined });
    const server = createServer((req, res) => { void route(req, res); }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    try {
      const client = (path: string, id?: string) => createReviewApi(path, id, (url, init) => fetch(base + url, init as RequestInit));
      const api = client(b, sid);
      const note = { id: 'fill', text: 'A', tags: [] };
      await client(b).write('session', 'account', { ...note, text: 'B' });
      await api.write('session', 'account', note);
      expect(await api.notes('session', 'account')).toEqual([note]);
      expect(await client(a).notes('session', 'account')).toEqual([note]);
      expect(await client(b).notes('session', 'account')).toEqual([{ ...note, text: 'B' }]);
      api.capture([ACCOUNT_WIRE]);
      expect((await api.history()).series).toHaveLength(1);
      expect((await client(a).history()).series).toHaveLength(1);
      expect((await client(b).history()).series).toEqual([]);
      await expect(client(b, 'unknown').history()).rejects.toThrow();
    } finally {
      server.close();
      await once(server, 'close');
    }
  });

  it('本机 HTTP 接口可从会话解析工作区，拒绝损坏的请求，支持逐笔保存和删除', async () => {
    const route = reviewRoute(store, { get: () => ({ get: (id: string) => id === 'slot' ? { header: { cwd: home } } : undefined }) });
    const server = createServer((req, res) => { void route(req, res); }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    try {
      const client = (scope?: string, session?: string) => createReviewApi(scope, session, (url, init) => fetch(base + url, init as RequestInit));
      const api = client(undefined, 'slot');
      api.capture([ACCOUNT_WIRE]);
      expect((await api.history()).series[0]!.points[0]!.equity).toBe(10500);
      const note = { id: 'fill', text: '执行', tags: ['开仓'] };
      await api.write('session', 'account', note);
      expect(await client(home).notes('session', 'account')).toEqual([note]);
      expect(await client(home + '-elsewhere').notes('session', 'account')).toEqual([]);
      expect(await api.notes('other', 'account')).toEqual([]);
      expect(await api.notes('session', 'other')).toEqual([]);
      await expect(api.write('session', 'account', { ...note, tags: ['x'.repeat(41)] })).rejects.toThrow();
      expect((await fetch(base + REVIEW_PATH, { method: 'POST', body: '{}' })).status).toBe(415);
      await api.write('session', 'account', { ...note, text: '', tags: [] });
      expect(await api.notes('session', 'account')).toEqual([]);
    } finally {
      server.close();
      await once(server, 'close');
    }
  });
});
