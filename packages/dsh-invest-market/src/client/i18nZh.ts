/**
 * 中文界面字典（key 集合真源）。
 *
 * 英文那份声明为 `satisfies Record<DictKey, string>`：少一条、多一条都是编译错误。
 *
 * @module dsh-invest-market/client/i18nZh
 */

export const DICT_ZH = {
  'nav.title': '行情',
  'nav.description': '全球资产、A 股指数、涨跌家数、成交额、分时、排行、板块热点与资讯',

  'page.title': '行情',
  'page.subtitle': '沪深 A 股与全球市场',
  'page.refresh': '刷新',
  'page.updated': '更新于 {time}',
  'page.never': '等待数据',

  'status.preopen': '未开盘',
  'status.auction': '集合竞价',
  'status.trading': '交易中',
  'status.break': '午间休市',
  'status.closed': '已收盘',

  'section.global': '全球市场',
  'section.indices': 'A 股指数',
  'section.pulse': '市场脉搏',
  'section.trends': '指数分时',
  'section.movers': '个股排行',
  'section.hotspots': '板块热点',
  'section.news': '财经资讯',

  'global.sse': '上证指数',
  'global.hangSeng': '恒生指数',
  'global.nasdaq': '纳斯达克',
  'global.kospi': '韩国综合',
  'global.nikkei': '日经指数',
  'global.brent': '布伦特原油',
  'global.newYorkGold': '纽约金主连',

  'index.sse': '上证指数',
  'index.szse': '深证成指',
  'index.chinext': '创业板指',
  'index.star50': '科创综指',

  'breadth.label': '沪深涨跌家数',
  'breadth.rising': '涨',
  'breadth.falling': '跌',
  'breadth.flat': '平',

  'turnover.label': '两市成交额',
  'turnover.latestDay': '最新交易日 {date}',
  'turnover.previousDay': '上一交易日',
  'turnover.change': '较上一交易日',
  'turnover.caveat': '日成交额；盘中最新一根为部分成交额，涨跌幅会偏低',

  'movers.gainers': '涨幅榜',
  'movers.losers': '跌幅榜',
  'movers.netInflow': '净流入',
  'movers.netOutflow': '净流出',

  'hotspots.industry': '行业',
  'hotspots.concept': '概念',

  'news.headlines': '要闻',
  'news.flash': '7×24 快讯',

  'state.loading': '正在加载',
  'state.empty': '暂无数据',
  'state.error': '加载失败',
  'state.retry': '重试',
  'state.stale': '数据可能已过期',
  'state.staleChip': '旧数据',
  'state.cached': '上次数据',
  'state.cachedHint': '上次打开行情页时看到的数据（{time}），正在等新数据',
  'state.closed': '休市',
  'state.closedHint': '当前不是 A 股交易时段，显示最近一次收到的数据；开盘后自动更新。',
  'state.emptyHint': '数据源这次没有返回内容。',
  'state.emptyClosed': '休市期间没有新数据，开盘后会恢复。',
  'state.unavailable': '暂不可用',

  'instrument.open': '打开 {name}',
  'detail.research': '研报',
  'research.emptyHint': '这只股票暂时没有研报。',
  'research.errorHint': '研报暂时取不到。',
  'research.notStock': '这个标的没有研报。',
  'detail.fundFlow': '资金流',
  'fundFlow.latest': '最新',
  'fundFlow.date': '日期',
  'fundFlow.main': '主力净额',
  'fundFlow.pct': '主力占比',
  'fundFlow.super': '超大单',
  'fundFlow.large': '大单',
  'fundFlow.emptyHint': '这只标的没有资金流数据。',
  'fundFlow.errorHint': '资金流暂时取不到。',
  'fundFlow.notStock': '这个标的没有资金流。',
  'detail.sectors': '所属板块',
  'sectors.notStock': '这个标的没有所属板块。',
  'sectors.emptyHint': '东财没有返回所属板块。',
  'sectors.errorHint': '所属板块暂时取不到。',
  'sectors.open': '打开板块 {name}',
  'detail.constituents': '成分股',
  'constituents.count': '{count} 只成分股',
  'constituents.open': '打开 {name}',
  'constituents.emptyHint': '这个指数这次没有返回成分名单。',
  'constituents.errorHint': '成分名单暂时取不到。',
  'constituents.notIndex': '这个标的不是 A 股指数。',
  'constituents.official': '官方',
  'constituents.more': '再显示 {count} 只',
  'constituents.sh': '沪',
  'constituents.sz': '深',

  'error.rate-limited': '数据源限速，稍后重试',
  'error.not-covered': '这个数据源没有这项数据',
  'error.upstream-error': '数据源暂时不可用',
  'error.timeout': '还没有收到数据',
  'error.down': '连接已断开，正在重试',
  'error.bad-request': '请求参数不被接受',
  'error.unknown': '暂时无法加载',

  'chart.aria': '{name}分时',
  'emptyCard.title': '这一页还没有数据',
  'emptyCard.body': '行情由数据源插件供数：A股/ETF、加密、预测市场开箱即用；美股要 FMP Key，港股要长桥凭据。',
  'emptyCard.closedTitle': '当前休市',
  'emptyCard.closedBody': '现在不是 A 股交易时段，也没有可显示的上次数据；开盘后会自动更新。',
  'emptyCard.action': '让引导检查数据源',
} as const;

/** 中文 key 的联合类型。 */
export type DictKey = keyof typeof DICT_ZH;
