/**
 * 七张东财卡片的界面文案(中文,key 集合的真源)。
 *
 * 卡片由首页的画布画外框;这里只有 body 里看得到的文字 —— 状态、列名、单位与详情
 * 的标题。板块名/股票名/涨跌数字是数据,不进字典。英文那份用 `satisfies
 * Record<DictKey, string>` 钉住奇偶性:漏一条或多一条都是编译错误。
 *
 * @module dsh-invest-provider-eastmoney/client/i18nZh
 */

export const DICT_ZH = {
  'state.loading': '加载中…',
  'state.empty': '暂无数据',
  'state.error': '加载失败',
  'state.retry': '重试',
  'state.stale': '行情可能已过期',

  'stock.rank': '排名',
  'stock.name': '名称',
  'stock.code': '代码',
  'stock.price': '价格',
  'stock.change': '涨跌幅',
  'stock.turnover': '成交额',
  'stock.summary.count': '{count} 只',
  'stock.summary.up': '{count} 涨',
  'stock.summary.down': '{count} 跌',
  'stock.summary.turnover': '成交额 {amount}',

  'sector.name': '板块',
  'sector.change': '涨跌幅',
  'sector.inflow': '主力净流入',
    'sector.summary.leader': '领涨 {name} {pct}',
  'sector.summary.inflow': '净流入 {amount}',
'sector.leader': '领涨股',

  'limitUp.count': '涨停数',
  'limitUp.countValue': '{count} 只',
  'limitUp.name': '名称',
  'limitUp.price': '价格',
  'limitUp.change': '涨跌幅',
  'limitUp.streak': '连板',
  'limitUp.firstBoard': '首板',
  'limitUp.streakValue': '{count}连板',
  'limitUp.time': '首封',
  'limitUp.reason': '原因',

  'flow.summary.in': '净流入 {amount}',
  'flow.summary.out': '净流出 {amount}',
  'flow.mainNet': '主力净流入',
  'flow.mainPct': '主力净占比',
  'flow.more': '查看更多',

  'calendar.date': '日期',
  'calendar.time': '时间',
  'calendar.event': '事件',
  'calendar.importance': '重要度',
  'calendar.country': '地区',
  'calendar.previous': '前值',
  'calendar.forecast': '预期',
  'calendar.actual': '实际',
  'calendar.high': '高',
  'calendar.medium': '中',
  'calendar.low': '低',
  'calendar.source': '数据来源：华尔街见闻',

  'ma.date': '日期',
  'ma.name': '交易标的',
  'ma.code': '股票代码',
  'ma.listed': '上市公司',
  'ma.acquirer': '买方',
  'ma.progress': '进展',
  'ma.amount': '金额',

  'dc.caption': '数据入口',
  'dc.captionHint': '在行情页查看',
  'dc.announcements': '公告',
  'dc.announcementsHint': '新股与公司公告',
  'dc.research': '研报',
  'dc.researchHint': '机构观点与评级',
  'dc.data': '数据',
  'dc.dataHint': '宏观与市场数据',
  'dc.news': '资讯',
  'dc.newsHint': '要闻与 7×24 快讯',
  'dc.note': '入口打开行情页；公告/研报在标的详情查看',

  'today.count': '{count} 条',
  'today.latest': '最近 {time}',
  'today.open': '查看原文',

  'detail.today': '今日要闻',
  'detail.stocks': '全部热门股票',
  'detail.sectors': '全部热门板块',
  'detail.limitUp': '全部涨停',
  'detail.capitalFlow': '全部主力净流入',
  'detail.calendar': '近期财经日历',
  'detail.ma': '近期并购重组',

  'intraday.title': '分时',
  'intraday.aria': '{ticker} 分时',
  'intraday.price': '最新',
  'intraday.average': '均价',
  'intraday.prevClose': '昨收',
  'intraday.change': '涨跌',
  'intraday.empty': '今日暂无分时。',
  'intraday.unavailable': '分时不可用',
  'intraday.timeout': '分时第一帧等待超时（{seconds}s）。',
  'intraday.loading': '分时加载中…',
  'column.turnover': '换手率',
  'column.pe': '市盈率',
} as const;

/** 一份字典必须覆盖的 key。 */
export type DictKey = keyof typeof DICT_ZH;
