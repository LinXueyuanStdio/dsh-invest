/**
 * host 半入口的判据:真正把 DB / 服务 / dataset / 路由 / 动作接到宿主上,并在卸载时
 * 清干净。
 *
 * 这里钉三件只有 `apply` 才存在的事:
 *
 * 1. **R24:重置写回注册表的默认行,不是空布局。** `LayoutDb` 的 `defaultCards` 必须是
 *    `() => registry.defaults()`(闭包,不是启动时快照);写成 `() => []` 的结果是用户点一次
 *    「恢复默认」就把十张卡全丢了,而且**看起来像正常保存**。
 * 2. **缺能力只降级。** `invest` / `webServer` / `investActions` / `provide` / `inject` 任一
 *    缺席都只告警 —— 首页本身是浏览器半,host 接线少一条不该让整页起不来。
 * 3. **清理是 effect 作用域。** 卸载后 DB 关闭(读写抛错)、dataset/路由/动作各自撤销;
 *    `apply` 跑两次(重挂/HMR)不抛。
 */

import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatasetInfo, DatasetProvider } from 'dsh-invest';
import type { HomeCardRegistration } from '../../src/shared/cards.ts';
import { HOME_CARD_SEED } from '../../src/shared/catalog.ts';
import { apply, name } from '../../src/index.ts';
import type { InvestHomeCardsService } from '../../src/host/registry.ts';

/** 两种语言同文的测试文案。 */
function text(value: string): { zh: string; en: string } {
  return { zh: value, en: value };
}

/** 一份最小卡片注册。 */
function registration(id: string): HomeCardRegistration {
  return { id, name: text(id), description: text(id) };
}

interface RouteRegistration {
  readonly kind: 'prefix' | 'exact';
  readonly path: string;
  readonly handler: (req: unknown, res: unknown) => unknown;
}

/** 替身宿主能看到的一切。 */
interface Host {
  readonly ctx: Record<string, unknown>;
  readonly provided: Map<string, unknown>;
  readonly datasets: DatasetProvider[];
  readonly routes: RouteRegistration[];
  readonly actionNames: string[];
  readonly warns: string[];
  /** 跑完全部 effect 清理与注入 fiber 的撤销;可重复调用。 */
  cleanup(): void;
}

/**
 * 一个结构替身的宿主。
 *
 * `provide` / `inject` / `get` 都按 cordis 的行为建模:**重复提供、重复路由、重复动作、
 * 重复 dataset 都抛错**(这正是「apply 跑两次」要处理的那条);依赖不齐时注入不执行。
 * @param options - 想模拟缺席哪条接缝。
 */
