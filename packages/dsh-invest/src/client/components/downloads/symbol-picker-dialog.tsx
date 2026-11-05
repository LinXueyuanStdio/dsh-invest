/**
 * 标的选择弹窗:搜索 + 分页 + 多选。
 *
 * ### 目录只从 host 读
 *
 * 一份「我们以为存在的」标的清单比没有清单更糟:用户会选中一批 host 解析不了的
 * 代码,而提交时才看到一句 selector 解析失败。所以这里只画 `listSymbols()` 回的行,
 * 空目录就明说空。
 *
 * ### 分页与搜索是**服务端**的
 *
 * 533 个标的不该一次拉完(host 也有上限),搜索也不该在客户端过滤一页 —— 那只会在
 * 结果里悄悄丢掉不在当前页的匹配项。每次条件变化都重新从第一页读;`q` 变化时旧
 * 请求可能晚到,所以用一个自增序号丢弃过期响应(不做 debounce:多打一个字就少一次
 * 错误结果,而晚到的响应本来就要丢)。
 *
 * ### 取消不改变已选
 *
 * `selected` 是打开时的快照,勾选只改本地状态;`确定` 才回填。`取消` 直接丢弃本地
 * 选择 —— 否则「取消」会变成一次更大范围的确认。
 *
 * ### 分类 tab 只有「全部 / 已选」
 *
 * 分类需要 host 给出可信的分组(板块/类型),而 `listSymbols()` 没有这个字段。v1 用
 * 两个真 tab,不按代码前缀现编分类 —— 编出来的分类会和真实市场结构对不上。
 *
 * @module dsh-invest/client/components/downloads/symbol-picker-dialog
 */

import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { useModalLayer } from '@deepseek-ai/dsh-client-ui-primitives';
import type { DownloadsApi } from '../../downloads-api.ts';
import type { Translate } from '../../i18n.ts';

/** 每页多少个标的;host 对 symbols 的上限是 200,100 是「一屏能读完」的量。 */
const PAGE_SIZE = 100;

/** 标的选择器入参。 */
export interface SymbolPickerDialogProps {
  readonly t: Translate;
  readonly api: DownloadsApi;
  readonly venue: string;
  readonly marketType: string;
  /** 打开时已选的标的(快照);取消时原样留给调用方。 */
  readonly selected: readonly string[];
  readonly onCancel: () => void;
  /** 确定:回填这一份勾选结果。 */
  readonly onApply: (symbols: readonly string[]) => void;
}

/** 列表的加载态。 */
type LoadState = 'loading' | 'ready' | 'error';

/** 失败折成一句人话(与页面同一条口径)。 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 标的选择弹窗。
 * @param props - 见 {@link SymbolPickerDialogProps}。
 * @returns 弹窗。
 */
