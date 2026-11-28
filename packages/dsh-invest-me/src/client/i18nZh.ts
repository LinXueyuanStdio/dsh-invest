/**
 * 界面装饰词的**中文键集合真源**。英文那份声明为 `satisfies Record<DictKey, string>`,
 * 少翻一条 / 多留一条都会是编译错误。
 *
 * 条目标题与状态属于首批种子条目,进字典;下游插件的条目文案由它们自己的字典负责。
 *
 * @module dsh-invest-me/client/i18nZh
 */

export const DICT_ZH = {
  'nav.title': '我的',
  'nav.description': '设置、工具与低频入口。图表、自选与画布在它们自己的页面。',

  'me.title': '我的',
  'me.lede': '边缘性、支持性与低频功能的入口。图表、自选与画布留在它们自己的页面。',
  'me.empty.title': '还没有入口',
  'me.empty.hint': '安装带「我的」条目的插件后,这里会出现。',
  'me.notice.unavailable': '「{title}」还没有接入页面。',
  'me.notice.failed': '打不开「{title}」,稍后再试。',
  'me.back': '返回',
  'me.loading': '正在读取…',
  'me.retry': '重试',
  'me.rowAria': '{title}，{status}',

  'entry.about.title': '更新与关于',
  'entry.about.status.idle': '版本与更新',
  'entry.about.status.checking': '正在检查更新…',
  'entry.about.status.available': '可更新至 {version}',
  'entry.about.status.upToDate': '已是最新版本',
  'entry.about.status.blocked': '新版本需要更新的 DSH',
  'entry.about.status.unavailable': '这个安装不支持在线更新',
  'entry.about.status.error': '更新检查失败',
  'entry.about.status.failed': '上次更新失败',
  'entry.about.status.updating': '正在更新…',
  'entry.about.status.restartRequired': '需要重启',
  'entry.about.status.unknown': '版本信息不可用',
  'entry.data.title': '数据目录',
  'entry.data.status': '工作区与缓存位置',
  'entry.diagnostics.title': '诊断与日志',
  'entry.diagnostics.status': '客户端日志与运行诊断',

  'page.about.title': '更新与关于',
  'page.about.version': '已装版本',
  'page.about.channel': '发布通道',
  'page.about.status': '状态',
  'page.about.check': '检查更新',
  'page.about.checking': '正在检查…',
  'page.about.unknown': '未知',
  'page.about.unavailable': '这个部署没有更新能力。',
  'page.about.note': '安装新版本请到宿主的「设置 → 关于」。',
  'page.about.state.idle': '还没有检查',
  'page.about.state.available': '可更新至 {version}',
  'page.about.state.upToDate': '已是最新版本',
  'page.about.state.checking': '正在检查更新…',
  'page.about.state.blocked': '新版本需要更新的 DSH',
  'page.about.state.unavailable': '这个安装不支持在线更新',
  'page.about.state.error': '更新检查失败',
  'page.about.state.failed': '上次更新失败',
  'page.about.state.updating': '正在更新…',
  'page.about.state.restartRequired': '需要重启',

  'page.data.title': '数据目录',
  'page.data.workspace': '工作区数据',
  'page.data.charts': '图表',
  'page.data.clientLog': '客户端日志',
  'page.data.hostLogs': '宿主日志',
  'page.data.noWorkspace': '当前会话没有工作区信息。',
  'page.data.copy': '复制',
  'page.data.copied': '已复制',
  'page.data.copyFailed': '复制失败',

  'page.diagnostics.title': '诊断与日志',
  'page.diagnostics.health': '健康检查',
  'page.diagnostics.healthOk': '正常',
  'page.diagnostics.healthFailed': '读取失败',
  'page.diagnostics.version': '插件版本',
  'page.diagnostics.build': '构建时间',
  'page.diagnostics.storage': '存储',
  'page.diagnostics.locale': '界面语言',
  'page.diagnostics.clientLog': '客户端日志',
  'page.diagnostics.hostLogs': '宿主日志',
  'page.diagnostics.copy': '复制诊断信息',
  'page.diagnostics.copied': '已复制',
  'page.diagnostics.failed': '复制失败',
  'page.diagnostics.loading': '正在读取健康信息…',
  'page.diagnostics.retry': '重试',
  'page.diagnostics.noWorkspace': '当前会话没有工作区信息。',
} as const;

/** 字典 key 的联合类型。 */
export type DictKey = keyof typeof DICT_ZH;
