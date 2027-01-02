/**
 * 窄屏的卡片全屏只读层。
 *
 * 编辑留桌面:手机上点开一张卡只是把它放大看,不出现输入框/连线端口。有工作台时压入页面栈。
 *
 * @module dsh-invest-canvas/client/components/readonly-card
 */

import type { ReactElement, ReactNode } from 'react';
import { PageOrModal } from 'dsh-invest/client';
import { X } from 'lucide-react';
import type { CanvasCard } from '../../shared/canvas.ts';
import type { Translate } from '../card-contract.ts';

/** 只读全屏卡。 */
export function ReadonlyCardOverlay(props: {
  readonly card: CanvasCard;
  readonly title: string;
  readonly typeLabel: string;
  readonly t: Translate;
  readonly children: ReactNode;
  readonly onClose: () => void;
}): ReactElement {
  return (
    <PageOrModal narrow title={props.title} className="dsh-invest-canvas-readonly-modal" onClose={props.onClose}>
      <div className="dsh-invest-canvas-readonly">
        <header className="dsh-invest-canvas-readonly-head">
          <div className="dsh-invest-canvas-readonly-headtext">
            <span className="dsh-invest-canvas-readonly-kicker">{props.typeLabel}</span>
            <h2 className="dsh-invest-canvas-readonly-title">{props.title}</h2>
          </div>
          <button type="button" className="dsh-invest-canvas-icon" aria-label={props.t('readonly.close')} onClick={props.onClose}>
            <X size={16} />
          </button>
        </header>
        <div className="dsh-invest-canvas-readonly-body">{props.children}</div>
        <footer className="dsh-invest-canvas-readonly-foot">{props.t('readonly.hint')}</footer>
      </div>
    </PageOrModal>
  );
}
