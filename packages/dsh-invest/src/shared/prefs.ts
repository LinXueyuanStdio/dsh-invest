/**
 * 用户偏好的**运行时**单一真源 —— 双半共享。
 *
 * 为什么这些字面量必须住在共享模块里,而不能一边写一遍:偏好是按**字段名**
 * 跨进程传递的(客户端 `set('panelSwitch', …)` → Host 按 `panelSwitch` 校验并落盘)。
 * 两边各写一份字符串,改名时没有任何东西会报错 —— 表现是「界面能点,点了没反应」,
 * 而这正是最难查的一类失效。
 *
 * 放在这里之后,`src/config.ts` 与 `src/client/settings.ts` 都从这同一个数组派生,
 * 于是「字段名漂移」变成了一个可以在测试里断言的结构事实
 * (见 `tests/host/config.spec.ts` 与 `tests/client/settings.spec.ts`)。
 * @module dsh-invest/shared/prefs
 */

/**
 * 后台会话请求打开面板时的处理方式。
 *
 *  · `switch` —— 直接把窗口切到请求方会话再开 tab(不打断 agent 的链路,代价是
 *    窗口会自己跳走);
 *  · `ask` —— 不切也不开,停下等用户批准。
 *
 * 默认取 `switch`:一启动就弹框的默认值会让「一句话把交易配起来」在半路停住,
 * 而把这个选择权交给用户,是设置卡片存在的理由。
 */
export const PANEL_SWITCH = ['switch', 'ask'] as const;

/** 后台会话请求面板时的处理方式。 */
export type PanelSwitch = (typeof PANEL_SWITCH)[number];

/**
 * 可以被用户改的字段名。顺序即表单顺序。
 *
 * 只剩行为类偏好:显示类那三条(产出物/常见错误/密度)在阶段页退化成兜底页之后
 * 已经没有使用者 —— 一个能改却什么都不影响的开关比没有更糟。
 */
export const PREF_FIELDS = ['panelSwitch', 'pinToSidebar'] as const;

/** 字段名联合。 */
export type SettingsField = (typeof PREF_FIELDS)[number];

/** 偏好的真值形状。 */
export interface InvestPrefs {
  panelSwitch: PanelSwitch;
  /**
   * 把投资工作台固定到宿主的**左侧栏**:注册原生 `sidebar.panellist` 入口与
   * 配对的 `main` 整页。
   *
   * 默认开 —— 左栏入口是「常驻可达」的那份,右栏 tab 仍然按会话按需打开。
   * 关掉只是不注册这两席(用户已经把它从左栏「取消固定」时不想再被加回来);
   * 右栏 tab 不受影响。
   */
  pinToSidebar: boolean;
}

/**
 * 偏好的默认值 —— 校验、表单、以及两侧的解析都从它派生。
 *
 * 它是**唯一**的兜底来源:客户端在读到畸形值时退回这里,host 在 schema 默认值
 * 与 `resolvePrefs` 里也用它。两处各写一份默认值迟早会分叉。
 */
export const DEFAULT_PREFS: InvestPrefs = {
  panelSwitch: 'switch',
  pinToSidebar: true,
};
