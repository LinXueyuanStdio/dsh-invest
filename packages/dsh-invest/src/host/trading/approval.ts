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
import type { RiskApprovalRequest } from '../../shared/trading/index.ts';
import type { ApprovalBroker } from './actions.ts';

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
function answerOutcome(answer: QuestionAnswer | undefined, approve: string, reject: string): 'allowed-once' | 'rejected' | 'unavailable' {
  if (answer === undefined) return 'unavailable';
  if (typeof answer.custom === 'string' && answer.custom.trim() !== '') return 'unavailable';
  const selected = answer.selected;
  if (!Array.isArray(selected) || selected.length !== 1) return 'unavailable';
  if (selected[0] === approve) return 'allowed-once';
  if (selected[0] === reject) return 'rejected';
  return 'unavailable';
}

/** 人读金额;审批卡片不显示原始浮点。 */
const MONEY = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 人读数量;币的最小单位很小,最多保留 8 位。 */
const NUMBER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 });

/** 金额。 */
function moneyOf(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value) ? '—' : `$${MONEY.format(value)}`;
}

/** 数量。 */
function numberText(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value) ? '—' : NUMBER.format(value);
}

/** 执行模式的双语标签。 */
function modeLabel(value: string): string {
  if (value === 'paper') return '模拟盘 / Paper';
  if (value === 'testnet') return '测试网 / Testnet';
  if (value === 'live') return '实盘 / Live';
  if (value === 'backtest') return '回测 / Backtest';
  return value;
}

/** 风控规则的双语标签;未知插件 id 原样保留。 */
function riskLabel(value: string): string {
  if (value === 'human-approval') return '逐单审批 / Human approval';
  if (value === 'full-access') return '完全权限 / Full access';
  return value;
}

/** 订单方向的双语标签。 */
function sideLabel(value: string | undefined): string {
  if (value === 'buy') return '买入 / Buy';
  if (value === 'sell') return '卖出 / Sell';
  return value ?? '—';
}

/** 行内代码;id 里出现反引号极罕见,但出现时不能把 Markdown 结构打断。 */
function inlineCode(value: string): string {
  return `\`${value.replaceAll('`', '\\`')}\``;
}

