/** 从同一份实时注册表发现数据能力。搜索不读账户、不开订阅、不触发上游。 */
import { codedError, type ActionRunContext } from '../../shared/actions.ts';
import type { ActionRegistry } from '../actions/registry.ts';
import { optionalInteger, optionalText, recordOf, requiredText } from '../actions/inputs.ts';
import { searchResources, type ResourceDeps } from './resources.ts';

type Row = Record<string, unknown>;
const keywords: Record<string, string> = {
  'data.view_instrument':
    '换源 跨市场 等价代码 同一事件 预测市场 选项 alternatives outcomes 合约信息 标的 公司 简况 新闻 资讯 公告 研报 主题 行业 估值 财务 合约 规格 永续 股票 杠杆 档位 保证金 强平 资金费率 funding leverage margin risk',
  'data.search_instrument': '代码 股票 永续 底层资产 underlyingType equity tradfi ticker',
  'data.list_catalogs': '目录 覆盖 市场 数据源 状态',
  'data.refresh_catalog': '刷新 更新目录',
  'data.screen_instruments': '筛选 选股 排行 市值 成交额 sql',
  'strategy.list': '策略 归因 组合 列表 strategy attribution',
  'strategy.status': '策略 归因 组合 持仓 权重 敞口 业绩 盈亏 收益 attribution exposure performance',
  'strategy.nav': '策略 归因 净值 业绩 收益 曲线 nav',
  'data.read_orderbook': '盘口 深度 买卖盘 orderbook',
  'data.read_trades': '公开成交 逐笔成交 分笔 trades',
  'data.read_quotes': '报价 价格 行情 最新价 成交额 快照',
  'data.read_bars': '历史 k线 蜡烛图 走势',
  'data.subscribe': '研究 订阅 提醒',
  'executor.list': '执行器 交易市场 模拟盘 凭据 手数 费用',
  'executor.list_accounts': '账户 资金余额 资产 实盘 持仓 订单 成交 交易流水 account',
  'executor.read_account': '账户 余额 权益 资产 实盘 盈亏 组合 敞口 对账 业绩 收益 balance exposure performance reconciliation',
  'executor.list_positions': '账户 持仓 仓位 权重 positions',
  'executor.list_orders': '账户 订单 挂单 orders',
  'executor.list_fills': '账户 成交 成交记录 fills',
  'executor.list_ledger_entries': '账户 资金 流水 资金流水 ledger',
  'executor.subscribe': '交易 订阅 持仓 订单 账户 策略 信号 执行会话',
};
const types = ['instrument', 'scene', 'dataset', 'action'] as const;

function score(text: string, tokens: string[]): number {
  const haystack = text.toLowerCase();
  return tokens.reduce((sum, token) => sum + (haystack.includes(token) ? 1 : 0), 0);
}

