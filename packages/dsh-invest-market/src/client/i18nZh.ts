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
  'turnover.today': '今日累计',
  'turnover.previous': '上一交易日同期',
  'turnover.change': '较上一交易日同期',
  'turnover.noComparison': '暂无法匹配同一分钟，不给同比',
  'turnover.noSeries': '近 5 日序列暂不可用',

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
  'state.unavailable': '暂不可用',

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
  'emptyCard.action': '让引导检查数据源',
} as const;

/** 中文 key 的联合类型。 */
export type DictKey = keyof typeof DICT_ZH;
