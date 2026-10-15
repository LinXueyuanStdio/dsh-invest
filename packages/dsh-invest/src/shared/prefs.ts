/**
 * 用户偏好的**运行时**单一真源 —— 双半共享。
 *
 * 为什么这些字面量必须住在共享模块里,而不能一边写一遍:偏好是按**字段名**
 * 跨进程传递的(客户端 `set('density', …)` → Host 按 `density` 校验并落盘)。
 * 两边各写一份字符串,改名时没有任何东西会报错 —— 表现是「界面能点,点了没反应」,
 * 而这正是最难查的一类失效。
 *
 * 放在这里之后,`src/config.ts` 与 `src/client/settings.ts` 都从这同一个数组派生,
 * 于是「字段名漂移」变成了一个可以在测试里断言的结构事实
 * (见 `tests/host/config.spec.ts` 与 `tests/client/settings.spec.ts`)。
 * @module dsh-invest/shared/prefs
 */

/** 二态显示开关的取值。 */
export const SHOW_HIDE = ['show', 'hide'] as const;

/** 二态显示开关。 */
export type ShowHide = (typeof SHOW_HIDE)[number];

/** 行密度的取值。 */
export const DENSITIES = ['comfortable', 'compact'] as const;

/** 行密度。 */
export type Density = (typeof DENSITIES)[number];

/** 可以被用户改的字段名。顺序即表单顺序。 */
export const PREF_FIELDS = ['showArtifacts', 'showPitfalls', 'density'] as const;

/** 字段名联合。 */
export type SettingsField = (typeof PREF_FIELDS)[number];

/** 偏好的真值形状。 */
export interface InvestPrefs {
  showArtifacts: ShowHide;
  showPitfalls: ShowHide;
  density: Density;
}

/**
 * 偏好的默认值 —— 校验、表单、以及两侧的解析都从它派生。
 *
 * 它是**唯一**的兜底来源:客户端在读到畸形值时退回这里,host 在 schema 默认值
 * 与 `resolvePrefs` 里也用它。两处各写一份「默认 show」迟早会分叉。
 */
export const DEFAULT_PREFS: InvestPrefs = {
  showArtifacts: 'show',
  showPitfalls: 'show',
  density: 'comfortable',
};
