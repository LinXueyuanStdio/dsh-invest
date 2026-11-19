/**
 * 界面装饰词的**中文键集合真源**。英文那份声明为 `satisfies Record<DictKey, string>`,
 * 少翻一条 / 多留一条都会是编译错误。
 *
 * 领域文案(provider 的 tab 标题、条目正文)不在这里:它们由下游插件自己注册。
 *
 * @module dsh-invest-home/client/i18nZh
 */

export const DICT_ZH = {
  'nav.title': '首页',
  'nav.description': '登录头像、搜索、消息,以及可被下游插件注入的内容标签。',

  'account.signIn': '登录',
  'account.signOut': '退出登录',
  'account.menu': '账号与登录',
  'account.loading': '正在读取登录状态…',
  'account.unavailable': '登录不可用',
  'account.unavailableHint': '登录状态读不出来,稍后可以再试一次。',
  'account.noProvider': '还没有插件提供登录方式',
  'account.noProviderHint': '装一个带登录能力的插件(例如 dsh-invest-provider-viben)之后,这里会出现登录入口。',
  'account.noForm': '这个登录方式没有提供表单',
  'account.noFormHint': '账号服务的提供方没有给出登录界面,暂时不能在这里登录。',
  'account.close': '关闭账号面板',
  'account.retry': '重试',
  'account.signedInAs': '已登录:{name}',

  'search.open': '搜索',
  'search.title': '搜索标的',
  'search.close': '关闭搜索',
  'search.placeholder': '输入代码或名称',
  'search.clear': '清除搜索',
  'search.loading': '正在搜索…',
  'search.warming': '标的库正在准备',
  'search.warmingHint': '第一次使用需要一点时间建立索引,稍后再试。',
  'search.empty': '没有找到',
  'search.emptyHint': '换个代码或名称试试。',
  'search.error': '搜索失败:{message}',
  'search.retry': '重试',
  'search.resultsLabel': '搜索结果',
  'search.unavailable': '搜索暂不可用',
  'search.unavailableHint': '还没有可用的搜索来源。',

  'messages.open': '消息',
  'messages.title': '消息',
  'messages.empty': '没有新的消息',
  'messages.close': '关闭消息',

  'tabs.label': '首页内容标签',
  'tabs.empty': '还没有内容来源',
  'tabs.emptyHint': '让引导按你关心的市场挑几只标的，再把五个页面讲一遍。',
  'tabs.emptyAction': '重新开始引导',

  'tab.discover': '发现',

  'cards.label': '首页卡片',
  'cards.customize': '自定义首页',
  'cards.allHidden': '首页卡片都关掉了',
  'cards.allHiddenHint': '用「自定义首页」把想看的卡片打开。',
  'cards.reorderFailed': '排序没有保存,已恢复原顺序。',

  'cards.customize.title': '自定义首页',
  'cards.customize.close': '关闭自定义首页',
  'cards.customize.save': '保存',
  'cards.customize.saving': '正在保存…',
  'cards.customize.cancel': '取消',
  'cards.customize.reset': '恢复默认',
  'cards.customize.up': '上移 {title}',
  'cards.customize.down': '下移 {title}',
  'cards.customize.span': '切换跨度 {title}',
  'cards.customize.spanOne': '单列',
  'cards.customize.spanTwo': '双列',
  'cards.customize.stale': '布局已被别处修改,请稍后重试',
  'cards.customize.syncing': '正在同步布局,暂时不能修改。',
  'cards.customize.unavailable': '布局同步不可用,暂时不能修改。',
  'cards.customize.saveFailed': '保存失败:{message}',
  'cards.customize.resetFailed': '恢复默认失败:{message}',

  'card.loading': '正在读取',
  'card.empty': '暂无数据',
  'card.error': '读取失败:{message}',
  'card.retry': '重试',
  'card.stale': '数据可能已过期',
  'card.live': '实时',
  'card.cached': '缓存',
  'card.cachedHint': '上次更新 {time}',
  'card.staleShort': '可能过期',
  'card.offline': '离线',
  'card.placeholder.title': '待安装数据源',
  'card.placeholder.hint': '需要安装 {provider} 数据源插件',
  'card.componentMissing': '卡片组件未加载',
  'card.componentMissingHint': '数据源已注册,但这个版本没有卡片组件。',

  'feed.title': '市场信息流',
  'feed.wire': '7×24 快讯',
  'feed.loading': '正在读取信息流…',
  'feed.loadingMore': '正在加载更多…',
  'feed.end': '已经到底了',
  'feed.empty': '暂时没有新的快讯',
  'feed.error': '信息流读取失败',
  'feed.retry': '重试',
  'feed.open': '查看原文',

  'detail.back': '返回',
} as const;

/** 中文键集合。 */
export type DictKey = keyof typeof DICT_ZH;
