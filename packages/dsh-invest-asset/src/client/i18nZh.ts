/**
 * 中文界面字典 —— **key 集合的真源**。
 *
 * 英文那份声明为 `satisfies Record<DictKey, string>`,所以少翻/多留一条都是编译错误。
 * 领域数据(账户名、策略名、标的代码)不在这里:它们来自核心的组合视图。
 *
 * @module dsh-invest-asset/client/i18nZh
 */

export const DICT_ZH = {
  'nav.title': '资产',
  'nav.description': '账户与策略组合的持仓、敞口与盈亏',
  'window.title': '资产',
  'command.open': '打开资产页',
  'shortcut.open': '打开资产页',

  'asset.loading': '正在读取资产…',
  'asset.refreshing': '正在刷新…',
  'asset.refresh': '刷新',
  'asset.retry': '重试',
  'asset.updated': '更新于 {time}',
  'asset.neverUpdated': '尚未读取',
  'asset.autoHint': '每 {sec} 秒自动刷新',
  'asset.notify.refreshed': '资产已刷新。',

  'asset.empty': '还没有可展示的账户或策略组合。',
  'asset.emptyHint': '在「策略」页创建账户或运行实例后,这里会显示它们的资产。',
  'asset.emptySlice': '这个分类下还没有组合。',

  'asset.kpi.equity': '总权益',
  'asset.kpi.cash': '现金',
  'asset.kpi.gross': '毛敞口',
  'asset.kpi.net': '净敞口',
  'asset.kpi.unrealized': '未实现盈亏',
  'asset.kpi.realized': '已实现盈亏',
  'asset.kpi.sub.cash': '现金 {value}',
  'asset.kpi.sub.gross': '毛敞口 {value}',
  'asset.kpi.sub.net': '净敞口 {value}',
  'asset.kpi.sub.positions': '持仓行 {n}',
  'asset.kpi.sub.accounts': '账户 {n}',
  'asset.kpi.sub.strategies': '策略 {n}',

  'asset.slice.account': '账户',
  'asset.slice.strategy': '策略',
  'asset.slice.count': '{n}',

  'asset.list.label': '组合',
  'asset.card.equity': '权益',
  'asset.card.cash': '现金',
  'asset.card.gross': '毛敞口',
  'asset.card.positions': '行数 {n}',
  'asset.card.asOf': '计算于 {time}',

  'asset.detail.positions': '持仓',
  'asset.detail.positionsCount': '行数 {n}',
  'asset.detail.noPositions': '没有持仓。',
  'asset.detail.noSelection': '从左侧选择一个组合查看持仓。',
  'asset.detail.net': '净敞口',
  'asset.detail.gross': '毛敞口',
  'asset.detail.realized': '已实现',
  'asset.detail.unrealized': '未实现',
  'asset.detail.id': '标识 {id}',
  'asset.detail.scope.account': '账户',
  'asset.detail.scope.strategy': '策略',

  'asset.col.instrument': '标的',
  'asset.col.qty': '数量',
  'asset.col.avgPrice': '均价',
  'asset.col.markPrice': '现价',
  'asset.col.notional': '市值',
  'asset.col.weight': '权重',
  'asset.col.unrealized': '未实现',

  'asset.side.long': '多',
  'asset.side.short': '空',
  'asset.side.flat': '平',

  'asset.recon.title': '对账残差({n})',
  'asset.recon.hint': '场所快照与本地成交派生的数量不一致,可能来自本系统之外的活动。',
  'asset.recon.instrument': '标的',
  'asset.recon.ours': '本地',
  'asset.recon.venue': '场所',
  'asset.recon.diff': '差额',

  'asset.failures.title': '组合读取失败:{n}',
  'asset.error.title': '读取资产失败',
  'asset.error.code': '错误码 {code}',
  'asset.error.stale': '下面显示的是上一次读到的数据,可能已过期。',

  'settings.title': '资产',
  'settings.loading': '正在读取设置…',
  'settings.unavailable': '设置服务不可用;当前显示默认值。',
  'settings.refreshSec': '刷新间隔(秒)',
  'settings.refreshSecHint': '1–300 秒;窗口不可见时暂停。',
  'settings.density': '密度',
  'settings.densityComfortable': '舒适',
  'settings.densityCompact': '紧凑',
  'settings.defaultSlice': '默认分类',
  'settings.sliceAccount': '账户',
  'settings.sliceStrategy': '策略',
  'settings.showReconciliation': '显示对账残差',
  'settings.showReconciliationHint': '场所数量与本地成交不一致时给出提示。',
  'asset.emptyAction': '让引导跑一个 paper 账户',
} as const;

/** 字典 key。 */
export type DictKey = keyof typeof DICT_ZH;
