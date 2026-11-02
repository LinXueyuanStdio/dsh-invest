/**
 * 组合原语 —— 每个插件面都由这些原子交叉而成，而不是各写一份字段。
 *
 * 四条约束：
 * 1. 这里只有**纯数据**：没有函数、没有类、没有 `Date` / `Map`；
 * 2. 每个原子只回答一个问题（是谁 / 叫什么 / 长什么样 / 排第几 / 有什么特性）；
 * 3. 领域描述符用 `interface X extends Identified<...>, Presentable, ...` 组合；
 * 4. 新增一个面时只组合，不改这里的原子。
 *
 * @module dsh-invest/shared/plugin/atom
 */

import type { LocalizedText } from '../locale.ts';
import type { Id, ProviderId } from '../ids.ts';
import type { ConnectionMode } from './kinds.ts';

/** 带稳定 id 的实体。 */
export interface Identified<K extends string> {
  readonly id: Id<K>;
}

/**
 * 一个插件面 = **描述符**（纯数据）+ **行为**（函数）。
 *
 * 六个面全部是这个形状，所以注册表、目录、wire 投影都只写一次：
 *   · `descriptor` 过 wire，可 JSON 序列化；
 *   · `behavior` 只在 host，函数不进 wire；
 *   · `Source` / `Exchange` / `Executor` / `LakeDriver` / `Engine` / `Chart`
 *     都是 `Facet<...>` 的别名，不再各造一个 `*Contribution`。
 */
export interface Facet<D, B> {
  readonly descriptor: D;
  readonly behavior: B;
}

/** 归属的插件包。 */
export interface Owned {
  readonly providerId: ProviderId;
}

/** 展示名。双语都必填 —— 与 `shared/locale.ts` 的 `LocalizedText` 同一份。 */
export interface Labelled {
  readonly label: LocalizedText;
}

/** 一句话说明。 */
export interface Described {
  readonly description?: LocalizedText;
}

/** 图标。 */
export interface Iconed {
  readonly icon?: IconRef;
}

/** 外部链接（官网 / 文档 / 申请 API Key / 状态页）。 */
export interface Linked {
  readonly links?: readonly Link[];
}

/** 可展示 = 名字 + 说明 + 图标 + 链接。 */
export interface Presentable extends Labelled, Described, Iconed, Linked {}

/** 排序权重；小的在前。 */
export interface Ordered {
  readonly order?: number;
}

/** 插件声明的特性标记；核心只认识自己那几条，未知的忽略。 */
export interface Featured {
  readonly features?: readonly FeatureId[];
}

/**
 * 插件私有的扩展数据。
 *
 * 键必须命名空间化（`binance/account`），核心**不解释**它的值。这条是为了让
 * 「某个交易所特有的一列」不再往核心账户/源类型上加字段。
 */
export interface Extensible {
  readonly extensions?: Readonly<Record<`${string}/${string}`, unknown>>;
}

/** 核心自带的图标。 */
export type BuiltinIconId =
  | 'bitcoin'
  | 'landmark'
  | 'candlestick'
  | 'wallet'
  | 'exchange'
  | 'chart'
  | 'lake'
  | 'engine';

/** 引用一个核心自带图标。 */
export interface BuiltinIcon {
  readonly kind: 'builtin';
  readonly id: BuiltinIconId;
}

/**
 * 插件自带的 SVG 片段。
 *
 * 只接受几何子集；校验见 `./icon.ts`。`body` 不是完整 `<svg>`，渲染方负责包外层。
 */
export interface SvgIcon {
  readonly kind: 'svg';
  /** 形如 `0 0 24 24`。 */
  readonly viewBox: string;
  /** 只允许白名单几何元素。 */
  readonly body: string;
}

/** 一个图标引用。 */
export type IconRef = BuiltinIcon | SvgIcon;

/**
 * 核心认识的特性。
 *
 * 开放联合：插件可以带自己的字符串，核心不认识的直接忽略（不报错、不阻塞注册）。
 */
export type FeatureId =
  | 'egress-ip'
  | 'leverage'
  | 'hedge-mode'
  | 'stop-limit'
  | (string & {});

/** 外部链接的用途。 */
export type LinkRel = 'homepage' | 'docs' | 'api-key' | 'support' | 'status';

/** 一条外部链接。 */
export interface Link {
  readonly rel: LinkRel;
  readonly url: string;
  /** 只对 `api-key` 有意义：实盘与测试网不是同一个站。 */
  readonly mode?: ConnectionMode;
  /** 可选的覆盖文案；缺省由界面按 `rel` 翻译。 */
  readonly label?: LocalizedText;
}
