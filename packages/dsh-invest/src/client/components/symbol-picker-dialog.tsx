/**
 * 标的搜索弹窗:按所选执行器的场馆搜宿主目录,多选(实时/模拟盘)或单选(回测)。
 *
 * 目录是宿主的 `/catalog/search`(与图表搜索同一份索引),搜索与翻页都在服务端做;
 * 弹窗只负责查询、去抖、滚动追加与草稿选择 —— 确认前不改调用方的状态。
 *
 * 回测引擎只吃一个标的,所以 `multiple=false` 时渲染单选的 radio:这是模式差异,
 * 不是同一份 UI 的两种画法。
 *
 * @module dsh-invest/client/components/symbol-picker-dialog
 */

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import type { Translate } from '../i18n.ts';
import type { SymbolSearchPage, SymbolSearchQuery, SymbolSearchRow } from '../trading-api.ts';

/** 一次取多少行。 */
const PAGE = 50;

/** 输入停顿多久才发请求。 */
const DEBOUNCE_MS = 220;

/** 入参。 */
export interface SymbolPickerDialogProps {
  readonly t: Translate;
  /** 候选场馆(来自选中的执行器);空数组等于没有可搜的目录。 */
  readonly venues: readonly string[];
  /** 场馆的展示名(来自 `/sources`);缺省显示 id。 */
  readonly venueLabels?: Readonly<Record<string, string>>;
  /** 打开时已选中的标的。 */
  readonly selected: readonly string[];
  /** 回测只能选一个。 */
  readonly multiple: boolean;
  readonly search: (query: SymbolSearchQuery) => Promise<SymbolSearchPage>;
  readonly onCancel: () => void;
  readonly onConfirm: (symbols: readonly string[]) => void;
}

/** 场馆展示名。 */
function venueNameOf(venues: Readonly<Record<string, string>> | undefined, venue: string): string {
  return venues?.[venue] ?? venue;
}

/**
 * 标的搜索弹窗。
 * @param props - 见 {@link SymbolPickerDialogProps}。
 * @returns 对话框。
 */
