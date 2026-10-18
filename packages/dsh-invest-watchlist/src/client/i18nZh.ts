/**
 * 中文界面字典 —— **key 集合的真源**。
 *
 * 英文那份声明为 `satisfies Record<DictKey, string>`,所以少翻/多留一条都是编译错误。
 * 领域数据(分组名、备注)不在这里:它们来自用户的 `watchlist.json`。
 *
 * @module dsh-invest-watchlist/client/i18nZh
 */

export const DICT_ZH = {
  'tab.title': '自选',
  'tab.guide': '自选股',
  'tab.guideDescription': '自选股主表:分组、搜索、排序、详情与行情。',
  'window.title': '自选',

  'surface.loading': '正在加载自选…',
  'surface.empty': '自选为空:在下方输入代码添加,或从文件导入。',
  'surface.emptySearch': '没有匹配「{q}」的标的。',
  'surface.emptyGroup': '「{group}」里还没有标的。',
  'surface.error': '自选读取失败',
  'surface.retry': '重试',
  'surface.refresh': '立即刷新',
  'surface.refreshing': '正在刷新…',
  'surface.lastUpdated': '刷新于 {time}',
  'surface.neverUpdated': '还没刷新',
  'surface.sourceBackup': '主文件损坏,当前内容来自 .bak;修好或删除主文件后重试。',
  'surface.sourceDefault': '工作区里还没有 watchlist.json,已创建空自选。',
  'surface.count': '{n} 条',
  'surface.unique': '{n} 只',
  'surface.search': '搜索代码 / 名称',
  'surface.columns': '列',
  'surface.width': '宽度',
  'surface.groups': '分组',
  'surface.selectHint': '选中一行查看详情',
  'surface.close': '关闭',
  'surface.selected': '已选中 {name}',
  'surface.addPlaceholder': '输入代码,例如 BTCUSDT 或 binance:BTCUSDT',
  'surface.add': '添加',
  'surface.addHint': '裸代码用当前数据源补 venue;行情来自宿主真实数据源。',

  'group.all': '全部',
  'group.count': '{n} 只',

  'chrome.waiting': '等待行情',
  'chrome.avg': '均 {pct}',
  'chrome.more': '更多',
  'chrome.openWindow': '在投资工作台打开',
  'chrome.import': '导入 JSON…',
  'chrome.export': '导出 JSON',
  'chrome.reset': '重置自选…',
  'chrome.columns': '列',
  'chrome.refresh': '刷新',
  'chrome.sort': '排序',

  'column.name': '名称 / 代码',
  'column.price': '最新价',
  'column.pct': '涨跌幅',
  'column.chg': '涨跌额',
  'column.amount': '成交额',
  'column.turnover': '换手',
  'column.vr': '量比',
  'column.spark': '分时',
  'column.status': '状态',

  'status.live': '实时',
  'status.delayed': '延迟',
  'status.stale': '过期',
  'status.noQuote': '无行情',
  'status.simulated': '模拟',

  'detail.empty': '选中一行查看详情。',
  'detail.overview': '概览',
  'detail.intraday': '分时',
  'detail.daily': '日 K',
  'detail.prevClose': '前收',
  'detail.open': '开盘',
  'detail.high': '最高',
  'detail.low': '最低',
  'detail.volumeLabel': '成交量',
  'detail.amount': '成交额',
  'detail.updated': '更新时间',
  'detail.noSpark': '暂无分时数据。',
  'detail.noQuote': '暂无行情。',
  'detail.derived': '由分时收盘价派生,不是真实日 K。',

  'action.remove': '从自选移除',
  'action.pin': '置顶',
  'action.unpin': '取消置顶',
  'action.moveTo': '移到分组…',
  'action.copyCode': '复制代码',

  'confirm.remove': '从自选移除 {code}?',
  'confirm.cancel': '取消',
  'confirm.removeAction': '移除',

  'notice.added': '已添加 {name}',
  'notice.removed': '已移除',
  'notice.moved': '已移动',
  'notice.imported': '已导入 {n} 条',
  'notice.reset': '自选已重置',
  'notice.copied': '已复制代码',
  'notice.failed': '操作失败:{message}',
  'notice.conflict': '自选已被其它窗口修改,已重新读取。',
  'notice.importInvalid': '导入失败:文件不是合法的自选 JSON。',
  'notice.addInvalid': '请输入代码。',
  'notice.alreadyExists': '这只票已经在这个分组里了。',

  'settings.title': '自选',
  'settings.refreshSec': '刷新间隔(秒)',
  'settings.refreshSecHint': '窗口隐藏时暂停;1–300 秒。',
  'settings.density': '密度',
  'settings.densityCompact': '紧凑',
  'settings.densityComfortable': '舒适',
  'settings.colorScheme': '涨跌配色',
  'settings.colorSchemeCn': '中国(红涨绿跌)',
  'settings.colorSchemeIntl': '国际(绿涨红跌)',
  'settings.defaultGroup': '默认分组',
  'settings.loading': '正在读取设置…',
  'settings.unavailable': '设置不可用;使用默认值。',
  'settings.retry': '重试',
  'settings.saveFailed': '保存失败:{message}',

  'command.open': '打开自选',
  'command.add': '把代码加入自选',
  'shortcut.open': '打开自选',

  'import.title': '导入自选 JSON',
  'import.hint': '选择一份 watchlist.json(只含用户意图,不含价格)。',
  'import.confirm': '导入',
  'import.cancel': '取消',

  'error.title': '自选出错了',
  'error.unavailable': '自选暂不可用。',
  'error.conflict': '版本冲突:数据已被其它窗口修改。',
} as const;

/** 字典 key 的联合(英文那份用 `satisfies` 对齐)。 */
export type DictKey = keyof typeof DICT_ZH;
