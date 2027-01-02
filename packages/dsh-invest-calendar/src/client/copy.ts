const zh = {
  setup: '选择上方数据源添加 API Key，保存后日历会自动刷新。',
  title: '投资日历', tab: '日历', all: '全部', ipo: '新股', lockup: '解禁', macro: '财经',
  hk: '港股新股', hkClose: '港股认购截止', hkListing: '港股上市', fee: '入场费', subscription: '申购代码',
  fund: '基金', fundOpen: '基金开募', fundClose: '基金募集截止',
  prevWeek: '上一周', nextWeek: '下一周', prevMonth: '上个月', nextMonth: '下个月',
  expand: '展开月历', collapse: '收起月历', backToday: '回到今天', upcoming: '未来 90 天',
  today: '今天', week: '整周', zone: '北京时间', dates: '选择日期', category: '事件类型',
  search: '搜索事件、名称或代码', apply: '申购', ballot: '中签公布', listing: '上市',
  price: '发行价', rate: '中签率', shares: '解禁股数', ratio: '占总股本', value: '解禁市值',
  estimated: '预估', actual: '公布', forecast: '预期', previous: '前值', important: '重要',
  empty: '所选日期暂无已知事件', noMatch: '没有匹配的事件', reset: '清除筛选',
  short: { loading: '加载中', failed: '读取失败', stale: '旧数据', limited: '部分记录', missing: '未接入' },
  loading: '正在加载', failed: '暂时无法获取', stale: '显示上次数据', retry: '重试',
  limited: '仅显示部分记录', event: '项', events: '项', missing: '未接入数据源',
};
export type Copy = typeof zh;

const en: Copy = {
  setup: 'Choose a source above to add an API key. The calendar refreshes when you save.',
  title: 'Investment calendar', tab: 'Calendar', all: 'All', ipo: 'IPOs', lockup: 'Lock-ups', macro: 'Macro',
  hk: 'HK IPOs', hkClose: 'HK offer closes', hkListing: 'HK listing', fee: 'Entry fee', subscription: 'Offer code',
  fund: 'Funds', fundOpen: 'Fund opens', fundClose: 'Fund closes',
  prevWeek: 'Previous week', nextWeek: 'Next week', prevMonth: 'Previous month', nextMonth: 'Next month',
  expand: 'Show month', collapse: 'Hide month', backToday: 'Jump to today', upcoming: 'Next 90 days',
  today: 'Today', week: 'Full week', zone: 'Beijing time', dates: 'Choose date', category: 'Event type',
  search: 'Search events or tickers', apply: 'IPO opens', ballot: 'IPO results', listing: 'Listing',
  price: 'Offer price', rate: 'Allotment rate', shares: 'Shares released', ratio: 'Of total shares', value: 'Value',
  estimated: 'Estimate', actual: 'Actual', forecast: 'Forecast', previous: 'Previous', important: 'High impact',
  empty: 'No events found for these dates', noMatch: 'No matching events', reset: 'Clear filters',
  short: { loading: 'Loading', failed: 'Failed', stale: 'Stale', limited: 'Partial', missing: 'Missing' },
  loading: 'Loading', failed: 'Unavailable', stale: 'Showing last data', retry: 'Retry',
  limited: 'Partial results', event: 'event', events: 'events', missing: 'No data source',
};

export function copy(locale?: string): Copy {
  return locale?.startsWith('en') ? en : zh;
}
