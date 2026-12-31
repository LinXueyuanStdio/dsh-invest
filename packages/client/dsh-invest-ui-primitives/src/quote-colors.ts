import { useMemo, useSyncExternalStore } from 'react';

export type QuoteScheme = 'cn' | 'intl';

export const QUOTE_PALETTES = Object.freeze({
  cn: Object.freeze({ up: '#f6465d', down: '#0ecb81' }),
  intl: Object.freeze({ up: '#0ecb81', down: '#f6465d' }),
});

export interface QuoteColors {
  readonly scheme: QuoteScheme;
  readonly up: string;
  readonly down: string;
}

export interface QuoteColorSource {
  readonly getSnapshot: () => QuoteColors;
  readonly subscribe: (notify: () => void) => () => void;
}

export function quoteColorSource(value: unknown): QuoteColorSource | undefined {
  const source = value as Partial<QuoteColorSource> | null;
  return typeof source?.getSnapshot === 'function' && typeof source.subscribe === 'function'
    ? source as QuoteColorSource : undefined;
}

// useSyncExternalStore 要求未变化的快照保持引用相同。
const snapshots = {
  cn: Object.freeze({ scheme: 'cn', ...QUOTE_PALETTES.cn }),
  intl: Object.freeze({ scheme: 'intl', ...QUOTE_PALETTES.intl }),
} as const;

export function quoteColorsOf(scheme: QuoteScheme): QuoteColors {
  return snapshots[scheme];
}

/** 0.17–0.22 的页面在同一批 CSS 变量写完之后更新这个标记。 */
export const QUOTE_SCHEME_ATTRIBUTE = 'data-dsh-invest-color-scheme';

function fromElement(root?: HTMLElement): QuoteColorSource {
  return {
    getSnapshot: () => root?.getAttribute(QUOTE_SCHEME_ATTRIBUTE) === 'intl' ? snapshots.intl : snapshots.cn,
    subscribe(notify) {
      const Observer = root?.ownerDocument.defaultView?.MutationObserver;
      if (!root || !Observer) return () => {};
      const observer = new Observer(notify);
      observer.observe(root, { attributeFilter: [QUOTE_SCHEME_ATTRIBUTE] });
      return () => observer.disconnect();
    },
  };
}

export function useQuoteColors(source: QuoteColorSource | undefined, root?: HTMLElement): QuoteColors {
  const store = useMemo(() => source ?? fromElement(root), [source, root]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
