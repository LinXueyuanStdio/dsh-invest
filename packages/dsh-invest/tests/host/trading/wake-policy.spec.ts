/**
 * agent 唤醒面：每一组事件都必须显式表态，页面投影不得投给 agent。
 *
 * 这里钉的是**策略**，不是投递细节：新增事件组/kind 时用例先红，逼着改的人
 * 决定它算不算事实。投递行为本身由 inject-delivery 的用例覆盖。
 */

import { describe, expect, it } from 'vitest';
import { EXECUTOR_EVENT_GROUPS } from 'dsh-invest-executor-session-format';
import { SESSION_EXECUTION_EVENT_TYPES } from '../../../src/shared/invest/execution-events.ts';
import { createExecutorDatasets } from '../../../src/host/trading/executor-datasets.ts';
import {
  AGENT_DATASET_DECISIONS,
  AGENT_KIND_DECISIONS,
  NON_WAKEABLE_GROUPS,
  WAKEABLE_GROUPS,
  agentDenyOf,
  injectionPayloadOf,
  isWakeableType,
} from '../../../src/host/trading/wake-policy.ts';

describe('事件组分类', () => {
  it('覆盖全部事件组，且可唤醒与不可唤醒互斥', () => {
    const covered = new Set([...WAKEABLE_GROUPS, ...NON_WAKEABLE_GROUPS]);
    expect([...covered].sort()).toEqual([...EXECUTOR_EVENT_GROUPS].sort());
    expect([...WAKEABLE_GROUPS].filter((group) => NON_WAKEABLE_GROUPS.has(group))).toEqual([]);
  });

  it('投递记账、工作痕迹、动作轨迹与遥测一律不唤醒', () => {
    for (const group of NON_WAKEABLE_GROUPS) {
      expect(isWakeableType(`${group}/x`)).toBe(false);
    }
  });

  it('事实类事件可以唤醒', () => {
    for (const group of WAKEABLE_GROUPS) {
      expect(isWakeableType(`${group}/x`)).toBe(true);
    }
  });

  it('执行事件提示只选可唤醒的事实类型', () => {
    for (const type of SESSION_EXECUTION_EVENT_TYPES) {
      expect(isWakeableType(type)).toBe(true);
    }
  });

  it('plugin 记录、畸形类型与未知组不唤醒', () => {
    expect(isWakeableType('plugin:paper-portfolio')).toBe(false);
    expect(isWakeableType('/entry')).toBe(false);
    expect(isWakeableType('')).toBe(false);
    expect(isWakeableType('future/event')).toBe(false);
  });
});

describe('订阅帧的折叠', () => {
  it('单条记账/工作痕迹帧被吞掉', () => {
    expect(injectionPayloadOf({ type: 'entry', entry: { type: 'inject/prepared' } })).toBeUndefined();
    expect(injectionPayloadOf({ type: 'entry', entry: { type: 'action/result' } })).toBeUndefined();
    expect(injectionPayloadOf({ type: 'entry', entry: { type: 'agent/turn' } })).toBeUndefined();
    expect(injectionPayloadOf({ type: 'entry', entry: { type: 'venue/call' } })).toBeUndefined();
  });

  it('事实帧原样保留', () => {
    const payload = { type: 'entry', entry: { type: 'fill/fill', data: { fillId: 'f1' } } };
    expect(injectionPayloadOf(payload)).toBe(payload);
  });

  it('opened 首帧逐条摘掉不可唤醒的条目', () => {
    const opened = injectionPayloadOf({
      type: 'opened',
      cursor: 9,
      entries: [
        { seq: 7, type: 'inject/prepared' },
        { seq: 8, type: 'action/call' },
        { seq: 9, type: 'fill/fill' },
      ],
      projections: {},
      chatBaseline: {},
    }) as { entries: Array<{ type: string }> };
    expect(opened.entries.map((entry) => entry.type)).toEqual(['fill/fill']);
  });

  it('非 journal 载荷原样放行，不误伤行情/dataset 帧', () => {
    const bars = { close: 100 };
    expect(injectionPayloadOf(bars)).toBe(bars);
    expect(injectionPayloadOf(undefined)).toBeUndefined();
  });
});

describe('kind / dataset 准入', () => {
  it('执行会话 kind 的决定是完备的', () => {
    expect(Object.keys(AGENT_KIND_DECISIONS).sort()).toEqual(['exec-equity', 'exec-journal', 'exec-view']);
    expect(AGENT_KIND_DECISIONS['exec-view']).toBe('deny');
    expect(AGENT_KIND_DECISIONS['exec-journal']).toBe('allow');
    expect(AGENT_KIND_DECISIONS['exec-equity']).toBe('allow');
  });

  it('页面投影只给页面，事实流放行', () => {
    expect(agentDenyOf('exec-view', {})).toContain('页面投影');
    expect(agentDenyOf('exec-journal', { sessionId: 'es_1' })).toBeUndefined();
    expect(agentDenyOf('dataset', { dataset: 'dsh-invest:session-view' })).toContain('页面投影');
    expect(agentDenyOf('dataset', { dataset: 'dsh-invest:session-journal' })).toBeUndefined();
    expect(agentDenyOf('dataset', { dataset: 'dsh-invest:executor-sessions' })).toBeUndefined();
    expect(agentDenyOf('bars', { symbol: 'BTC/USDT' })).toBeUndefined();
  });

  it('dataset 的决定表覆盖执行会话的四个 dataset', () => {
    expect(Object.keys(AGENT_DATASET_DECISIONS).sort()).toEqual([
      'dsh-invest:executor-sessions',
      'dsh-invest:session-execution-events',
      'dsh-invest:session-journal',
      'dsh-invest:session-view',
    ]);
  });

  it('每个执行会话 dataset 都必须有准入决定', () => {
    const providers = createExecutorDatasets({
      sessionsFor: async () => { throw new Error('unused'); },
    });
    for (const provider of providers) {
      expect(Object.keys(AGENT_DATASET_DECISIONS)).toContain(provider.id);
    }
  });
});
