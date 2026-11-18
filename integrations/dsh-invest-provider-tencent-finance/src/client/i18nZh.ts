/**
 * 「成交趋势」卡的界面文案（中文，key 集合的真源）。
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
  'state.stale': '行情可能已过期',

  'turnover.latest': '最新',
  'turnover.change': '较前一交易日',
  'turnover.dayChange': '较前日',
  'turnover.date': '日期',
  'turnover.amount': '成交额（元）',
  'turnover.caption': '近 {count} 个交易日两市成交额（沪 + 深）',
  'turnover.caveat': '日成交额；盘中最新一根为部分成交额，较前日的涨跌幅会偏低',
  'turnover.chartAria': '近 {count} 个交易日两市成交额走势',
  'detail.turnover': '两市成交额：最近 {count} 个交易日',
} as const;

/** 一份字典必须覆盖的 key。 */
export type DictKey = keyof typeof DICT_ZH;
