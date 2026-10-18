/**
 * 中文(简体)字典 —— **key 集合的真源**。
 *
 * 其他语言的字典以 `satisfies Record<DictKey, string>` 声明(`./i18nEn.ts`),
 * 所以「少翻一条」与「多出一条废弃 key」都是编译错误,不需要测试来守。
 * 值的插值占位符写作 `{name}`。
 * @module dsh-invest/client/i18nZh
 */

export const DICT_ZH = {
  'tab.invest': '投资',
  'sidebar.guideDescription': '查看投资全生命周期的三个阶段。',

  'page.intro':
    '一笔投资从线索到交易要走完三个阶段。每个阶段都该有明确的产出物,'
    + '也有它最容易犯的错 —— 缺了产出,流程会退化成仪式;忘了错误,同类亏损会重复发生。',
  'page.banner':
    '三个阶段的模型已就绪;行情、持仓与交易记录尚未接入,'
    + '所以下面的产出物与常见错误是这套流程的检查清单,不是你的账户数据。',
  'page.artifacts': '产出',
  'page.pitfalls': '常见错误',
  'page.chip': 'v{v} · 静态数据',
  'page.footer':
    '{name} · v{v} · 行情、持仓与交易记录尚未接入;后续在这里把它们接到这张阶段表上。',
  'page.pending': '正在准备图表…',
  'page.readonly': '本页已被更新的连接接管,现在是只读的。',

  'settings.title': '投资工作台',
  'settings.hint': '这些偏好只决定界面怎么画,不改动阶段模型本身。',
  'settings.groupDisplay': '显示',
  'settings.showArtifacts': '产出物',
  'settings.showArtifactsHint': '每个阶段下方列出该产出什么。',
  'settings.showPitfalls': '常见错误',
  'settings.showPitfallsHint': '每个阶段下方列出最容易错在哪。',
  'settings.density': '密度',
  'settings.densityHint': '紧凑模式收窄行距,一屏能看到更多阶段。',
  'settings.densityComfortable': '宽松',
  'settings.densityCompact': '紧凑',
  'settings.show': '显示',
  'settings.hide': '隐藏',
  'settings.loading': '正在读取当前设置…',
  'settings.unavailable': '这套设置当前不可写(Host 未提供 dsh-invest 命名空间,或连接是只读的)。',
  'settings.open': '打开设置',

  'chart.status.loading': '加载中',
  'chart.status.ready': '就绪',
  'chart.status.unavailable': '数据源不可用',
  'chart.status.unresolved': '无法解析标的',
  'chart.toolbar.source': '数据源',
  'chart.toolbar.symbol': '标的',
  'chart.toolbar.apply': '切换',
  'chart.notice.switchEmpty': '标的不能为空',
  'chart.notice.switchFailed': '切换市场失败:{reason}',
  'chart.status.retry': '重试',
  'chart.source.direct': '直连',
  'chart.source.host': '宿主缓存',
  'chart.source.asOf': ' · asOf {asOf}',
  'chart.document.default': '默认文档',
  'chart.document.backup': '已用备份',
  'chart.document.degraded': '文档损坏,已用默认值',
  'chart.status.detail': '{message}',
  'chart.notice.initFailed': '图表未能初始化:{reason}',
  'chart.notice.restoreFailed': '图上的画线/指标未能恢复:{reason}',
  'chart.notice.saveFailed': '画线未能保存:{message}',
  'chart.notice.drawingsDisabled': '文档未读到,画线暂不保存(刷新重试)',
  'chart.notice.marketFailed': '市场变更未能保存,刷新后会恢复为文档里的市场',

  'error.title': '这一块没能画出来',
  'error.body': '界面在渲染时抛了错。阶段模型本身没有受影响,重试通常就能恢复。',
  'error.retry': '重试',

  'window.close': '关闭窗口',
  'window.orphan': '这个窗口的类型已经被注销了。窗口本身留着 —— 里面的状态还在,把它拖到一边或关掉都行。',
} satisfies Record<string, string>;

/** 字典的 key 联合。 */
export type DictKey = keyof typeof DICT_ZH;
