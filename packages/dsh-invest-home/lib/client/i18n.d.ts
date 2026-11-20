/**
 * 字典注册表、离线回退与插值。
 *
 * `{name}` 占位符语法**照抄 harness** —— 装了语言服务时走 `ctx.locale.bind`,
 * 没装时走 `fallbackTranslate`,两条路径必须对同一份字典给出同一个结果。
 *
 * @module dsh-invest-home/client/i18n
 */
import type { LocaleFace } from './types.js';
import { DICT_EN } from './i18nEn.js';
import { DICT_ZH, type DictKey } from './i18nZh.js';
export { DICT_EN, DICT_ZH, type DictKey };
/** 本插件的字典命名空间。 */
export declare const NAMESPACE = "dsh-invest-home";
/** 没有语言服务时的默认语言(与核心一致)。 */
export declare const DEFAULT_LOCALE = "en";
/** 翻译函数。 */
export type Translate = (key: string, params?: Record<string, string | number>) => string;
/**
 * 按 `{name}` 语法插值。缺的占位符原样保留(便于一眼看出漏传)。
 * @param template - 模板。
 * @param params - 值。
 * @returns 插值后的字符串。
 */
export declare function interpolate(template: string, params?: Record<string, string | number>): string;
/**
 * 没有语言服务时的翻译。
 * @param key - 字典 key。
 * @param params - 插值参数。
 * @returns 默认语言下的字符串;key 不存在时返回 key 本身。
 */
export declare function fallbackTranslate(key: string, params?: Record<string, string | number>): string;
/**
 * 绑一个命名空间的翻译函数,并兜住未命中的 key。
 *
 * harness 的翻译未命中时原样返回 key;界面上显示 `asset.loading` 是不可接受的,
 * 所以命中不到就退到本地默认字典。
 * @param face - 语言面(可缺席)。
 * @param namespace - 命名空间。
 * @returns 翻译函数。
 */
export declare function boundTranslate(face: LocaleFace | undefined, namespace?: string): Translate;
/** 语言面的可观察持有者(服务可能比页面晚到)。 */
export interface LocaleSource {
    subscribe(listener: () => void): () => void;
    getSnapshot(): LocaleFace | undefined;
    set(face: LocaleFace | undefined): void;
}
/**
 * 造一个语言面持有者。
 * @returns 空的持有者。
 */
export declare function createLocaleSource(): LocaleSource;
/**
 * 非组件路径的翻译(导航标题/命令 label 是回调,不是渲染)。
 * @param source - 持有者。
 * @param key - key。
 * @param params - 参数。
 * @returns 当前语言下的字符串。
 */
export declare function translateWith(source: LocaleSource, key: string, params?: Record<string, string | number>): string;
