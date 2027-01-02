/**
 * `detail.open / close / state / set_tab` 四个客户端动作。
 *
 * 它们是 agent 与外部应用进入详情的统一入口；`detail.open` 无参时恢复最后标的。
 * 失败是返回给宿主的动作错误，不是页面异常。
 *
 * @module dsh-invest/client/instrument/actions
 */

import { codedError, type InvestAction } from '../../shared/actions.ts';
import { isAssetClass } from '../../shared/market/ids.ts';
import type { ActionRegistry } from '../../shared/actions/registry.ts';
import type { InstrumentDetailFace, InstrumentDetailInstance, InstrumentDetailOpenInput } from './types.ts';

function instanceOf(face: InstrumentDetailFace): InstrumentDetailInstance | undefined {
  return face.focused() ?? face.global();
}

function requireInstance(face: InstrumentDetailFace): InstrumentDetailInstance {
  const instance = instanceOf(face);
  if (instance === undefined) {
    throw codedError('ui-not-ready', '详情还没有打开（先 detail.open 一只标的）。');
  }
  return instance;
}

function stringArg(args: unknown, key: string): string | undefined {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return undefined;
  const value = (args as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function openInput(args: unknown): InstrumentDetailOpenInput {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return {};
  const record = args as Record<string, unknown>;
  const input: InstrumentDetailOpenInput = {
    ...(stringArg(args, 'templateId') === undefined ? {} : { template: stringArg(args, 'templateId')! }),
    ...(stringArg(args, 'tabId') === undefined ? {} : { tab: stringArg(args, 'tabId')! }),
    ...(stringArg(record.instrument, 'venue') === undefined ? {} : { venue: stringArg(record.instrument, 'venue')! }),
    ...(stringArg(record.instrument, 'ticker') === undefined ? {} : { ticker: stringArg(record.instrument, 'ticker')! }),
    ...(stringArg(record.instrument, 'market') === undefined ? {} : { market: stringArg(record.instrument, 'market')! }),
    ...(stringArg(args, 'providerId') === undefined ? {} : { provider: stringArg(args, 'providerId')! }),
    ...(stringArg(args, 'name') === undefined ? {} : { name: stringArg(args, 'name')! }),
    ...(stringArg(args, 'code') === undefined ? {} : { code: stringArg(args, 'code')! }),
  };
  const assetClass = record['assetClass'];
  return isAssetClass(assetClass) ? { ...input, assetClass } : input;
}

function definitions(face: InstrumentDetailFace): InvestAction[] {
  return [
    {
      name: 'detail.open',
      side: 'client',
      class: 'render',
      title: '打开标的详情（全局浮层）；无参时恢复最后一只标的',
      args: {
        type: 'object',
        properties: {
          instrument: { type: 'object', required: ['ticker'], properties: {
            venue: { type: 'string', description: '行情 venue，已知时提供' },
            ticker: { type: 'string', description: '源侧 ticker（结构化身份，必填）' },
            market: { type: 'string', description: '规范市场键（结构化身份，可选）' },
          } },
          templateId: { type: 'string', description: '显式模板 id（可选）' },
          tabId: { type: 'string', description: '初始 tab id（可选）' },
          name: { type: 'string' }, code: { type: 'string' }, assetClass: { type: 'string' },
          providerId: { type: 'string', description: 'provider id（可选，裸 ticker 时帮助消歧）' },
        },
      },
      idempotency: 'mutable',
      timeoutMs: 20_000,
      async run(args) {
        const result = await face.open(openInput(args));
        if (!result.ok) throw codedError(result.code, result.message);
        return { ok: true, instanceId: result.instanceId, templateId: result.template };
      },
    },
    {
      name: 'detail.close',
      side: 'client',
      class: 'render',
      title: '关闭标的详情浮层（实例常驻，不销毁）',
      args: { type: 'object' },
      idempotency: 'mutable',
      timeoutMs: 10_000,
      async run() {
        face.close();
        return { open: false };
      },
    },
    {
      name: 'detail.state',
      side: 'client',
      class: 'render',
      title: '读当前/聚焦详情实例的快照与图表状态',
      args: { type: 'object' },
      idempotency: 'pure',
      timeoutMs: 10_000,
      async run() {
        const instance = requireInstance(face);
        const { id, target, symbols, template, tab, tabs, ...snapshot } = instance.controller.getSnapshot();
        const { venue, market, ticker, provider, ...metadata } = target;
        return {
          snapshot: {
            ...snapshot, ...metadata, instanceId: id, providerId: provider,
            instrument: { venue, market, ticker },
            instruments: symbols.map(item => ({ venue: item.venue, market: item.market, ticker: item.ticker })),
            templateId: template.id, resolvedBy: template.resolvedBy, templateStatus: template.status,
            tabId: tab, tabs: tabs.map(({ id: tabId, ...info }) => ({ tabId, ...info })),
          },
          chartState: instance.controller.getChartPort()?.getState() ?? null,
        };
      },
    },
    {
      name: 'detail.set_tab',
      side: 'client',
      class: 'render',
      title: '切换当前/聚焦详情实例的活动 tab',
      args: {
        type: 'object',
        required: ['tabId'],
        properties: { tabId: { type: 'string' } },
      },
      idempotency: 'mutable',
      timeoutMs: 10_000,
      async run(args) {
        const tab = stringArg(args, 'tabId');
        if (tab === undefined) throw codedError('bad-args', 'tabId 不能为空');
        const instance = requireInstance(face);
        if (!instance.controller.setTab(tab)) {
          throw codedError('bad-args', `没有 tab '${tab}'（或它已是当前 tab）。`);
        }
        return { tabId: tab };
      },
    },
  ];
}

/**
 * 注册四个动作。
 * @param actions - 页面壳的动作注册表。
 * @param face - 详情服务面。
 * @returns 幂等 disposer。
 */
export function registerInstrumentDetailActions(actions: ActionRegistry, face: InstrumentDetailFace): () => void {
  const disposers = definitions(face).map((action) => actions.register(action));
  return () => { for (const dispose of disposers) dispose(); };
}