function host(options: {
  readonly homeDir?: string;
  readonly invest?: boolean;
  readonly webServer?: boolean;
  readonly investActions?: boolean;
  readonly provide?: boolean;
  readonly get?: boolean;
  readonly inject?: boolean;
} = {}): Host {
  const provided = new Map<string, unknown>();
  const datasets: DatasetProvider[] = [];
  const routes: RouteRegistration[] = [];
  const actionNames: string[] = [];
  const warns: string[] = [];
  const effectCleanups: Array<() => void> = [];
  const fibers: Array<{ dispose(): void }> = [];

  const homeDir = options.homeDir ?? '/nonexistent-dsh-home';
  const seam = {
    homeDir,
    datasets: (): readonly DatasetInfo[] => [],
    provideDataset(provider: DatasetProvider) {
      if (datasets.some((one) => one.id === provider.id)) {
        throw new Error(`dataset '${provider.id}' 已经注册过了`);
      }
      datasets.push(provider);
      return () => {
        const index = datasets.indexOf(provider);
        if (index >= 0) datasets.splice(index, 1);
      };
    },
  };

  const values: Record<string, unknown> = {
    invest: seam,
    webServer: {
      register(route: RouteRegistration) {
        if (routes.some((one) => one.path === route.path)) {
          throw new Error(`路由 ${route.path} 已经注册过了`);
        }
        routes.push(route);
        return () => {
          const index = routes.indexOf(route);
          if (index >= 0) routes.splice(index, 1);
        };
      },
    },
    investActions: {
      register(action: { readonly name: string }) {
        if (actionNames.includes(action.name)) throw new Error(`动作 ${action.name} 已经注册过`);
        actionNames.push(action.name);
        return () => {
          const index = actionNames.indexOf(action.name);
          if (index >= 0) actionNames.splice(index, 1);
        };
      },
    },
  };
  const available = (dep: string): boolean => {
    if (dep === 'invest') return options.invest !== false;
    if (dep === 'webServer') return options.webServer !== false;
    if (dep === 'investActions') return options.investActions !== false;
    return values[dep] !== undefined;
  };

  const ctx: Record<string, unknown> = {
    effect(fn: () => (() => void) | void) {
      const off = fn();
      if (typeof off === 'function') effectCleanups.push(off);
    },
    logger: () => ({
      warn: (message: string) => { warns.push(message); },
      info: () => {},
    }),
  };
  if (options.provide !== false) {
    ctx['provide'] = (key: string, value: unknown) => {
      if (provided.has(key)) throw new Error(`服务 ${key} 已经提供过了`);
      provided.set(key, value);
    };
  }
  if (options.get !== false) {
    ctx['get'] = (key: string) => (key === 'invest' ? (options.invest === false ? undefined : seam) : values[key]);
  }
  if (options.inject !== false) {
    ctx['inject'] = (
      deps: readonly string[],
      fn: (injected: { get(name: string): unknown }) => (() => void) | void,
    ) => {
      // 依赖不齐时 cordis 不执行回调;这里同样不执行。
      if (!deps.every(available)) return { dispose() {} };
      const off = fn({
        get: (key: string) => (key === 'invest' ? (options.invest === false ? undefined : seam) : values[key]),
      });
      const fiber = { dispose: () => { if (typeof off === 'function') off(); } };
      fibers.push(fiber);
      return fiber;
    };
  }

  return {
    ctx,
    provided,
    datasets,
    routes,
    actionNames,
    warns,
    cleanup() {
      for (const off of effectCleanups.splice(0).reverse()) off();
      for (const fiber of fibers.splice(0)) fiber.dispose();
    },
  };
}

/** 一条不需要请求体的 GET /health。 */
function healthRequest(): Record<string, unknown> {
  return { method: 'GET', url: '/health', socket: { remoteAddress: '127.0.0.1' } };
}

function healthResponse(): {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
} {
  return {
    statusCode: 0,
    setHeader() {},
    end() {},
  };
}

