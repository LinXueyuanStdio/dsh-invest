import type { ExecutorEventV2 } from 'dsh-invest-executor-session-format';
import type { ActionCall, ComposeErrorCode } from '../contract.ts';

export type { ExecutorEventV2 };
export { executorActionKey } from '../contract.ts';

/**
 * v2 里所有事件无关的 contract 面（target / descriptor / receipt / 账户 / inbox item）
 * 与 v1 同构，直接复用，避免两代各自漂移。
 */
export type {
  ActionActor,
  ActionDescriptor,
  ActionListing,
  ActionOwner,
  ActionTarget,
  Admission,
  ApprovalRequest,
  ApprovalStamp,
  AuthorizeDecision,
  ClaimableAdmission,
  Executor,
  ExecutorAccount,
  ExecutorFactory,
  ExecutorMode,
  ExecutorReceipt,
  ExecutorSummary,
  InboxItem,
  PumpAuthorize,
  RiskClass,
} from '../contract.ts';

/** v2 信封的 pending 形态：`seq` 由 writer 编号，`at` 由提交方盖时间。 */
export type PendingExecutorEventV2 = Omit<ExecutorEventV2, 'seq' | 'at'>;

/**
 * v2 action 调用与 v1 同形。`agentSessionId` 在类型上仍是可选的，
 * 因为 `actor` 是运行期字段；`actor:'agent'` 时由 compose / inbox 在提交与执行处强制非空。
 */
export type ActionCallV2 = ActionCall;

export type ComposeErrorCodeV2 = ComposeErrorCode | 'missing-agent-session';

export class ComposeErrorV2 extends Error {
  readonly code: ComposeErrorCodeV2;

  constructor(code: ComposeErrorCodeV2, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'ComposeErrorV2';
    this.code = code;
  }
}
