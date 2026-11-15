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
  'search.placeholder': '搜索当前标签',
  'search.clear': '清除搜索',
  'search.hint': '输入即过滤当前标签;切换标签会保留搜索词。',

  'messages.open': '消息',
  'messages.title': '消息',
  'messages.empty': '没有新的消息',
  'messages.emptyHint': '消息来源由下游插件提供,目前还没有接入。',

  'tabs.label': '首页内容标签',
  'tabs.empty': '还没有内容来源',
  'tabs.emptyHint': '装上带首页 tab 的插件(例如 dsh-invest-provider-viben)之后,关注 / 发现 / 推荐 / 热榜会出现在这里。',
} as const;

/** 中文键集合。 */
export type DictKey = keyof typeof DICT_ZH;
