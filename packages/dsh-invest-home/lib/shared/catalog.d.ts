/**
 * 发现页的**期望目录**:10 张同花顺式卡片的 id / 双语文案 / 默认顺序与跨度 /
 * 所需 dataset / 期望提供方。
 *
 * 它不是卡片实现:真卡的组件、dataset provider、详情组件都在数据源插件里。home
 * 从不 import 任何 provider 的代码,只留这份种子 —— 插件没装时默认布局仍开箱有
 * 10 个位置,并显示「待安装数据源」。
 *
 * 顺序按 Spec §6.4 的表;`defaultOrder` 与数组下标一致(1 基),给外部工具读。
 *
 * @module dsh-invest-home/shared/catalog
 */
import type { HomeCardSeed } from './cards.js';
/** 内置的 10 张期望卡片,顺序即默认布局顺序。 */
export declare const HOME_CARD_SEED: readonly HomeCardSeed[];
