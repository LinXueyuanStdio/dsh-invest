/** 在窄屏工作台里压页。没有在场的工作台时，仍由宿主承载弹窗。 */
import { useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { currentInvestService } from '../invest/current.ts';
import type { PageRenderProps } from '../invest/pages.ts';

export const SURFACE_PAGE = 'invest-surface';

interface SurfaceParams {
  attach: (element: HTMLDivElement | null) => void;
  disposed: boolean;
}

/** 让页面栈负责返回和焦点，草稿与回调仍归打开它的组件持有。 */
export function SurfacePage({ params, back }: PageRenderProps<SurfaceParams>): ReactElement {
  useLayoutEffect(() => {
    // 父组件在下一级页面打开期间被卸载，返回时跳过这张空页。
    if (params.disposed) back();
  }, [params, back]);
  return <div ref={params.attach} style={{ display: 'contents' }} />;
}

/** 每次打开只选择一次容器，调整窗口大小不会丢失正在编辑的内容。 */
export function PageOrModal(props: {
  readonly narrow: boolean;
  readonly title: string;
  readonly className: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}): ReactElement | null {
  const [initial] = useState(() => {
    const pages = props.narrow ? currentInvestService()?.pages : undefined;
    const available = pages?.hasSeat(pages.seat()) && pages.registration(SURFACE_PAGE);
    return { pages: available ? pages : undefined, title: props.title };
  });
  const [target, attach] = useState<HTMLDivElement | null>(null);
  const close = useRef(props.onClose);
  close.current = props.onClose;
  useLayoutEffect(() => {
    const { pages, title } = initial;
    if (!pages) return;
    const params: SurfaceParams = { attach, disposed: false };
    const id = pages.open({ kind: SURFACE_PAGE, params, title });
    const unsubscribe = pages.subscribe(() => {
      if (!pages.stack().some(entry => entry.id === id)) {
        unsubscribe();
        close.current();
      }
    });
    return () => {
      unsubscribe();
      params.disposed = true;
      if (pages.top()?.id === id) pages.back();
    };
  }, [initial]);

  if (initial.pages) return target && createPortal(props.children, target);
  return (
    <Modal open headless title={props.title} onClose={props.onClose} className={props.className}>
      {props.children}
    </Modal>
  );
}
