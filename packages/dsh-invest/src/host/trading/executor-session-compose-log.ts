import {
  createComposeExecutorLog, createSubscriptionActionsLog,
  type ComposeExecutorLog, type ExecutorLog, type OwnActionLog, type PendingExecutorEventLog,
  type SubscriptionPortLog,
} from 'dsh-invest-executor';
import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection';

/**
 * host 侧的 v2 组合根。这一层只做三件事：把订阅动作装成 compose 自有动作、把事件写入口
 * 钉在 service 上、保持 v1 同一份 `ComposeExecutorLog` 语义。
 *
 * `append` 收的是函数而不是 `(service, handle)`：seq/at 的盖章只属于
 * `ExecutorSessionServiceLog.append`，宿主已经持有 handle，组合根不该再碰句柄与锁。
 */
export interface SessionComposeLogOptions {
  readonly executors: readonly ExecutorLog[];
  /** 缺席 = 没有订阅能力（fail closed），不是「用默认端口」。 */
  readonly subscriptions?: SubscriptionPortLog;
  /** 通常写成 `(event) => service.append(handle, event)`。 */
  readonly append: (event: PendingExecutorEventLog) => Promise<void>;
  readonly restore?: readonly ProjectedInboxItem[];
}

export function createSessionComposeLog(options: SessionComposeLogOptions): ComposeExecutorLog {
  const ownActions: readonly OwnActionLog[] = options.subscriptions === undefined
    ? []
    : createSubscriptionActionsLog(options.subscriptions);
  return createComposeExecutorLog({
    ownActions,
    executors: options.executors,
    append: options.append,
    ...(options.restore === undefined ? {} : { restore: options.restore }),
  });
}
