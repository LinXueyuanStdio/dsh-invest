import { useEffect, useState, type ReactElement } from 'react';
import { Search } from 'lucide-react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { SymbolSearchPanel, type SymbolSearchEntry } from '../../components/symbol-search-panel.tsx';
import type { Translate } from '../../i18n.ts';
import { quoteSparkUri } from '../../spark.ts';
import { createSymbolCatalogApi, loadSymbolQuotes } from '../../symbol-catalog.ts';
import { preferSymbolSearchPage } from '../../symbol-search/surface.tsx';
import { sameDetailTarget } from '../target.ts';
import type { DetailContext } from '../types.ts';
import { detailSelectionOf } from './symbol-selection.ts';

interface SearchProps {
  readonly ctx: DetailContext;
  readonly t: Translate;
  readonly onSearch?: () => void;
  readonly onPick: (selection: ReturnType<typeof detailSelectionOf>) => void;
}

export function DetailSearchButton({ ctx, t, onSearch, onPick }: SearchProps): ReactElement {
  const [picker, setPicker] = useState<{ api: ReturnType<typeof createSymbolCatalogApi>; narrow: boolean }>();
  useEffect(() => {
    if (!ctx.visible) setPicker(undefined);
  }, [ctx.visible]);
  const close = () => setPicker(undefined);
  const select = (row: SymbolSearchEntry) => {
    close();
    if (!sameDetailTarget(ctx.target, row)) onPick(detailSelectionOf(ctx, row));
  };
  const panel = picker && ctx.visible && (
    <SymbolSearchPanel t={t} locale={ctx.locale} api={picker.api} selection="single"
      currentInstrument={ctx.target}
      mode={picker.narrow ? 'panel' : 'dialog'} loadQuotes={loadSymbolQuotes} sparkFor={quoteSparkUri}
      onPick={select} onClose={close} />
  );
  return (
    <>
      <button type="button" className="dsh-invest-instrument-icon-button" data-testid="instrument-detail-search"
        aria-label={t('detail.search')} title={t('detail.search')} aria-haspopup={onSearch ? undefined : 'dialog'}
        onClick={onSearch ?? (() => setPicker({ api: createSymbolCatalogApi(), narrow: preferSymbolSearchPage() }))}>
        <Search size={18} strokeWidth={1.8} aria-hidden="true" />
      </button>
      {/* 页面栈只挂载栈顶。窄屏用弹窗承载整页版搜索，保留当前详情实例。 */}
      {picker?.narrow && panel
        ? <Modal open headless title={t('pick.title')} className="dsh-invest-search-modal dsh-invest-instrument-search" onClose={close}>{panel}</Modal>
        : panel}
    </>
  );
}
