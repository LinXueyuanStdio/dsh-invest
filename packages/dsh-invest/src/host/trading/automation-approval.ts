import type { ActionRunContext } from '../../shared/actions.ts';
import type { AutomationPreview } from '../../shared/trading/automation-preview.ts';
import { approvalLocale } from './approval-locale.ts';
import { createHostApproval } from './approval.ts';

/** 只接受宿主问题卡片上的一次人工同意，不能让工具参数或长期权限充当实盘确认。 */
export async function confirmLiveAutomation(agents: unknown, questions: unknown, context: ActionRunContext | undefined,
  input: { executorSessionId: string; preview: AutomationPreview }): Promise<boolean> {
  if (!context?.sessionId || context.signal?.aborted) return false;
  const { accountId, instrument, plan, contract, notional, currency, budget, reserved, reserveCurrency, unit } = input.preview;
  const zh = approvalLocale() === 'zh';
  const t = (cn: string, en: string) => zh ? cn : en;
  const name = {
    grid: t('网格', 'Grid'), condition: t('价格条件单', 'Price crossing'), dca: t('定期定量', 'Recurring order'),
    twap: 'TWAP', vwap: 'VWAP',
  }[plan.kind];
  const side = 'side' in plan && plan.side === 'sell' ? t('卖出', 'Sell') : t('买入', 'Buy');
  const direction = contract
    ? [contract.direction === 'long' ? t('多头', 'Long') : t('空头', 'Short'),
      contract.reduceOnly ? t('只减仓', 'Reduce only') : t('开仓', 'Open'), contract.leverage + '×'].join(' · ')
    : plan.kind === 'grid' ? t('先买后卖', 'Buy then sell') : side;
  const details = plan.kind === 'grid'
    ? t(`价格 ${plan.lower}–${plan.upper}，${plan.levels} 格，每格 ${plan.cycles} 轮，平仓后才补单`,
      `Range ${plan.lower}–${plan.upper}, ${plan.levels} levels, ${plan.cycles} cycles per level`)
    : plan.kind === 'condition'
      ? t(`1 分钟收盘价${plan.direction === 'above' ? '上穿' : '下穿'} ${plan.threshold}，限价 ${plan.price}`,
        `1-minute close crosses ${plan.direction} ${plan.threshold}, limit ${plan.price}`)
      : t(`${plan.count} 笔，至少间隔 ${plan.intervalMs / 1000} 秒，限价 ${plan.price}`,
        `${plan.count} orders, at least ${plan.intervalMs / 1000}s apart, limit ${plan.price}`);
  const detail = [
    [accountId, instrument.venue, instrument.market, instrument.ticker].join(' · '),
    [name, direction, details].join(' · '),
    [plan.kind === 'vwap' ? t('总量', 'Total quantity') : t('每单数量', 'Quantity per order'), plan.qty, unit].join(' '),
    ...(plan.kind === 'vwap' && plan.slices?.length ? [
      t('按历史成交量分配，每笔数量范围', 'Historical volume weighting, quantity per order')
        + ' ' + Math.min(...plan.slices) + '–' + Math.max(...plan.slices) + ' ' + unit,
    ] : []),
    t(`名义金额 ${notional} ${currency}，预算 ${budget} ${currency}，预计占用 ${reserved} ${reserveCurrency}`,
      `Notional ${notional} ${currency}, budget ${budget} ${currency}, estimated reserve ${reserved} ${reserveCurrency}`),
    t('使用真实资金，每笔仍需审批。停用后需单独撤销已有挂单。',
      'Uses real funds. Each order requires approval. Cancel resting orders separately after stopping.'),
  ].join('\n\n');
  const outcome = await createHostApproval(undefined, agents, questions)({
    kind: 'session-start', executorSessionId: input.executorSessionId, execution: 'live',
    header: t('实盘自动交易', 'Live automated trading'),
    question: t('确认启动这项实盘策略？', 'Start this live strategy?'),
    approveLabel: t('确认启动实盘策略', 'Start live strategy'),
    detail, fallback: 'deny', timeoutMs: 120_000,
  }, context);
  return outcome === 'allowed-once' && !context.signal?.aborted;
}
