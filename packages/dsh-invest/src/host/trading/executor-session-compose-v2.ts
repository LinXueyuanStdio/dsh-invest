import {
  createComposeExecutorV2, createSubscriptionActionsV2,
  type ComposeExecutorV2, type ExecutorV2, type OwnActionV2, type PendingExecutorEventV2,
  type SubscriptionPortV2,
} from 'dsh-invest-executor';
import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection';

/**
 * host 侧的 v2 组合根。这一层只做三件事：把订阅动作装成 compose 自有动作、把事件写入口
 * 钉在 service 上、保持 v1 同一份 `ComposeExecutorV2` 语义。
 *
 * `append` 收的是函数而不是 `(service, handle)`：seq/at 的盖章只属于
 * `ExecutorSessionServiceV2.append`，宿主已经持有 handle，组合根不该再碰句柄与锁。
 */
export interface SessionComposeV2Options {
  readonly executors: readonly ExecutorV2[];
  /** 缺席 = 没有订阅能力（fail closed），不是「用默认端口」。 */
  readonly subscriptions?: SubscriptionPortV2;
  /** 通常写成 `(event) => service.append(handle, event)`。 */
  readonly append: (event: PendingExecutorEventV2) => Promise<void>;
  readonly restore?: readonly ProjectedInboxItem[];
}

export function createSessionComposeV2(options: SessionComposeV2Options): ComposeExecutorV2 {
  const ownActions: readonly OwnActionV2[] = options.subscriptions === undefined
    ? []
    : createSubscriptionActionsV2(options.subscriptions);
  return createComposeExecutorV2({
    ownActions,
    executors: options.executors,
    append: options.append,
    ...(options.restore === undefined ? {} : { restore: options.restore }),
  });
}
