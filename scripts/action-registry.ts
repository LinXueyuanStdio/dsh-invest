/** 文档生成与契约测试共用。只注册动作，不调用行情、交易或页面服务。 */
import { apply } from '../packages/dsh-invest/src/index.ts';
import { META_ACTION_ARGS } from '../packages/dsh-invest/src/host/actions/tool.ts';
import { validateArgs } from '../packages/dsh-invest/src/host/actions/args.ts';
import type { InvestActionInfo } from '../packages/dsh-invest/src/shared/actions.ts';
import { createActionRegistry } from '../packages/dsh-invest/src/shared/actions/registry.ts';
import { registerDetailChartActions } from '../packages/dsh-invest/src/client/detail-chart-actions.ts';
import { registerInstrumentDetailActions } from '../packages/dsh-invest/src/client/instrument/actions.ts';
import { registerChartActions } from '../packages/dsh-invest/src/client/chart/actions.ts';
import { chartContributionRegistry } from '../packages/dsh-invest/src/client/chart/contributions/registry.ts';
import { createAiActions } from '../packages/dsh-invest-ai/src/host/actions.ts';
import { registerIndicatorActions } from '../packages/dsh-invest-indicator/src/host/actions.ts';
import { registerHomeCardActions } from '../packages/dsh-invest-home/src/host/actions.ts';
import { registerCanvasActions } from '../packages/dsh-invest-canvas/src/host/actions.ts';
import { registerScheduleActions } from '../packages/dsh-invest-schedule/src/host/actions.ts';
import { registerPriceAlertActions } from '../packages/dsh-invest-schedule/src/host/price-alert-actions.ts';
import { registerWatchlistActions } from '../packages/dsh-invest-watchlist/src/host/actions.ts';
import { registerDynamicActions } from '../packages/dsh-invest-watchlist/src/host/dynamic-actions.ts';
import { registerAiActions } from '../packages/dsh-invest-watchlist/src/host/ai/actions.ts';
import { registerWorldActions } from '../apps/dsh-invest-app-world/src/host/actions.ts';
import { researchPdfAction } from '../integrations/dsh-invest-provider-eastmoney/src/host/actions.ts';
import { finnhubDownloadAction } from '../integrations/dsh-invest-provider-finnhub/src/host/actions.ts';
import { indicatorChartActions } from '../packages/dsh-invest-indicator/src/client/actions.ts';
import { focusAction } from '../apps/dsh-invest-app-industry-chain/src/index.ts';

export function registeredActions(): InvestActionInfo[] {
  const noop = () => {};
  const services = new Map<string, unknown>([
    ['webServer', { register: () => noop }], ['tools', { register: () => noop }],
  ]);
  const cleanups: Array<() => void> = [];
  const ctx = {
    logger: { debug: noop, info: noop, warn: noop, error: noop },
    get: (name: string) => services.get(name),
    provide: (name: string, service: unknown) => services.set(name, service),
    on: () => noop,
    effect(fn: () => void | (() => void)) {
      const off = fn();
      if (off) cleanups.push(off);
    },
    inject(deps: string[], fn: (context: unknown) => void) {
      if (deps.every(key => services.has(key))) fn(ctx);
      return { dispose: noop };
    },
  };
  try {
    apply(ctx as never);
    const actions = createActionRegistry();
    for (const entry of indicatorChartActions()) cleanups.push(chartContributionRegistry.agentAction(entry));
    registerDetailChartActions(actions, {} as never);
    registerInstrumentDetailActions(actions, {} as never);
    registerChartActions({ actions } as never);
    for (const action of createAiActions({} as never)) actions.register(action);
    registerIndicatorActions(actions, {} as never);
    registerHomeCardActions(actions, {} as never);
    registerCanvasActions(actions, {} as never);
    registerScheduleActions(actions, {} as never);
    registerPriceAlertActions(actions, {} as never);
    registerWatchlistActions(actions, {} as never);
    registerDynamicActions(actions, {} as never);
    registerAiActions(actions, {} as never);
    registerWorldActions(actions);
    actions.register(researchPdfAction(noop as never));
    actions.register(finnhubDownloadAction(noop as never));
    actions.register(focusAction(() => undefined));
    const host = services.get('investActions') as typeof actions;
    return [...host.list(), ...actions.list()];
  } finally {
    for (const cleanup of cleanups.reverse()) cleanup();
  }
}

