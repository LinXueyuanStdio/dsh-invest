/**
 * 手动下单的**首次**风险提示模态。
 *
 * 它是抽屉之前的一道独立确认(输入 38):风险清单属于「第一次做这件事」,不属于
 * 每一次下单的表单。确认之后同一个 Executor Session 不再弹;取消则整个动作结束,不打开抽屉。
 *
 * 确认状态刻意只活在内存里:host 没有这个字段,写进 localStorage 会把一次性的
 * 知情确认变成永久静音。
 *
 * @module dsh-invest/client/components/manual-order-risk
 */

import { useEffect, useState, type ReactElement } from 'react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import type { Translate } from '../i18n.ts';

/** 风险清单:顺序即阅读顺序。 */
export const MANUAL_ORDER_RISK_KEYS = [
  'trading.order.risk.agent',
  'trading.order.risk.account',
  'trading.order.risk.record',
  'trading.order.risk.paused',
  'trading.order.risk.liability',
] as const;

/** 入参。 */
export interface ManualOrderRiskDialogProps {
  readonly t: Translate;
  readonly open: boolean;
  /** 取消:关闭并结束这次手动下单。 */
  readonly onCancel: () => void;
  /** 已勾选确认:关闭风险模态、打开抽屉。 */
  readonly onContinue: () => void;
}

/**
 * 首次手动下单风险提示。
 * @param props - 见 {@link ManualOrderRiskDialogProps}。
 * @returns 由宿主 `Modal` 承载的对话框;关闭时渲染空。
 */
export function ManualOrderRiskDialog({ t, open, onCancel, onContinue }: ManualOrderRiskDialogProps): ReactElement | null {
  const [agreed, setAgreed] = useState(false);
  // 每次打开都要求重新勾选:上次的勾不是这次的确认。
  useEffect(() => { if (open) setAgreed(false); }, [open]);

  return (
    <Modal
      open={open}
      headless
      title={t('trading.order.risk.title')}
      onClose={onCancel}
      className="dsh-invest-manual-risk"
    >
        <header>
          <h2>{t('trading.order.risk.title')}</h2>
        </header>
        <p className="dsh-invest-manual-risk-lead">{t('trading.order.riskFirst.lead')}</p>
        <ol className="dsh-invest-manual-risk-list">
          {MANUAL_ORDER_RISK_KEYS.map((key) => <li key={key}>{t(key)}</li>)}
        </ol>
        <label className="dsh-invest-manual-risk-check">
          <input type="checkbox" data-testid="manual-risk-ack" checked={agreed} onChange={(event) => { setAgreed(event.target.checked); }} />
          {t('trading.order.risk.ack')}
        </label>
        <footer className="dsh-invest-manual-risk-actions">
          <button type="button" onClick={onCancel}>{t('trading.order.drawerCancel')}</button>
          <button type="button" data-testid="manual-risk-continue" disabled={!agreed} onClick={onContinue}>{t('trading.order.risk.continue')}</button>
        </footer>
    </Modal>
  );
}
