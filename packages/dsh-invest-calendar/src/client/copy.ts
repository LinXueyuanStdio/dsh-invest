const zh = {
  title: '投资日历', tab: '日历', all: '全部', ipo: '新股', lockup: '解禁', macro: '财经',
  today: '今天', week: '未来 7 天', zone: '北京时间', dates: '选择日期', category: '事件类型',
  search: '搜索事件、名称或代码', apply: '申购', ballot: '中签公布', listing: '上市',
  price: '发行价', rate: '中签率', shares: '解禁股数', ratio: '占总股本', value: '解禁市值',
  estimated: '预估', actual: '公布', forecast: '预期', previous: '前值', important: '重要',
  empty: '所选日期暂无已知事件', noMatch: '没有匹配的事件', reset: '清除筛选',
  loading: '正在加载', failed: '暂时无法获取', stale: '显示上次数据', retry: '重试',
  limited: '仅显示部分记录', event: '项', events: '项', missing: '未接入数据源',
};
export type Copy = typeof zh;

const en: Copy = {
  title: 'Investment calendar', tab: 'Calendar', all: 'All', ipo: 'IPOs', lockup: 'Lock-ups', macro: 'Macro',
  today: 'Today', week: 'Next 7 days', zone: 'Beijing time', dates: 'Choose date', category: 'Event type',
  search: 'Search events or tickers', apply: 'IPO opens', ballot: 'IPO results', listing: 'Listing',
  price: 'Offer price', rate: 'Allotment rate', shares: 'Shares released', ratio: 'Of total shares', value: 'Value',
  estimated: 'Estimate', actual: 'Actual', forecast: 'Forecast', previous: 'Previous', important: 'High impact',
  empty: 'No events found for these dates', noMatch: 'No matching events', reset: 'Clear filters',
  loading: 'Loading', failed: 'Unavailable', stale: 'Showing last data', retry: 'Retry',
  limited: 'Partial results', event: 'event', events: 'events', missing: 'No data source',
};

export function copy(locale?: string): Copy {
  return locale?.startsWith('en') ? en : zh;
}
