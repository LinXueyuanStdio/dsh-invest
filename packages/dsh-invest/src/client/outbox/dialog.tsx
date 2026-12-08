/**
 * outbox 弹窗：宿主 `Modal`（portal 到 body）+ 列表。
 *
 * 首页与图表页各挂一份，但读的是同一个单例；关闭/遮罩/Esc/焦点归还都由宿主
 * Modal 负责，所以首页根节点的 `container-type` 不会把浮层困在侧栏里。
 *
 * @module dsh-invest/client/outbox/dialog
 */

import { createElement, type ReactElement } from 'react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import type { LocaleId } from '../../shared/locale.ts';
import type { OutboxMessage } from '../../shared/invest/outbox.ts';
import { fallbackTranslate, type Translate } from '../i18n.ts';
import { currentInvestService } from '../invest/current.ts';
import { useOutbox } from './hooks.ts';
import { OutboxPanel } from './panel.tsx';
import { outboxStore } from './singleton.ts';

/** 弹窗 props。 */
export interface OutboxDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  /** 列表文案的翻译；缺省英文。首页传核心命名空间的 `symbolT`，图表页传自己的 `t`。 */
  readonly t?: Translate;
  readonly locale?: LocaleId;
}

/** 打开消息指向的标的；返回是否真的打开了。 */
function openInstrumentOf(message: OutboxMessage): boolean {
  const refs = message.refs;
  const ticker = refs?.ticker?.trim() ?? '';
  if (ticker === '') return false;
  const service = currentInvestService();
  if (service === undefined) return false;
  try {
    return service.openInstrument({
      ticker,
      ...(refs?.venue === undefined ? {} : { venue: refs.venue }),
      ...(refs?.market === undefined ? {} : { market: refs.market }),
      ...(refs?.name === undefined ? {} : { name: refs.name }),
    });
  } catch {
    return false;
  }
}

/** 文档里的第一条消息活动：标已读，再跳转。 */
function activateOf(message: OutboxMessage, close: () => void): void {
  const store = outboxStore();
  if (message.readAt === undefined) void store.markRead([message.id]);
  if (openInstrumentOf(message)) {
    close();
    return;
  }
  const url = message.refs?.url;
  if (url !== undefined && url !== '') {
    window.open(url, '_blank', 'noopener,noreferrer');
    close();
  }
}

/**
 * 消息弹窗。
 * @param props - 开关、关闭回调与语言。
 * @returns 宿主 Modal 里的列表。
 */
export function OutboxDialog(props: OutboxDialogProps): ReactElement {
  const t = props.t ?? fallbackTranslate;
  const snapshot = useOutbox();
  const store = outboxStore();
  return createElement(Modal, {
    open: props.open,
    onClose: props.onClose,
    title: t('outbox.title'),
    closeLabel: t('outbox.close'),
    className: 'dsh-invest-outbox-dialog',
  }, createElement(OutboxPanel, {
    t,
    ...(props.locale === undefined ? {} : { locale: props.locale }),
    snapshot,
    onSelect: (message) => { activateOf(message, props.onClose); },
    onMarkAllRead: () => { void store.markRead('all'); },
    onRetry: () => { void store.refresh(); },
  }));
}
