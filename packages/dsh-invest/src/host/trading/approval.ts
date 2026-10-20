/**
 * DSH 审批服务与交易动作之间的窄桥。
 *
 * `approval.request()` 必须在一个打开的 agent 回合里调用（它的审批事件对必须被
 * 回合包住）；所以这里只在上下文带 sessionId、且该会话有活 agent 时才请求，
 * 其余情况一律 `unavailable`（fail closed）。
 *
 * @module dsh-invest/host/trading/approval
 */

import type { ActionRunContext } from '../../shared/actions.ts';
import type { ApprovalBroker } from './actions.ts';

/** approval 服务的最小面。 */
interface ApprovalLike {
  request?(req: { agent: unknown; toolName: string; reason?: string }): Promise<unknown>;
}

/** agents 服务的最小面。 */
interface AgentsLike {
  get?(id: string): unknown;
}

/** 归一化宿主结果。 */
function outcomeOf(value: unknown): 'allowed-once' | 'rejected' | 'unavailable' {
  return value === 'allowed-once' || value === 'rejected' ? value : 'unavailable';
}

/**
 * 造一个宿主审批桥。
 * @param approvalService - `ctx.approval`。
 * @param agentsService - `ctx.agents`。
 * @returns 订单动作可用的审批函数。
 */
export function createHostApproval(approvalService: unknown, agentsService: unknown): ApprovalBroker {
  const approval = typeof approvalService === 'object' && approvalService !== null ? approvalService as ApprovalLike : {};
  const agents = typeof agentsService === 'object' && agentsService !== null ? agentsService as AgentsLike : {};

  return async (request, context?: ActionRunContext) => {
    const priceText = request.type === 'market'
      ? `market ~${request.referencePrice ?? '?'}`
      : `@ ${request.limitPrice ?? '?'}`;
    const sessionId = context?.sessionId;
    if (sessionId === undefined || typeof approval.request !== 'function' || typeof agents.get !== 'function') {
      return 'unavailable';
    }
    let agent: unknown;
    try {
      agent = agents.get(sessionId);
    } catch {
      return 'unavailable';
    }
    if (agent === undefined || agent === null) return 'unavailable';
    try {
      const outcome = await approval.request({
        agent,
        toolName: 'invest_action',
        reason: `place ${request.side} ${request.qty} ${request.instrumentId} ${priceText} on run ${request.runId}`,
      });
      return outcomeOf(outcome);
    } catch {
      return 'unavailable';
    }
  };
}