export function SymbolPickerDialog({
  t, api, venue, marketType, selected, onCancel, onApply,
}: SymbolPickerDialogProps): ReactElement {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalLayer(dialogRef, true, onCancel);

  const [tab, setTab] = useState<'all' | 'selected'>('all');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<readonly string[]>([...selected]);
  const [rows, setRows] = useState<readonly string[]>([]);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [load, setLoad] = useState<LoadState>('loading');
  const [errorText, setErrorText] = useState<string | undefined>(undefined);
  const [reloadKey, setReloadKey] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  /** 过期响应的判据:只有最后一次请求的结果能落到界面上。 */
  const sequence = useRef(0);

  useEffect(() => {
    const mine = sequence.current + 1;
    sequence.current = mine;
    setLoad('loading');
    // 旧条件的 cursor 不能留给新条件:它指向的是一份已经作废的排序位置。
    setCursor(null);
    void api.listSymbols({
      venue,
      marketType,
      order: 'symbol',
      limit: PAGE_SIZE,
      ...(query === '' ? {} : { q: query }),
    }).then((page) => {
      if (sequence.current !== mine) return;
      setRows(page.symbols);
      setTotal(page.total);
      setCursor(page.nextCursor);
      setLoad('ready');
      setErrorText(undefined);
    }, (error: unknown) => {
      if (sequence.current !== mine) return;
      setLoad('error');
      setErrorText(messageOf(error));
    });
  }, [api, marketType, query, reloadKey, venue]);

  const more = async (): Promise<void> => {
    if (cursor === null || loadingMore) return;
    /*
     * 续页也可能过期:请求在飞的时候用户改了搜索词,host 回的是**旧条件**的下一页。
     * 用发起时的序号比对,过期就整段丢弃(不 setState),否则新列表会被旧结果污染。
     */
    const mine = sequence.current;
    setLoadingMore(true);
    try {
      const page = await api.listSymbols({
        venue,
        marketType,
        order: 'symbol',
        limit: PAGE_SIZE,
        cursor,
        ...(query === '' ? {} : { q: query }),
      });
      if (sequence.current !== mine) return;
      setRows((current) => [...current, ...page.symbols]);
      setTotal(page.total);
      setCursor(page.nextCursor);
    } catch (error) {
      if (sequence.current !== mine) return;
      setLoad('error');
      setErrorText(messageOf(error));
    } finally {
      setLoadingMore(false);
    }
  };

  const toggle = (symbol: string): void => {
    setPicked((current) => (current.includes(symbol)
      ? current.filter((one) => one !== symbol)
      : [...current, symbol]));
  };

  const visible = useMemo(() => (tab === 'selected'
    ? picked.filter((symbol) => symbol.toLowerCase().includes(query.trim().toLowerCase()))
    : rows), [picked, query, rows, tab]);

  return createPortal(
    (
      <div className="dsh-invest-downloads-modal-backdrop is-nested">
        <div
          ref={dialogRef}
          className="dsh-invest-downloads-dialog is-wide"
          role="dialog"
          aria-modal="true"
          aria-label={t('downloads.symbol.title')}
          data-testid="downloads-symbol-dialog"
        >
          <div className="dsh-invest-downloads-dialog-head">
            <h3 className="dsh-invest-downloads-dialog-title">{t('downloads.symbol.title')}</h3>
          </div>
          <div className="dsh-invest-downloads-symbol-body">
            <div className="dsh-invest-downloads-symbol-main">
              <label className="dsh-invest-downloads-search">
                <Search size={12} aria-hidden="true" />
                <input
                  type="search"
                  data-testid="downloads-symbol-search"
                  aria-label={t('downloads.symbol.search')}
                  placeholder={t('downloads.symbol.search')}
                  value={query}
                  onChange={(event) => { setQuery(event.target.value); }}
                />
              </label>
              <div className="dsh-invest-downloads-dialog-row" role="group" aria-label={t('downloads.symbol.title')}>
                <button
                  type="button"
                  className="dsh-invest-downloads-action"
                  data-action="symbol-tab-all"
                  aria-pressed={tab === 'all'}
                  onClick={() => { setTab('all'); }}
                >
                  {t('downloads.symbol.tab.all')}
                </button>
                <button
                  type="button"
                  className="dsh-invest-downloads-action"
                  data-action="symbol-tab-selected"
                  aria-pressed={tab === 'selected'}
                  onClick={() => { setTab('selected'); }}
                >
                  {t('downloads.symbol.tab.selected')} {picked.length}
                </button>
              </div>

              {tab === 'all' && load === 'loading' ? (
                <p className="dsh-invest-downloads-placeholder" data-testid="downloads-symbol-loading">
                  {t('downloads.symbol.loading')}
                </p>
              ) : null}
              {tab === 'all' && load === 'error' ? (
                <div className="dsh-invest-downloads-dialog-error" data-testid="downloads-symbol-error" role="alert">
                  <span>{t('downloads.symbol.error')} {errorText}</span>
                  <button
                    type="button"
                    className="dsh-invest-downloads-action"
                    data-action="symbol-retry"
                    onClick={() => { setReloadKey((count) => count + 1); }}
                  >
                    {t('downloads.symbol.retry')}
                  </button>
                </div>
              ) : null}

              {tab === 'all' && load === 'ready' && total > 0 ? (
                <p className="dsh-invest-downloads-dialog-hint" data-testid="downloads-symbol-total">
                  {t('downloads.symbol.total', { count: total })}
                </p>
              ) : null}

              {visible.length === 0 && (tab === 'selected' || load === 'ready') ? (
                <p className="dsh-invest-downloads-placeholder" data-testid="downloads-symbol-empty">
                  {tab === 'selected' ? t('downloads.symbol.selectedEmpty') : t('downloads.symbol.empty')}
                </p>
              ) : (
                <ul className="dsh-invest-downloads-symbol-list" data-testid="downloads-symbol-list">
                  {visible.map((symbol) => (
                    <li key={symbol}>
                      <button
                        type="button"
                        className="dsh-invest-downloads-symbol-row"
                        data-action="symbol-row"
                        data-symbol={symbol}
                        aria-pressed={picked.includes(symbol)}
                        onClick={() => { toggle(symbol); }}
                      >
                        {symbol}
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {tab === 'all' && cursor !== null ? (
                <button
                  type="button"
                  className="dsh-invest-downloads-more"
                  data-action="symbol-more"
                  disabled={loadingMore}
                  onClick={() => { void more(); }}
                >
                  {t('downloads.symbol.more')}
                </button>
              ) : null}
            </div>

            <aside className="dsh-invest-downloads-symbol-side">
              <p className="dsh-invest-downloads-dialog-label">{t('downloads.symbol.selectedTitle')}</p>
              <div className="dsh-invest-downloads-symbol-selected" data-testid="downloads-symbol-selected">
                {picked.length === 0 ? (
                  <span className="dsh-invest-downloads-dialog-hint">{t('downloads.symbol.selectedEmpty')}</span>
                ) : picked.map((symbol) => (
                  <button
                    key={symbol}
                    type="button"
                    className="dsh-invest-downloads-symbol-chip"
                    data-action="symbol-remove"
                    data-symbol={symbol}
                    aria-label={`${t('downloads.symbol.remove')} ${symbol}`}
                    onClick={() => { toggle(symbol); }}
                  >
                    {symbol}
                  </button>
                ))}
              </div>
            </aside>
          </div>
          <div className="dsh-invest-downloads-dialog-foot">
            <button
              type="button"
              className="dsh-invest-downloads-action"
              data-action="symbol-reset"
              onClick={() => { setPicked([]); }}
            >
              {t('downloads.symbol.reset')}
            </button>
            <button type="button" className="dsh-invest-downloads-action" data-action="symbol-cancel" onClick={onCancel}>
              {t('downloads.symbol.cancel')}
            </button>
            <button
              type="button"
              className="dsh-invest-downloads-action is-primary"
              data-action="symbol-apply"
              onClick={() => { onApply(picked); }}
            >
              {t('downloads.symbol.apply')}
            </button>
          </div>
        </div>
      </div>
    ),
    document.body,
  );
}
