/**
 * DSH 审批服务与交易动作之间的窄桥。
 *
 * 同一个动作有两种人机通道，按可用性择优：
 *  - `ctx.userQuestions`（`ask_user_question` 背后的服务）：会话里的问题卡片，
 *    agent 的回合还在等这张单时，人可以直接回答；
 *  - `ctx.approval`：宿主的权限审批面，保留给没有 userQuestions 的部署。
 *
 * 两条通道都只在上下文带 sessionId、且该会话有 live root agent 时可用；子 agent、
 * 无页面、无会话一律 `unavailable`（fail closed）。问题通道没有可用的 answerer
 * （`NO_PROVIDER`）时才回退到 approval；用户取消、超时、答非所问都不回退、不放行。
 *
 * @module dsh-invest/host/trading/approval
 */

import type { ActionRunContext } from '../../shared/actions.ts';
import type { ApprovalBroker } from './actions.ts';

/** 两个选项的标签同时给人看的中英文；解析按完整标签匹配。 */
const APPROVE_LABEL = '批准 (Approve)';
const REJECT_LABEL = '拒绝 (Reject)';

/** approval 服务的最小面。 */
interface ApprovalLike {
  request?(req: { agent: unknown; toolName: string; reason?: string }): Promise<unknown>;
}

/** agents 服务的最小面。 */
interface AgentsLike {
  get?(id: string): unknown;
}

/** 一道 user-questions 问题；只声明本桥用得到的字段。 */
interface QuestionSpec {
  readonly id: string;
  readonly header?: string;
  readonly question: string;
  readonly detail?: string;
  readonly options: ReadonlyArray<{ readonly label: string; readonly description?: string }>;
}

/** 一条回答。 */
interface QuestionAnswer {
  readonly id?: unknown;
  readonly selected?: unknown;
  readonly custom?: unknown;
}

/** `ctx.userQuestions` 的最小面。 */
interface QuestionsLike {
  ask?(req: {
    readonly agent: unknown;
    readonly signal?: AbortSignal;
    readonly questions: readonly QuestionSpec[];
  }): Promise<{ readonly answers?: unknown }>;
}

/** 问题通道的结论；`fallback` 表示“没有 answerer，试试 approval”。 */
type QuestionOutcome = 'allowed-once' | 'rejected' | 'unavailable' | 'fallback';

/** 归一化宿主结果。 */
function outcomeOf(value: unknown): 'allowed-once' | 'rejected' | 'unavailable' {
  return value === 'allowed-once' || value === 'rejected' ? value : 'unavailable';
}

/** 从错误里取稳定码。 */
function codeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/** 从一条回答里取“恰好一个选项”的结论；自由文本与多选都不批准。 */
function answerOutcome(answer: QuestionAnswer | undefined): 'allowed-once' | 'rejected' | 'unavailable' {
  if (answer === undefined) return 'unavailable';
  if (typeof answer.custom === 'string' && answer.custom.trim() !== '') return 'unavailable';
  const selected = answer.selected;
  if (!Array.isArray(selected) || selected.length !== 1) return 'unavailable';
  if (selected[0] === APPROVE_LABEL) return 'allowed-once';
  if (selected[0] === REJECT_LABEL) return 'rejected';
  return 'unavailable';
}

/**
 * 造一个宿主审批桥。
 * @param approvalService - `ctx.approval`。
 * @param agentsService - `ctx.agents`。
 * @param questionsService - `ctx.userQuestions`；也接受 getter，服务晚到时仍能接上。
 * @returns 订单动作可用的审批函数。
 */
export function createHostApproval(
  approvalService: unknown,
  agentsService: unknown,
  questionsService?: unknown,
): ApprovalBroker {
  const approval = typeof approvalService === 'object' && approvalService !== null ? approvalService as ApprovalLike : {};
  const agents = typeof agentsService === 'object' && agentsService !== null ? agentsService as AgentsLike : {};
  const questionsNow = (): QuestionsLike => {
    const value = typeof questionsService === 'function' ? (questionsService as () => unknown)() : questionsService;
    return typeof value === 'object' && value !== null ? value as QuestionsLike : {};
  };

  return async (request, context?: ActionRunContext) => {
    /*
     * 两类需要人确认的意图：一张单、或一次 live 自主运行。措辞在这里拼，
     * 是因为「人在对话框里读到的那句话」就是这个函数的输出 —— 拼在调用点会
     * 让同一个问题在两个动作里长出两种说法。
     */
    const reason = request.kind === 'run-start'
      ? `start full-access ${request.execution} run ${request.runId}`
      : (() => {
        const priceText = request.type === 'market'
          ? `market ~${request.referencePrice ?? '?'}`
          : `@ ${request.limitPrice ?? '?'}`;
        return `place ${request.side} ${request.qty} ${request.instrumentId} ${priceText} on run ${request.runId}`;
      })();
    const sessionId = context?.sessionId;
    if (sessionId === undefined || typeof agents.get !== 'function') {
      return 'unavailable';
    }
    let agent: unknown;
    try {
      agent = agents.get(sessionId);
    } catch {
      return 'unavailable';
    }
    if (agent === undefined || agent === null) return 'unavailable';

    /*
     * 问题通道优先：它就是宿主 ask_user_question 面板用的服务。没有 answerer
     * 时只回退到 approval；用户已经看到问题却取消/乱答，不能再弹第二个框。
     */
    const questions = questionsNow();
    if (typeof questions.ask === 'function') {
      let outcome: QuestionOutcome;
      try {
        const result = await questions.ask({
          agent,
          ...(context?.signal === undefined ? {} : { signal: context.signal }),
          questions: [{
            id: 'trade-approval',
            header: '交易审批 / Trade approval',
            question: request.kind === 'run-start'
              ? '要启动这条实盘 Run 吗? / Approve starting this live trading run?'
              : '要批准这笔单吗? / Approve this order?',
            detail: reason,
            options: [
              { label: APPROVE_LABEL, description: request.kind === 'run-start' ? 'Start this run once.' : 'Place this order once.' },
              { label: REJECT_LABEL, description: 'Do not place it.' },
            ],
          }],
        });
        const answers = result !== null && typeof result === 'object' && Array.isArray(result.answers) ? result.answers : [];
        const answer = answers.find((item): item is QuestionAnswer => typeof item === 'object' && item !== null && (item as QuestionAnswer).id === 'trade-approval');
        outcome = answerOutcome(answer);
      } catch (error) {
        const code = codeOf(error);
        outcome = code === 'NO_PROVIDER' ? 'fallback' : 'unavailable';
      }
      if (outcome !== 'fallback') return outcome;
    }

    if (typeof approval.request !== 'function') return 'unavailable';
    try {
      const outcome = await approval.request({ agent, toolName: 'invest_action', reason });
      return outcomeOf(outcome);
    } catch {
      return 'unavailable';
    }
  };
}
