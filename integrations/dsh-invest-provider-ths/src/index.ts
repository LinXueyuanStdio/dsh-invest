/** 同花顺免 Key 数据与官方金融数据共用一个 provider。 */
import type { HotReasonPayload } from './shared/datasets.ts';
import { stockCode } from './host/symbols.ts';
import { stockTarget } from './host/research.ts';
import { bindings } from './host/api-scenes.ts';
import { manifests } from './host/catalog.ts';
import { apiDatasets } from './host/api-datasets.ts';
import { ThsClient } from './host/api-client.ts';
import type { InvestHostCtx } from 'dsh-invest';
import { thsDatasets } from './host/datasets.ts';
import { limitUpCardOf, limitUpRowsOf } from './host/rankings.ts';
import { toLimitUpScene } from './host/scene-adapt.ts';

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-provider-ths';

/** 注册面是静态依赖：缺 `invest` 就装不了。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  const client = new ThsClient(() => ctx.invest.credentials);
  ctx.effect(() => {
    try {
      return ctx.invest.provideProviderConfig?.(client.config(name));
    } catch {
      // Some host compositions expose this method without a config registry.
      // Public datasets and environment credentials must still work there.
      const { logger } = ctx as InvestHostCtx & { logger?: { warn?(message: string): void } };
      logger?.warn?.('同花顺配置面不可用，仍可通过宿主凭据或环境变量配置 API Key');
    }
  }, 'ths:config');
  ctx.effect(() => ctx.invest.provideDatasets(
    [...thsDatasets(), ...apiDatasets(client)].map((provider) => ({ ...provider, plugin: name })),
  ), 'ths:datasets');
  ctx.effect(() => ctx.invest.provideVenues?.(
    manifests(client).map(venue => ({ ...venue, plugin: name })),
  ), 'ths:venues');

  if (typeof ctx.invest.provideSceneBinding === 'function') {
    for (const binding of bindings(client)) {
      ctx.effect(() => ctx.invest.provideSceneBinding!({ ...binding, plugin: name }), binding.source + '/' + binding.scene);
    }
    ctx.effect(() => ctx.invest.provideSceneBinding!({
      scene: 'home:ranking:eastmoney.a-share-limit-up',
      sceneVersion: 1,
      source: 'ths:limit-up',
      plugin: name,
      adapt: limitUpRowsOf,
    }), 'ths:scene');

    ctx.effect(() => ctx.invest.provideSceneBinding!({
      scene: 'market:hot-reason',
      sceneVersion: 1,
      source: 'ths:hot-reason',
      plugin: name,
      adapt(data) {
        const { date, rows } = data as HotReasonPayload;
        return { date, rows: rows.map(row => ({
          name: row.name, code: row.ticker, note: row.reason, price: row.close,
          changePct: row.changePct, amount: row.amount,
          target: stockTarget({ thscode: stockCode(row.ticker) }),
        })) };
      },
    }), 'ths:scene-hot-reason');

    // 首页发现页「涨停聚焦」卡：卡片比榜单多要价与封板时间，单独折一次。
    ctx.effect(() => ctx.invest.provideSceneBinding!({
      scene: 'home:limit-up',
      sceneVersion: 1,
      source: 'ths:limit-up',
      plugin: name,
      adapt: limitUpCardOf,
    }), 'ths:card-limit-up');

    // 分时标注需要题材和封板时刻，不改变原涨停池的选源顺序。
    for (const scene of ['market:a-share-limit-up', 'market:limit-timeline']) {
      ctx.effect(() => ctx.invest.provideSceneBinding!({
        scene, sceneVersion: 1, source: 'ths:limit-up', plugin: name, adapt: toLimitUpScene,
      }), 'ths:' + scene);
    }

    // 行情页「限售解禁日历」的第二家：载荷与场景同形（已归一成股 / 元 / 百分数），不另做 adapt。
    for (const scene of ['market:a-share-lockup', 'calendar:lockup', 'home:lockup']) {
      ctx.effect(() => ctx.invest.provideSceneBinding!({
        scene,
        sceneVersion: 1,
        source: 'ths:lockup',
        plugin: name,
      }), `ths:lockup-scene:${scene}`);
    }
  }
}