let dir = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dsh-home-apply-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('host 入口', () => {
  it('导出 name 与 apply', () => {
    expect(name).toBe('dsh-invest-home');
    expect(typeof apply).toBe('function');
  });

  it('提供 investHomeCards、注册控制 dataset / 前缀路由 / 三条动作', async () => {
    const h = host({ homeDir: dir });
    apply(h.ctx as never);

    const service = h.provided.get('investHomeCards') as InvestHomeCardsService;
    expect(service).toBeDefined();
    expect(service.features).toEqual(['cards', 'layout']);

    expect(h.datasets.map((one) => one.id)).toEqual(['dsh-invest-home:layout']);
    expect(h.datasets[0]).toMatchObject({ control: true, minIntervalMs: 0, cacheTtlMs: 0 });

    expect(h.routes.map((one) => one.path)).toEqual(['/dsh-invest-home']);
    expect(h.routes[0]).toMatchObject({ kind: 'prefix' });

    expect(h.actionNames).toEqual(['home.cards.list', 'home.cards.set', 'home.cards.reset']);

    // 路由真的接在服务上,不是一条空注册。
    const res = healthResponse();
    expect(await h.routes[0]!.handler(healthRequest(), res)).toBe(true);
    expect(res.statusCode).toBe(200);
  });

  it('布局落在 invest.homeDir 下的 invest/home/home.sqlite,写才建目录', async () => {
    const h = host({ homeDir: dir });
    apply(h.ctx as never);
    const service = h.provided.get('investHomeCards') as InvestHomeCardsService;
    const file = join(dir, 'invest', 'home', 'home.sqlite');

    expect(existsSync(file)).toBe(false);
    await service.setLayout({ order: HOME_CARD_SEED.map((one) => one.id) });
    expect(existsSync(file)).toBe(true);
  });

  it('R24:重置写回的是注册表默认行,不是空布局', async () => {
    const h = host({ homeDir: dir });
    apply(h.ctx as never);
    const service = h.provided.get('investHomeCards') as InvestHomeCardsService;

    // 从没存过:读出来就是十张 seed 的默认行。
    const initial = await service.readLayout();
    expect(initial.cards.map((row) => row.id)).toEqual(HOME_CARD_SEED.map((one) => one.id));
    expect(initial.persisted).toBe(false);

    // 先写一份**反序**布局,再重置:重置必须写回默认行而不是空数组。
    await service.setLayout({ order: [...HOME_CARD_SEED.map((one) => one.id)].reverse() });
    const reset = await service.resetLayout();
    expect(reset.cards).toEqual(
      HOME_CARD_SEED.map((one) => ({ id: one.id, enabled: true, span: one.defaultSpan })),
    );
    expect(reset.cards.length).toBe(HOME_CARD_SEED.length);
    expect(reset.persisted).toBe(true);

    // 默认行是闭包:之后注册的卡也进下一次重置。
    service.register(registration('acme:extra'));
    const again = await service.resetLayout();
    expect(again.cards.map((row) => row.id)).toContain('acme:extra');
    // 真的落盘了 —— 再读一次还是这份。
    expect((await service.readLayout()).cards).toEqual(again.cards);
  });

  it('缺 invest / webServer / investActions 只降级:服务照提供,不抛', () => {
    const h = host({ homeDir: dir, invest: false, webServer: false, investActions: false });
    expect(() => apply(h.ctx as never)).not.toThrow();
    expect(h.provided.get('investHomeCards')).toBeDefined();
    expect(h.datasets).toHaveLength(0);
    expect(h.routes).toHaveLength(0);
    expect(h.actionNames).toHaveLength(0);
    expect(h.warns.length).toBeGreaterThan(0);
  });

  it('没有 provide / inject / get 的旧宿主也不抛,只立生命周期', () => {
    const h = host({ homeDir: dir, provide: false, inject: false, get: false });
    expect(() => apply(h.ctx as never)).not.toThrow();
    expect(h.provided.size).toBe(0);
    expect(h.warns.length).toBeGreaterThan(0);
    h.cleanup();
  });

  it('homeDir 拿不到 invest 时回落到 $DSH_HOME', async () => {
    const previous = process.env.DSH_HOME;
    process.env.DSH_HOME = dir;
    try {
      const h = host({ get: false });
      apply(h.ctx as never);
      const service = h.provided.get('investHomeCards') as InvestHomeCardsService;
      await service.setLayout({ order: HOME_CARD_SEED.map((one) => one.id) });
      expect(existsSync(join(dir, 'invest', 'home', 'home.sqlite'))).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.DSH_HOME;
      else process.env.DSH_HOME = previous;
    }
  });

  it('清理后 DB 关闭、dataset / 路由 / 动作全部撤销,且重复清理不抛', async () => {
    const h = host({ homeDir: dir });
    apply(h.ctx as never);
    const service = h.provided.get('investHomeCards') as InvestHomeCardsService;
    await service.setLayout({ order: HOME_CARD_SEED.map((one) => one.id) });

    h.cleanup();
    await expect(service.readLayout()).rejects.toThrow();
    expect(h.datasets).toHaveLength(0);
    expect(h.routes).toHaveLength(0);
    expect(h.actionNames).toHaveLength(0);
    expect(() => h.cleanup()).not.toThrow();
  });

  it('apply 跑两次不抛:重复的 provide / dataset / 路由 / 动作各自降级成告警', async () => {
    const h = host({ homeDir: dir });
    expect(() => apply(h.ctx as never)).not.toThrow();
    expect(() => apply(h.ctx as never)).not.toThrow();
    expect(h.warns.length).toBeGreaterThan(0);

    // 只保留第一次那份注册(第二次全被拒),卸载后服务仍然关闭。
    expect(h.routes).toHaveLength(1);
    expect(h.actionNames).toHaveLength(3);
    expect(h.datasets).toHaveLength(1);
    const service = h.provided.get('investHomeCards') as InvestHomeCardsService;
    h.cleanup();
    await expect(service.readLayout()).rejects.toThrow();
    expect(h.datasets).toHaveLength(0);
  });
});
