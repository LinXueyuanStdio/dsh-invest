/**
 * 界面装饰词的**中文键集合真源**。英文那份声明为 `satisfies Record<DictKey, string>`,
 * 少翻一条 / 多留一条都会是编译错误。
 *
 * 领域文案(provider 的 tab 标题、条目正文)不在这里:它们由下游插件自己注册。
 *
 * @module dsh-invest-home/client/i18nZh
 */
export declare const DICT_ZH: {
    readonly 'nav.title': '首页';
    readonly 'nav.description': '登录头像、搜索、消息,以及可被下游插件注入的内容标签。';
    readonly 'account.signIn': '登录';
    readonly 'account.signOut': '退出登录';
    readonly 'account.menu': '账号与登录';
    readonly 'account.loading': '正在读取登录状态…';
    readonly 'account.unavailable': '登录不可用';
    readonly 'account.unavailableHint': '登录状态读不出来,稍后可以再试一次。';
    readonly 'account.noProvider': '还没有插件提供登录方式';
    readonly 'account.noProviderHint': '装一个带登录能力的插件(例如 dsh-invest-provider-viben)之后,这里会出现登录入口。';
    readonly 'account.noForm': '这个登录方式没有提供表单';
    readonly 'account.noFormHint': '账号服务的提供方没有给出登录界面,暂时不能在这里登录。';
    readonly 'account.close': '关闭账号面板';
    readonly 'account.retry': '重试';
    readonly 'account.signedInAs': '已登录:{name}';
    readonly 'search.open': '搜索';
    readonly 'search.title': '搜索标的';
    readonly 'search.close': '关闭搜索';
    readonly 'search.placeholder': '输入代码或名称';
    readonly 'search.clear': '清除搜索';
    readonly 'search.loading': '正在搜索…';
    readonly 'search.warming': '标的库正在准备';
    readonly 'search.warmingHint': '第一次使用需要一点时间建立索引,稍后再试。';
    readonly 'search.empty': '没有找到';
    readonly 'search.emptyHint': '换个代码或名称试试。';
    readonly 'search.error': '搜索失败:{message}';
    readonly 'search.retry': '重试';
    readonly 'search.resultsLabel': '搜索结果';
    readonly 'search.unavailable': '搜索暂不可用';
    readonly 'search.unavailableHint': '还没有可用的搜索来源。';
    readonly 'messages.open': '消息';
    readonly 'messages.title': '消息';
    readonly 'messages.empty': '没有新的消息';
    readonly 'messages.close': '关闭消息';
    readonly 'tabs.label': '首页内容标签';
    readonly 'tabs.empty': '还没有内容来源';
    readonly 'tabs.emptyHint': '让引导按你关心的市场挑几只标的，再把五个页面讲一遍。';
    readonly 'tabs.emptyAction': '重新开始引导';
    readonly 'tab.discover': '发现';
    readonly 'cards.label': '首页卡片';
    readonly 'cards.customize': '自定义首页';
    readonly 'cards.allHidden': '首页卡片都关掉了';
    readonly 'cards.allHiddenHint': '用「自定义首页」把想看的卡片打开。';
    readonly 'cards.reorderFailed': '排序没有保存,已恢复原顺序。';
    readonly 'cards.customize.title': '自定义首页';
    readonly 'cards.customize.close': '关闭自定义首页';
    readonly 'cards.customize.save': '保存';
    readonly 'cards.customize.saving': '正在保存…';
    readonly 'cards.customize.cancel': '取消';
    readonly 'cards.customize.reset': '恢复默认';
    readonly 'cards.customize.up': '上移 {title}';
    readonly 'cards.customize.down': '下移 {title}';
    readonly 'cards.customize.span': '切换跨度 {title}';
    readonly 'cards.customize.spanOne': '单列';
    readonly 'cards.customize.spanTwo': '双列';
    readonly 'cards.customize.stale': '布局已被别处修改,请稍后重试';
    readonly 'cards.customize.syncing': '正在同步布局,暂时不能修改。';
    readonly 'cards.customize.unavailable': '布局同步不可用,暂时不能修改。';
    readonly 'cards.customize.saveFailed': '保存失败:{message}';
    readonly 'cards.customize.resetFailed': '恢复默认失败:{message}';
    readonly 'card.loading': '正在读取';
    readonly 'card.empty': '暂无数据';
    readonly 'card.error': '读取失败:{message}';
    readonly 'card.retry': '重试';
    readonly 'card.stale': '数据可能已过期';
    readonly 'card.live': '实时';
    readonly 'card.cached': '缓存';
    readonly 'card.cachedHint': '上次更新 {time}';
    readonly 'card.staleShort': '可能过期';
    readonly 'card.offline': '离线';
    readonly 'card.placeholder.title': '待安装数据源';
    readonly 'card.placeholder.hint': '需要安装 {provider} 数据源插件';
    readonly 'card.componentMissing': '卡片组件未加载';
    readonly 'card.componentMissingHint': '数据源已注册,但这个版本没有卡片组件。';
    readonly 'feed.title': '市场信息流';
    readonly 'feed.wire': '7×24 快讯';
    readonly 'feed.loading': '正在读取信息流…';
    readonly 'feed.loadingMore': '正在加载更多…';
    readonly 'feed.end': '已经到底了';
    readonly 'feed.empty': '暂时没有新的快讯';
    readonly 'feed.error': '信息流读取失败';
    readonly 'feed.retry': '重试';
    readonly 'feed.open': '查看原文';
    readonly 'detail.back': '返回';
};
/** 中文键集合。 */
export type DictKey = keyof typeof DICT_ZH;
