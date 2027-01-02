/** 全局详情关闭时保留 View 与图表实例，仅将它们的容器从文档移出。 */
import { useCallback, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { PageOrModal } from '../pages/page-or-modal.tsx';
import { preferSymbolSearchPage } from '../symbol-search/surface.tsx';
import type { InstrumentDetailFace } from './types.ts';

/** shell.overlay 中的全局标的详情。 */
export function InstrumentDetailOverlay({ face }: { readonly face: InstrumentDetailFace }): ReactNode {
  const snapshot = useSyncExternalStore(face.subscribe, face.getSnapshot);
  const instance = face.global();
  const [host] = useState(() => {
    const node = document.createElement('div');
    node.className = 'dsh-invest-instrument-overlay';
    node.dataset['testid'] = 'instrument-detail-overlay';
    return node;
  });
  const attach = useCallback((element: HTMLDivElement | null) => {
    if (element) element.append(host);
    else host.remove();
  }, [host]);
  if (!instance) return null;
  return (
    <>
      {createPortal(<instance.View />, host)}
      {snapshot?.visible && (
        <PageOrModal narrow={preferSymbolSearchPage()} title={snapshot.target.ticker}
          className="dsh-invest-detail-modal" onClose={() => instance.controller.back()}>
          <div ref={attach} style={{ display: 'contents' }} />
        </PageOrModal>
      )}
    </>
  );
}
