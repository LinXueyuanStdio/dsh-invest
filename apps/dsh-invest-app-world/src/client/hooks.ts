/**
 * 页面用的小钩子：防抖、减弱动效、宿主涨跌色。
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { currentColorScheme, subscribeColorScheme, upDownColorsOf } from 'dsh-invest/client';
import type { UpDownColors } from './color.ts';

/** 延迟一个值；卸载或值变化会取消上一次计时。 */
export function useDebounced<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => { setDebounced(value); }, delayMs);
    return () => { clearTimeout(timer); };
  }, [value, delayMs]);
  return debounced;
}

/** 宿主是否要求减少动效。 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    try {
      return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (typeof matchMedia !== 'function') return undefined;
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    const update = (): void => { setReduced(query.matches); };
    update();
    query.addEventListener?.('change', update);
    return () => { query.removeEventListener?.('change', update); };
  }, []);
  return reduced;
}

/** 宿主当前涨跌配色；切设置时地球与图例一起更新。 */
export function useHostColors(): { readonly scheme: 'cn' | 'intl'; readonly colors: UpDownColors } {
  const scheme = useSyncExternalStore(subscribeColorScheme, currentColorScheme, currentColorScheme);
  return { scheme, colors: upDownColorsOf(scheme) };
}