// 元操作由工具自身处理，不会出现在业务注册表中。
const string = { type: 'string' };
const integer = { type: 'integer' };
const object = { type: 'object' };
const rows = { type: 'array', items: object };
const strings = { type: 'array', items: string };
const definition = {
  name: string, title: string, side: string, class: string, idempotency: string, timeoutMs: integer,
  autoOpen: string, displayAt: string, args: object, returns: object, examples: rows, links: strings, errors: strings,
};
const meta = {
  list_actions: {
    title: '列出可用动作。只有显式指定 autoOpenPath 时才会尝试打开面板。',
    examples: [{}, { query: '^data[.]read_' }],
    returns: { type: 'object', required: ['client', 'scriptEngines'], properties: {
      client: object, scriptEngines: rows, actionCount: integer, hint: string, reminder: string,
      groups: { type: 'array', items: { type: 'object', properties: { prefix: string, count: integer, actions: strings } } },
      actions: { type: 'array', items: { type: 'object', properties: definition } },
    } },
  },
  view_action: {
    title: '查看一个已注册动作的定义和示例',
    examples: [{ actionName: 'data.read_quotes' }],
    returns: { type: 'object', required: ['name', 'title', 'side', 'args'], properties: {
      ...definition, example: { type: 'object', properties: { name: string, args: object } },
    } },
  },
  read_result: {
    title: '续读当前会话和工作区的结果快照。实际调用请照抄上一页的 next。',
    examples: [{ resultId: '<快照 ID>', page: 2 }],
    returns: { type: 'object', required: ['format', 'page', 'totalPages', 'parts', 'next'], properties: {
      format: { const: 'json-parts' }, page: integer, totalPages: integer,
      parts: { type: 'array', items: { type: 'object', properties: {
        path: { type: 'array', items: { type: ['string', 'integer'] } },
        offset: { type: 'integer', description: '数组元素或字符串 UTF-16 片段的起始位置' },
        value: { description: '原始 JSON 子树或当前位置的片段' },
      } } },
      next: { type: ['object', 'null'], properties: { name: { const: 'read_result' }, args: META_ACTION_ARGS.read_result } },
    } },
  },
} satisfies Record<keyof typeof META_ACTION_ARGS, Pick<InvestActionInfo, 'title' | 'examples' | 'returns'>>;

export const metaActions = Object.entries(meta).map(([name, info]) => ({
  ...info, name, args: META_ACTION_ARGS[name as keyof typeof META_ACTION_ARGS], side: 'tool',
}));

// 顶层必须说明成功结果的结构。动态数据源的子字段可用描述说明其取值依据。
function hasShape(schema: unknown, nested = false): boolean {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return false;
  const shape = schema as Record<string, unknown>;
  const { type, properties, items, description } = shape;
  const variants = shape.anyOf ?? shape.oneOf;
  if (variants !== undefined) {
    return Array.isArray(variants) && variants.length > 0 && variants.every(item => hasShape(item, nested));
  }
  if (type === undefined) {
    return Object.hasOwn(shape, 'const') || (Array.isArray(shape.enum) && shape.enum.length > 0)
      || (nested && typeof description === 'string' && description.trim() !== '');
  }
  const types = Array.isArray(type) ? type : [type];
  return types.length > 0 && types.every(kind => {
    if (kind === 'object') {
      if (properties === undefined) return nested;
      // 仅列 properties 时，删除所有字段的空对象也能通过校验。
      if (!nested && (!Array.isArray(shape.required) || !shape.required.length)) return false;
      if (shape.required !== undefined && (!Array.isArray(shape.required) || !properties
        || !shape.required.every(key => typeof key === 'string' && Object.hasOwn(properties, key)))) return false;
      return !!properties && typeof properties === 'object' && !Array.isArray(properties)
        && Object.keys(properties).length > 0 && Object.values(properties).every(field => hasShape(field, true));
    }
    if (kind === 'array') return items === undefined ? nested && !!description : hasShape(items, nested);
    return ['string', 'number', 'integer', 'boolean', 'null'].includes(kind);
  });
}

/** 缺项直接阻止生成，避免运行期过滤无效示例后留下空白参考页。 */
export function referenceErrors(actions: readonly Pick<InvestActionInfo, 'name' | 'args' | 'examples' | 'returns' | 'links'>[]) {
  const errors: string[] = [];
  const names = new Set<string>();
  for (const { name, args, examples, returns } of actions) {
    if (names.has(name)) errors.push(`${name} 重复注册`);
    names.add(name);
    if (args?.type !== 'object') errors.push(`${name} 缺少对象参数 schema`);
    if (!hasShape(returns)) errors.push(`${name} 返回 schema 无效，结果对象需声明 properties 和必填字段 required`);
    if (!Array.isArray(examples) || !examples.length) {
      errors.push(`${name} 缺少调用示例`);
      continue;
    }
    for (const [index, example] of examples.entries()) {
      const error = validateArgs(args, example, name);
      if (error) errors.push(`${name}.examples[${index}] ${error}`);
    }
  }
  for (const { name, links } of actions) {
    for (const link of links ?? []) if (!names.has(link)) errors.push(`${name} 引用了未注册动作 ${link}`);
  }
  return errors;
}