export function registerDataSearch(registry: ActionRegistry, deps: ResourceDeps): () => void {
  const describe = registry.describe(
    'data.discovery',
    '金融研究先 data.search({query}) 找数据和动作；已知资源用 data.search_instrument / search_dataset / search_scene。' +
      '完整传递 rows[].instrument 给 data.view_instrument（含公司、主题、合约规格、杠杆、费率、保证金分区）或 data.read_quotes 的 instruments。' +
      '账户资产用 executor.read_account / executor.list_positions，策略归因用 strategy.list / strategy.status / strategy.nav。sections 选分区，fields 选字段。公开数据无需交易账户。研究订阅用 data.subscribe，交易跟踪、持仓成交、策略信号优先 executor.subscribe。账户先 executor.list_accounts（常驻实盘 live）。' +
      '先等 view_action 返回再调用。缺字段请查来源与覆盖，不要推断为零或自行请求 HTTP。',
  );
  async function search(args: unknown, context?: ActionRunContext) {
    const query = requiredText(args, 'query', 200);
    const venue = optionalText(args, 'venue', 32);
    const market = optionalText(args, 'market', 64);
    const limit = optionalInteger(args, 'limit', 1, 100) ?? 20;
    const cursor = optionalText(args, 'cursor') ?? '0';
    if (!/^\d{1,9}$/.test(cursor)) throw codedError('bad-args', 'cursor 应来自上页 nextCursor');
    const offset = Number(cursor);
    const kinds = recordOf(args)?.types ?? types;
    if (!Array.isArray(kinds) || !kinds.length || kinds.some((kind) => !types.includes(kind))) {
      throw codedError('bad-args', 'types 只接受 instrument、scene、dataset、action');
    }
    const tokens = [
      ...new Set(
        query
          .toLowerCase()
          .split(/[\s,，、/]+/u)
          .filter(Boolean),
      ),
    ];
    // 中文长句保留金融词匹配，不把无关的单字当作召回条件。
    for (const word of new Set(Object.values(keywords).join(' ').split(' '))) {
      if (
        word.length > 1 &&
        query.toLowerCase().includes(word.toLowerCase()) &&
        !tokens.includes(word.toLowerCase())
      )
        tokens.push(word.toLowerCase());
    }
    const hits: { score: number; row: Row }[] = [];
    if (kinds.includes('action')) {
      for (const action of registry.list()) {
        const name = action.name;
        if (
          !name.startsWith('data.') &&
          !['strategy.list', 'strategy.status', 'strategy.nav'].includes(name) &&
          !/^executor\.(?:list|subscribe|unsubscribe|list_subscriptions|list_risk_rules|list_reconcile_policies|list_accounts|read_account|list_positions|list_orders|list_fills|list_ledger_entries|read_market|read_order_form)$/.test(
            name,
          )
        )
          continue;
        const rank = score([name, action.title, keywords[name] ?? ''].join(' '), tokens);
        if (rank)
          hits.push({
            score: rank,
            row: {
              kind: 'action',
              actionName: name,
              title: action.title,
              required: action.args.required ?? [],
              next: { name: 'view_action', args: { actionName: name } },
            },
          });
      }
    }
    if (kinds.includes('dataset') || kinds.includes('scene')) {
      for (const { keywords: terms, ...item } of searchResources(deps, '', context, true)) {
        if (!kinds.includes(item.kind)) continue;
        const target = item.kind === 'scene' ? { sceneId: item.sceneId } : { datasetId: item.datasetId };
        const text = JSON.stringify(item) + ' ' + (terms ?? '');
        const rank = score(text, tokens);
        if (rank)
          hits.push({
            score: rank + (venue && text.toLowerCase().includes(venue) ? 1 : 0),
            row: { ...item, next: { name: 'data.view_' + item.kind, args: target } },
          });
      }
    }
    const lookup = registry.get('data.search_instrument');
    const instrumentArgs = { query, ...(venue ? { venue } : {}), ...(market ? { market } : {}), limit: 20 };
    let instrumentSearch: Row | undefined;
    if (lookup && kinds.includes('instrument')) {
      try {
        const page = recordOf(await lookup.run(instrumentArgs, context));
        if (Array.isArray(page?.rows)) {
          for (const entry of page.rows) {
            const { instrument, name } = recordOf(entry) ?? {};
            if (instrument)
              hits.push({
                score: 2,
                row: { kind: 'instrument', instrument, name, next: { name: 'data.view_instrument', args: { instrument } } },
              });
          }
        }
        if (page?.nextCursor)
          instrumentSearch = { name: lookup.name, args: { ...instrumentArgs, cursor: page.nextCursor } };
      } catch {
        context?.signal?.throwIfAborted();
        instrumentSearch = { unavailable: true, name: lookup.name, args: instrumentArgs };
      }
    }
    const items = hits
      .sort((a, b) => b.score - a.score)
      .slice(offset, offset + limit)
      .map((hit) => hit.row);
    return {
      query,
      items,
      total: hits.length,
      instrumentSearch,
      ...(offset + limit < hits.length ? { nextCursor: String(offset + limit) } : {}),
      ...(hits.length
        ? {}
        : { hint: '用更短的关键词，或用 data.search_instrument、data.search_scene、data.search_dataset 浏览。' }),
    };
  }
  const remove = registry.register({
    name: 'data.search',
    side: 'host',
    idempotency: 'pure',
    title:
      '按关键词查标的、场景、数据集和金融动作，返回下一步调用。venue/market 过滤标的，venue 提升相关数据源排序。',
    args: {
      type: 'object',
      required: ['query'],
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: '关键词或代码，多个关键词用空格隔开' },
        types: { type: 'array', minItems: 1, items: { type: 'string', enum: types } },
        venue: { type: 'string' },
        market: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
        cursor: { type: 'string' },
      },
    },
    examples: [{ query: '永续 杠杆 资金费率' }, { query: '财经日历' }],
    links: ['data.search_instrument', 'data.search_scene', 'data.search_dataset', 'data.view_instrument'],
    returns: {
      type: 'object', required: ['query', 'items', 'total'],
      description: 'items[].next 给出可直接调用的动作。标的候选最多 20 个，更多用 instrumentSearch 翻页。',
      properties: {
        query: { type: 'string' }, total: { type: 'integer' }, nextCursor: { type: 'string' },
        items: { type: 'array', items: { type: 'object', properties: {
          kind: { type: 'string', enum: types }, next: { type: 'object' }, instrument: { type: 'object' },
          title: { type: ['string', 'object'] }, name: { type: 'string' }, description: { type: 'object' },
          plugin: { type: 'string' }, required: { type: 'array', items: { type: 'string' } },
          candidates: { type: 'array', items: { type: 'string' } },
          actionName: { type: 'string' }, datasetId: { type: 'string' }, sceneId: { type: 'string' },
        } } },
        instrumentSearch: { type: 'object' }, hint: { type: 'string' },
      },
    },
    run: search,
  });
  return () => {
    remove();
    describe();
  };
}
