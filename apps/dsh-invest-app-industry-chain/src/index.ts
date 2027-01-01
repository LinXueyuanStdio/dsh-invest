import type { ActionRegistry, InvestReadsService, InvestSeam, InvestAction } from 'dsh-invest';
import { evidenceDataset } from './evidence.ts';
import { discover, basketDataset, catalogDataset, type Market } from './catalog.ts';
import { maps, text } from './shared/chains.ts';
import { valid } from './shared/market.ts';
export const name = 'dsh-invest-app-industry-chain';

const bindings = [
  ['chain:relationships', 'finnhub:supply-chain', '供应商与客户', 'Suppliers & customers', 21600000],
  ['chain:members', 'industry:constituents', '产业指数成分', 'Index members', 21600000],
  ['chain:evidence', 'industry:evidence', '主营与公告', 'Business & filings', 300000],
  ['chain:catalog', 'industry:instruments', '宿主标的目录', 'Host catalog', 30000],
  ['chain:global', 'yahoo:global-quotes', '海外股票行情', 'Overseas equities', 60000],
  ['chain:quotes', 'tencent:quotes', '环节公司行情', 'Company quotes', 5000],
  ['chain:gfex', 'gfex:futures-daily', '广期所结算', 'GFEX settlements', 21600000],
  ['chain:shfe', 'shfe:futures-daily', '上期所结算', 'SHFE settlements', 21600000],
  ['chain:trend', 'tencent:intraday', '个股分时', 'Intraday prices', 30000],
  ['chain:flow', 'eastmoney:stock-fund-flow', '个股资金流', 'Fund flows', 60000],
] as const;

export function focusAction(getMarket: () => Market | undefined): InvestAction {
  return {
    name: 'chain.focus',
    side: 'host',
    class: 'display',
    title: '打开产业链，定位产品并查看对应公司与行情',
    idempotency: 'pure',
    timeoutMs: 5000,
    args: {
      type: 'object',
      properties: {
        chainId: { type: 'string', enum: maps.map((c) => c.id) },
        nodeId: {
          type: 'string',
          description: maps
            .map((c) => c.id + ' = ' + c.nodes.map((n) => n.id + ' (' + n.name.zh + ')').join(', '))
            .join(' / '),
        },
      },
      required: ['chainId'],
    },
    async run(args) {
      const input = args as { chainId?: unknown; nodeId?: unknown } | null;
      const chain = maps.find((c) => c.id === input?.chainId);
      const node = chain?.nodes.find((n) => n.id === (input?.nodeId === undefined ? chain.focus : input.nodeId));
      if (!chain || !node) throw Object.assign(new Error('请指定有效产业链及其环节。'), { code: 'bad-args' });
      const market = getMarket();
      let matches: string[] = [];
      if (market?.catalog) {
        try {
          const universe = discover(market, chain);
          matches =
            universe.found
              ?.filter((c) => !c.stale && c.matches.some((m) => m.kind === 'products' && m.node === node.id))
              .map((c) => c.symbol) ?? [];
        } catch {
          /* 目录离线时仍可打开图 */
        }
      }
      return {
        chainId: chain.id,
        nodeId: node.id,
        companies: [...new Set([...node.firms.map((f) => f.symbol), ...matches])],
        productMatches: matches,
        inputs: node.inputs,
        outputs: chain.nodes.filter((n) => n.inputs.includes(node.id)).map((n) => n.id),
      };
    },
    reveal(result) {
      const { chainId: chain, nodeId: node } = result as { chainId: string; nodeId: string };
      return { kind: 'chain:focus', params: { chain, node } };
    },
  };
}

interface Context {
  inject(deps: string[], cb: (ctx: { get(key: string): unknown }) => (() => void) | void): unknown;
}
export function apply(ctx: Context) {
  let current: Market | undefined;
  ctx.inject(['invest', 'investMarket'], (runtime) => {
    const invest = runtime.get('invest') as Pick<InvestSeam, 'provideDataset'> | undefined;
    const market = runtime.get('investMarket') as Market | undefined;
    if (typeof market?.catalog === 'function' && typeof invest?.provideDataset === 'function') {
      const off = invest.provideDataset(catalogDataset(market));
      current = market;
      return () => {
        if (current === market) current = undefined;
        off();
      };
    }
  });
  // 成分只读 dataset，主营与公告只读 detail。分别挂载，缺一项不影响另一项和本地目录。
  for (const [method, dataset] of [['dataset', basketDataset], ['detail', evidenceDataset]] as const) {
    ctx.inject(['invest', 'investMarket', 'investReads'], (runtime) => {
      const invest = runtime.get('invest') as Pick<InvestSeam, 'provideDataset'> | undefined;
      const market = runtime.get('investMarket') as Market | undefined;
      const reads = runtime.get('investReads') as Pick<InvestReadsService, 'dataset' | 'detail'> | undefined;
      if (typeof market?.catalog !== 'function' || typeof invest?.provideDataset !== 'function') return;
      if (typeof reads?.[method] !== 'function') return;
      return invest.provideDataset(dataset(market, reads));
    });
  }
  ctx.inject(['invest'], (runtime) => {
    const invest = runtime.get('invest') as Pick<InvestSeam, 'provideScene' | 'provideSceneBinding'> | undefined;
    if (typeof invest?.provideScene !== 'function' || typeof invest.provideSceneBinding !== 'function') return;
    const stops: (() => void)[] = [];
    const dispose = () => {
      for (const stop of stops.splice(0).reverse()) stop();
    };
    try {
      for (const [id, source, zh, en, minIntervalMs] of bindings) {
        const order = id === 'chain:trend' ? [source, 'eastmoney:symbol-trends'] : [source];
        stops.push(
          invest.provideScene({
            id,
            order,
            title: text(zh, en),
            version: 1,
            budgetMs: 20000,
            minIntervalMs,
            validate: (data) => valid(id, data) || 'Malformed ' + id,
          }),
        );
        for (const candidate of order)
          stops.push(invest.provideSceneBinding({ scene: id, source: candidate, sceneVersion: 1, plugin: name }));
      }
      return dispose;
    } catch (error) {
      dispose();
      throw error;
    }
  });
  ctx.inject(['investActions'], (runtime) =>
    (runtime.get('investActions') as ActionRegistry | undefined)?.register?.(focusAction(() => current)),
  );
}
