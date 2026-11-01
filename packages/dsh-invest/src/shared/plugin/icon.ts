/**
 * 图标校验与降级。
 *
 * 插件允许带 SVG（裁定 5），但**不信任 wire**：只接受几何子集，拒绝脚本、
 * 事件属性、外部引用与超大片段。校验在注册时做一次，渲染前客户端再做一次。
 *
 * @module dsh-invest/shared/plugin/icon
 */

import { failure, type Result } from '../market/result.ts';
import type { BuiltinIconId, IconRef, SvgIcon } from './atom.ts';

/** 核心自带图标的闭集。 */
export const BUILTIN_ICONS: readonly BuiltinIconId[] = [
  'bitcoin',
  'landmark',
  'candlestick',
  'wallet',
  'exchange',
  'chart',
  'lake',
  'engine',
];

/** 兜底图标：认不出的一律退到它。 */
export const FALLBACK_ICON: IconRef = { kind: 'builtin', id: 'landmark' };

/** `body` 的字节上限。 */
export const MAX_SVG_BYTES = 8 * 1024;

/** 允许的 SVG 元素。 */
export const ALLOWED_SVG_TAGS: readonly string[] = [
  'path',
  'circle',
  'rect',
  'line',
  'polyline',
  'polygon',
  'g',
  'defs',
  'linearGradient',
  'stop',
];

const ALLOWED = new Set(ALLOWED_SVG_TAGS.map((tag) => tag.toLowerCase()));

/** `viewBox` 必须是四个有限数，且宽高为正。 */
const VIEW_BOX = /^\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*$/;

/** 明确禁止的元素。 */
const FORBIDDEN_TAGS = /<\s*\/?\s*(script|foreignObject|image|use|style|animate|animateTransform|animateMotion|set|iframe|object|embed|audio|video|canvas|text|tspan|textPath|filter|mask|pattern|marker|symbol|switch|a|svg)\b/i;

/** 事件属性。 */
const EVENT_ATTR = /\son[a-z]+\s*=/i;

/** 任何 href（内部/外链都拒绝；当前没有需要引用的图标）。 */
const HREF_ATTR = /(?:xlink:)?href\s*=/i;

/** 外部协议与可执行协议。 */
const EXTERNAL_URL = /(?:javascript|data|https?|ftp):/i;

/** CSS 注入面。 */
const CSS_INJECTION = /@import|expression\s*\(|behavior\s*:|url\s*\(\s*['"]?\s*(?:javascript|data|https?):/i;

/** 注释与 DOCTYPE/CDATA 都拒绝。 */
const MARKUP_TRICKS = /<!--|<!\[cdata\[|<!doctype/i;

/** 找出片段里的所有开/闭标签名。 */
const TAG = /<\s*\/?\s*([a-zA-Z][\w:-]*)/g;

/**
 * 校验并归一化一个 SVG 图标。
 * @param icon - 待校验的片段。
 * @returns 归一化后的片段，或一条可读的失败说明。
 */
export function sanitizeSvgIcon(icon: SvgIcon): Result<SvgIcon> {
  const viewBox = icon.viewBox.trim();
  const match = VIEW_BOX.exec(viewBox);
  if (match === null) {
    return fail('viewBox 必须是 `minX minY width height` 四个数');
  }
  const width = Number(match[3]);
  const height = Number(match[4]);
  if (!(width > 0) || !(height > 0)) {
    return fail('viewBox 的宽高必须大于 0');
  }
  const body = icon.body.trim();
  if (body === '') return fail('SVG body 不能为空');
  if (new TextEncoder().encode(body).length > MAX_SVG_BYTES) {
    return fail(`SVG body 超过 ${MAX_SVG_BYTES} 字节`);
  }
  if (MARKUP_TRICKS.test(body)) return fail('SVG 不能包含注释、DOCTYPE 或 CDATA');
  if (FORBIDDEN_TAGS.test(body)) return fail('SVG 含不允许的元素');
  if (EVENT_ATTR.test(body)) return fail('SVG 不能带事件属性');
  if (HREF_ATTR.test(body)) return fail('SVG 不能带 href / xlink:href');
  if (EXTERNAL_URL.test(body)) return fail('SVG 不能引用外部 URL');
  if (CSS_INJECTION.test(body)) return fail('SVG 不能包含 CSS 注入面');

  for (const tag of body.matchAll(TAG)) {
    const name = tag[1]?.toLowerCase();
    if (name === undefined || !ALLOWED.has(name)) {
      return fail(`SVG 元素 <${tag[1] ?? '?'}> 不在白名单内`);
    }
  }
  return { ok: true, value: { kind: 'svg', viewBox, body } };
}

/**
 * 校验一个图标引用；不合法时**降级**而不是拒绝整个插件。
 *
 * 图标是展示面：一个坏图标不该让一条行情源/一个执行器注册不上。
 * @param icon - 图标引用。
 * @returns 可渲染的图标（或 undefined）。
 */
export function sanitizeIcon(icon: IconRef | undefined): Result<IconRef | undefined> {
  if (icon === undefined) return { ok: true, value: undefined };
  if (icon.kind === 'builtin') {
    return { ok: true, value: isBuiltinIcon(icon.id) ? icon : FALLBACK_ICON };
  }
  return sanitizeSvgIcon(icon);
}

/**
 * 渲染前的最终取值：缺省或非法走兜底。
 * @param icon - 图标引用。
 * @returns 一定可渲染的图标。
 */
export function resolveIcon(icon: IconRef | undefined): IconRef {
  if (icon === undefined) return FALLBACK_ICON;
  if (icon.kind === 'builtin') return isBuiltinIcon(icon.id) ? icon : FALLBACK_ICON;
  const checked = sanitizeSvgIcon(icon);
  return checked.ok ? checked.value : FALLBACK_ICON;
}

/**
 * 一个字符串是不是核心自带图标 id。
 * @param value - 待检查的值。
 * @returns 是闭集成员时为 true。
 */
export function isBuiltinIcon(value: string): value is BuiltinIconId {
  return (BUILTIN_ICONS as readonly string[]).includes(value);
}

/** 造一条 SVG 失败说明。 */
function fail(message: string): Result<SvgIcon> {
  return {
    ok: false,
    error: failure('bad-request', 'icon/svg-invalid', `图标不可用：${message}`),
  };
}