export function SymbolPickerDialog({ t, venues, venueLabels, selected, multiple, search, onCancel, onConfirm }: SymbolPickerDialogProps): ReactElement {
  const venueKey = venues.join(',');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<readonly SymbolSearchRow[]>([]);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [nonce, setNonce] = useState(0);
  const [picked, setPicked] = useState<readonly string[]>(selected);
  const generation = useRef(0);
  const inFlight = useRef(false);

  /* 查询 / 场馆 / 重试:从第一页重来(输入去抖)。 */
  useEffect(() => {
    const current = generation.current + 1;
    generation.current = current;
    setLoading(true);
    setError(undefined);
    const timer = setTimeout(() => {
      void search({ venues: venueKey === '' ? [] : venueKey.split(','), q: query, limit: PAGE }).then((page) => {
        if (generation.current !== current) return;
        setRows(page.rows);
        setCursor(page.nextCursor);
        setTotal(page.total);
      }).catch((caught: unknown) => {
        if (generation.current !== current) return;
        setError(caught instanceof Error ? caught.message : String(caught));
      }).finally(() => {
        if (generation.current === current) setLoading(false);
      });
    }, DEBOUNCE_MS);
    return () => { clearTimeout(timer); };
  }, [venueKey, query, nonce, search]);

  /** 追加下一页;滚动近底时调用。 */
  const loadMore = useCallback((): void => {
    if (inFlight.current || loading || cursor === undefined) return;
    inFlight.current = true;
    const current = generation.current;
    setLoadingMore(true);
    void search({ venues: venueKey === '' ? [] : venueKey.split(','), q: query, cursor, limit: PAGE }).then((page) => {
      if (generation.current !== current) return;
      setRows((existing) => {
        const seen = new Set(existing.map((row) => `${row.venue}:${row.ticker}`));
        return [...existing, ...page.rows.filter((row) => !seen.has(`${row.venue}:${row.ticker}`))];
      });
      setCursor(page.nextCursor);
      setTotal(page.total);
    }).catch((caught: unknown) => {
      if (generation.current === current) setError(caught instanceof Error ? caught.message : String(caught));
    }).finally(() => {
      if (generation.current === current) setLoadingMore(false);
      inFlight.current = false;
    });
  }, [cursor, loading, query, search, venueKey]);

  function toggle(row: SymbolSearchRow): void {
    const ticker = row.ticker;
    setPicked((current) => {
      if (!multiple) return [ticker];
      return current.includes(ticker) ? current.filter((entry) => entry !== ticker) : [...current, ticker];
    });
  }

  return (
    <Modal
      open
      title={t('trading.session.symbolSearch.title')}
      closeLabel={t('trading.session.close')}
      onClose={onCancel}
      className="dsh-invest-symbol-dialog"
      footer={(
        <div className="dsh-invest-symbol-footer">
          <span className="dsh-invest-symbol-count">
            {t('trading.session.symbolSearch.count').replace('{count}', String(picked.length))}
            {total > 0 ? <span className="dsh-invest-symbol-total">{t('trading.session.symbolSearch.total').replace('{total}', String(total))}</span> : null}
          </span>
          <Button variant="ghost" size="sm" onClick={onCancel}>{t('trading.session.cancel')}</Button>
          <Button variant="primary" size="sm" className="dsh-invest-symbol-apply" onClick={() => { onConfirm(picked); }}>
            {t('trading.session.symbolSearch.confirm')}
          </Button>
        </div>
      )}
    >
      <div className="dsh-invest-symbol-body">
        <div className="dsh-invest-symbol-search">
          <Input
            className="dsh-invest-symbol-input"
            data-modal-autofocus
            data-testid="symbol-search-input"
            value={query}
            placeholder={t('trading.session.symbolSearch.placeholder')}
            aria-label={t('trading.session.symbolSearch.placeholder')}
            onChange={(event) => { setQuery(event.target.value); }}
          />
        </div>
        {error === undefined ? null : (
          <div className="dsh-invest-symbol-error" role="alert">
            <span>{error}</span>
            <Button variant="ghost" size="sm" onClick={() => { setNonce((value) => value + 1); }}>{t('retry')}</Button>
          </div>
        )}
        {error !== undefined ? null : (
          <div
            className="dsh-invest-symbol-list"
            data-testid="symbol-search-results"
            onScroll={(event) => {
              const list = event.currentTarget;
              if (list.scrollTop + list.clientHeight >= list.scrollHeight - 48) loadMore();
            }}
          >
            {rows.map((row) => {
              const active = picked.includes(row.ticker);
              return (
                <label
                  key={`${row.venue}:${row.ticker}`}
                  className="dsh-invest-symbol-option"
                  data-active={String(active)}
                  data-ticker={row.ticker}
                >
                  <input
                    type={multiple ? 'checkbox' : 'radio'}
                    name={multiple ? undefined : 'dsh-invest-symbol-pick'}
                    checked={active}
                    onChange={() => { toggle(row); }}
                  />
                  <span className="dsh-invest-symbol-copy">
                    <strong>{row.ticker}</strong>
                    {row.name === undefined ? null : <small>{row.name}</small>}
                  </span>
                  <span className="dsh-invest-symbol-venue">{venueNameOf(venueLabels, row.venue)}</span>
                </label>
              );
            })}
            {loading ? <p className="dsh-invest-symbol-empty">{t('simulator.loading')}</p> : null}
            {!loading && rows.length === 0 ? <p className="dsh-invest-symbol-empty">{t('trading.session.symbolSearch.empty')}</p> : null}
            {loadingMore ? <p className="dsh-invest-symbol-empty">{t('simulator.loading')}</p> : null}
          </div>
        )}
      </div>
    </Modal>
  );
}
