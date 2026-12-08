/**
 * 「成交趋势」「全球机会」两张卡的界面文案（中文，key 集合的真源）。
 *
 * 卡片由首页的画布画外框；这里只有 body 里看得到的文字 —— 状态、单位、列名与
 * 详情标题。日期/金额是数据，不进字典。英文那份用 `satisfies
 * Record<DictKey, string>` 钉住奇偶性：漏一条或多一条都是编译错误。
 *
 * @module dsh-invest-provider-tencent-finance/client/i18nZh
 */

export const DICT_ZH = {
  'state.loading': '加载中…',
  'state.empty': '暂无数据',
  'state.emptyHint': '稍后自动刷新',
  'state.error': '加载失败',
  'state.retry': '重试',

  'turnover.latest': '最新',
  'turnover.days': '{count} 日',
  'turnover.scope': '两市成交额（沪 + 深）',
  'turnover.change': '较前一交易日',
  'turnover.dayChange': '较前日',
  'turnover.date': '日期',
  'turnover.amount': '成交额（元）',
  'turnover.caveat': '日成交额；盘中最新一根为部分成交额，较前日的涨跌幅会偏低',
  'turnover.chartAria': '近 {count} 个交易日两市成交额走势（虚线为均值）',
  'detail.turnover': '两市成交额：最近 {count} 个交易日',

  // 全球机会：数据来自新浪，标签按资产 id 写（载荷里没有中文名）。
  'global.asset.sse': '上证指数',
  'global.asset.hangSeng': '恒生指数',
  'global.asset.nasdaq': '纳斯达克',
  'global.asset.kospi': '韩国综合',
  'global.asset.nikkei': '日经 225',
  'global.asset.brent': '布伦特原油',
  'global.asset.newYorkGold': '纽约黄金',
  'global.caption': '全球市场 · {count} 个资产',
  'global.breadth.up': '{count} 涨',
  'global.breadth.down': '{count} 跌',
  'global.breadth.flat': '{count} 平',
  'global.group.indices': '全球指数',
  'global.group.commodities': '商品',
  'global.asOf': '更新于 {time}',
  'global.source.sina': '数据来源：新浪财经',
  'global.source.tencent': '数据来源：腾讯行情',
  'global.unavailable': '暂无行情',
  'global.detailCaption': '全球市场：{count} 个资产的最新行情',
  'global.asset': '资产',
  'global.price': '最新',
  'global.change': '涨跌',
  'global.changePct': '涨跌幅',
  'global.open': '今开',
  'global.high': '最高',
  'global.low': '最低',
  'global.marketTime': '行情时间',
  'column.open': '开盘价',
} as const;

/** 一份字典必须覆盖的 key。 */
export type DictKey = keyof typeof DICT_ZH;
