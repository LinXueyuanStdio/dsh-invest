import type { ActionCall, ExecutorSessionView } from 'dsh-invest-executor-api';
import { ensureActionUiStyles } from 'dsh-invest-executor-action-ui';
import { ensureSessionUiStyles, SessionShell, type SessionUiAction, type SessionUiState } from 'dsh-invest-executor-session-ui';
import { ensureTicketStyles } from 'dsh-invest-executor-ticket';
import type { ReactElement } from 'react';

export interface ExecutorSessionSurfaceProps {
  readonly view: ExecutorSessionView;
  readonly ui: SessionUiState;
  onUi(action: SessionUiAction): void;
  onDecideApproval?(actionId: string, outcome: 'approved' | 'rejected'): void;
  onPause?(): void;
  onStop?(): void;
  /** 页面栈里的返回键；局部视图（底页/面板）不传。 */
  onBack?(): void;
  onSubmitTicket?(call: ActionCall): void;
  readonly busy?: boolean;
  readonly now?: () => number;
  loadBook?: (venue: string, instrument: string) => Promise<readonly import('dsh-invest-executor-ticket').OrderBookLevel[]>;
  pickSymbol?(venue: string, current: string, kind: string): Promise<string | undefined>;
}

let stylesReady = false;

export function ExecutorSessionSurface(props: ExecutorSessionSurfaceProps): ReactElement {
  if (!stylesReady) {
    stylesReady = true;
    ensureSessionUiStyles();
    ensureTicketStyles();
    ensureActionUiStyles();
  }
  return <SessionShell {...props} />;
}
