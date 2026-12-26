import type { ActionRegistry, InvestSeam, InvestAction } from 'dsh-invest';
import { catalogDataset, type Market } from './catalog.ts';
import { chains, text } from './shared/chains.ts';
import { valid } from './shared/market.ts';
export const name = 'dsh-invest-app-industry-chain';

const bindings = [
  ['chain:catalog', 'industry:instruments', '宿主标的目录', 'Host catalog', 30000],
  ['chain:global', 'yahoo:global-quotes', '海外股票行情', 'Overseas equities', 60000],
  ['chain:quotes', 'tencent:quotes', '环节公司行情', 'Company quotes', 5000],
  ['chain:gfex', 'gfex:futures-daily', '广期所结算', 'GFEX settlements', 21600000],
  ['chain:shfe', 'shfe:futures-daily', '上期所结算', 'SHFE settlements', 21600000],
  ['chain:trend', 'tencent:intraday', '个股分时', 'Intraday prices', 30000],
  ['chain:flow', 'eastmoney:stock-fund-flow', '个股资金流', 'Fund flows', 60000],
] as const;

const focus: InvestAction = {
  name: 'chain.focus',
  side: 'host',
  class: 'display',
  title: '打开产业链，定位产品并查看对应公司与行情',
  idempotency: 'pure',
  timeoutMs: 5000,
  args: {
    type: 'object',
    properties: {
      chain: { type: 'string', enum: chains.map((c) => c.id) },
      node: {
        type: 'string',
        description: chains
          .map((c) => c.id + ' = ' + c.nodes.map((n) => n.id + ' (' + n.name.zh + ')').join(', '))
          .join(' / '),
      },
    },
    required: ['chain'],
  },
  async run(args) {
    const input = args as { chain?: unknown; node?: unknown } | null;
    const chain = chains.find((c) => c.id === input?.chain);
    const node = chain?.nodes.find((n) => n.id === (input?.node === undefined ? chain.focus : input.node));
    if (!chain || !node) throw Object.assign(new Error('请指定有效产业链及其环节。'), { code: 'bad-args' });
    return { chain: chain.id, node: node.id, companies: node.firms.map((f) => f.symbol), inputs: node.inputs };
  },
  reveal(result) {
    const { chain, node } = result as { chain: string; node: string };
    return { kind: 'chain:focus', params: { chain, node } };
  },
};

interface Context {
  inject(deps: string[], cb: (ctx: { get(key: string): unknown }) => (() => void) | void): unknown;
}
export function apply(ctx: Context) {
  ctx.inject(['invest', 'investMarket'], (runtime) => {
    const invest = runtime.get('invest') as InvestSeam | undefined;
    const market = runtime.get('investMarket') as Market | undefined;
    if (market?.catalog && invest?.provideDataset) return invest.provideDataset(catalogDataset(market));
  });
  ctx.inject(['invest'], (runtime) => {
    const invest = runtime.get('invest') as InvestSeam | undefined;
    if (!invest?.provideScene || !invest.provideSceneBinding) return;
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
    (runtime.get('investActions') as ActionRegistry | undefined)?.register?.(focus),
  );
}