/** 用户填的名字可能带 Markdown 记号;当作纯文本显示。 */
function textOf(value: string): string {
  return value.replace(/[\\`*_{}\[\]()#+.!|>]/g, '\\$&');
}

/**
 * 审批卡片的 Markdown 明细。
 *
 * 宿主的问题面板把 `detail` 当 Markdown 渲染,所以这里用**字段列表**而不是一段
 * 内部日志:`start full-access live run run_xxx` 那种句子把人读的上下文(账户、
 * 模式、风控)全藏起来了。
 * @param request - 审批意图。
 * @returns Markdown 明细。
 */
function detailOf(request: RiskApprovalRequest): string {
  const lines: string[] = [];
  if (request.kind === 'run-start') {
    if (request.runName !== undefined && request.runName !== '') lines.push(`**${textOf(request.runName)}**`, '');
    lines.push(`- Run: ${inlineCode(request.runId)}`);
    if (request.execution !== undefined) lines.push(`- 模式 / Mode: ${modeLabel(request.execution)}`);
    if (request.riskRuleId !== undefined) lines.push(`- 风控 / Risk: ${riskLabel(request.riskRuleId)}`);
    if (request.accountLabel !== undefined) lines.push(`- 账户 / Account: ${textOf(request.accountLabel)}`);
    lines.push('', '> 批准后这条 Run 会立即开始按策略执行;拒绝不会删除 Run。 / Approving starts it immediately; rejecting keeps it stopped.');
    return lines.join('\n');
  }
  const price = request.type === 'market'
    ? `市价 / Market ~ ${moneyOf(request.referencePrice)}`
    : request.limitPrice === undefined ? '—' : `限价 / Limit ${moneyOf(request.limitPrice)}`;
  const reference = request.type === 'market' ? request.referencePrice : request.limitPrice;
  const notional = request.qty === undefined || reference === undefined ? undefined : request.qty * reference;
  lines.push(`**${sideLabel(request.side)} · ${textOf(request.instrumentId ?? '—')}**`, '');
  lines.push(`- 数量 / Qty: ${numberText(request.qty)}`);
  lines.push(`- 价格 / Price: ${price}`);
  if (notional !== undefined) lines.push(`- 名义 / Notional: ${moneyOf(notional)}`);
  if (request.execution !== undefined) lines.push(`- 模式 / Mode: ${modeLabel(request.execution)}`);
  if (request.runName !== undefined && request.runName !== '') lines.push(`- Run: ${textOf(request.runName)}`);
  if (request.accountLabel !== undefined) lines.push(`- 账户 / Account: ${textOf(request.accountLabel)}`);
  if (request.riskRuleId !== undefined) lines.push(`- 风控 / Risk: ${riskLabel(request.riskRuleId)}`);
  lines.push('', '> 批准只对这一次操作生效;拒绝不会下单。 / Approves this one action only; rejecting places nothing.');
  return lines.join('\n');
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
     * 问题/选项文案由规则给，桥只负责把它送到两条人机通道并归一化结论。
     * 规则没说时用安全的中英默认值。
     */
    const approveLabel = request.approveLabel ?? '批准本次 / Approve once';
    const rejectLabel = request.rejectLabel ?? '拒绝 / Reject';
    /*
     * reason 给 `ctx.approval`(权限审批面,纯文本);detail 给问题面板(Markdown,
     * 有人读的字段列表)。两者不再共用一句内部日志。
     */
    const reason = request.detail ?? (request.kind === 'run-start'
      ? `start ${request.riskRuleId ?? 'full-access'} ${request.execution ?? 'live'} run ${request.runId}`
      : (() => {
        const priceText = request.type === 'market'
          ? `market ~${request.referencePrice ?? '?'}`
          : `@ ${request.limitPrice ?? '?'}`;
        return `place ${request.side ?? ''} ${request.qty ?? ''} ${request.instrumentId ?? ''} ${priceText} on run ${request.runId}`;
      })());
    const detail = request.detail ?? detailOf(request);
    const header = request.header ?? (request.kind === 'run-start' ? '实盘 Run 审批 / Live run approval' : '订单审批 / Order approval');
    const question = request.question ?? (request.kind === 'run-start'
      ? request.execution === 'live'
        ? '启动这条实盘 Run? / Start this live run?'
        : '启动这条 Run? / Start this run?'
      : request.kind === 'protective'
        ? '批准这笔保护单? / Approve this protective order?'
        : '批准这笔订单? / Approve this order?');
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
      let controller: AbortController | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      if (request.timeoutMs !== undefined) {
        controller = new AbortController();
        const abort = (): void => { controller?.abort(); };
        context?.signal?.addEventListener('abort', abort, { once: true });
        timer = setTimeout(abort, request.timeoutMs);
      }
      try {
        const result = await questions.ask({
          agent,
          ...(controller !== undefined ? { signal: controller.signal } : context?.signal === undefined ? {} : { signal: context.signal }),
          questions: [{
            id: 'trade-approval',
            header,
            question,
            detail,
            options: [
              { label: approveLabel, description: '仅这一次放行,不会记住这个决定。 / Once only; no standing permission.' },
              { label: rejectLabel, description: '这次操作不会执行。 / This action will not run.' },
            ],
          }],
        });
        const answers = result !== null && typeof result === 'object' && Array.isArray(result.answers) ? result.answers : [];
        const answer = answers.find((item): item is QuestionAnswer => typeof item === 'object' && item !== null && (item as QuestionAnswer).id === 'trade-approval');
        outcome = answerOutcome(answer, approveLabel, rejectLabel);
      } catch (error) {
        const code = codeOf(error);
        outcome = code === 'NO_PROVIDER' ? 'fallback' : 'unavailable';
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
      if (outcome !== 'fallback') return outcome;
    }

    if (request.fallback === 'deny') return 'unavailable';
    if (typeof approval.request !== 'function') return 'unavailable';
    try {
      const outcome = await approval.request({ agent, toolName: 'invest_action', reason });
      return outcomeOf(outcome);
    } catch {
      return 'unavailable';
    }
  };
}
