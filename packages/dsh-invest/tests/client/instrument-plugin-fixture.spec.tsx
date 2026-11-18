/**
 * 下游插件夹具：用公开的 face 注入 5 类贡献（tab/filter/header/chart/facts/
 * actions/toolbar/overlay），证明插件面真的能替换默认布局。
 */

import { describe, expect, test, vi } from 'vitest';
import { createElement, type ReactNode } from 'react';
import type { DepthSnapshot, DetailResponse } from '../../src/shared/detail.ts';
import type { DetailApi } from '../../src/client/detail-api.ts';
import { createInstrumentDetailInstance } from '../../src/client/instrument/instance.tsx';
import { createSlotRegistry, createTemplateRegistry } from '../../src/client/instrument/registry.ts';
import { registerCoreTabs } from '../../src/client/instrument/builtin/tabs.tsx';
import { StandardLayout } from '../../src/client/instrument/builtin/layout.tsx';
import type { InstrumentDetailInstanceDeps } from '../../src/client/instrument/types.ts';
import { flush, mount } from './helpers/kit.ts';

function ok<T>(data: T): DetailResponse<T> {
  return {
    ok: true,
    section: 'depth',
    source: { id: 'test', label: { zh: '测试', en: 'Test' } },
    asOf: 1,
    fetchedAt: 2,
    data,
  };
}

function depth(): DepthSnapshot {
  return { last: 100, changePct: 1.5, prevClose: 98, open: 99, high: 101, low: 98, volume: 1, turnover: 2, bids: [], asks: [] };
}

async function settle(): Promise<void> {
  await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

describe('下游详情插件夹具', () => {
  test('tab/filter/header/chart/facts/actions/toolbar/overlay 都能注入', async () => {
    const api: DetailApi = {
      depth: vi.fn(async () => ok(depth())),
      news: vi.fn(async () => ({ ok: false as const, code: 'not-covered' as const, message: 'no', retryable: false })),
      announcements: vi.fn(async () => ({ ok: false as const, code: 'not-covered' as const, message: 'no', retryable: false })),
      profile: vi.fn(async () => ({ ok: false as const, code: 'not-covered' as const, message: 'no', retryable: false })),
    };
    const templates = createTemplateRegistry({ warn: () => { /* 静音 */ }, features: [] });
    templates.register({
      id: 'demo',
      title: 'Demo',
      defaults: { tabs: ['core:depth', 'demo:notes'] },
      render: (props) => createElement(StandardLayout, props),
    });
    const slots = createSlotRegistry({ warn: () => { /* 静音 */ }, features: [] });
    registerCoreTabs((tab) => { slots.registerTab(tab); }, (key) => key);
    slots.registerTab({
      id: 'demo:notes',
      title: '笔记',
      order: 100,
      render: (ctx) => createElement('div', { 'data-testid': 'demo-tab' }, ctx.target.instrumentId),
    });
    slots.registerTabFilter({
      id: 'demo:hide-depth',
      hide: (tab) => tab.id === 'core:depth',
    });
    slots.registerHeader({
      id: 'demo:header',
      priority: 10,
      render: (_ctx, parts) => createElement('header', { 'data-testid': 'demo-header' }, parts.actions()),
    });
    slots.registerHeaderAction({
      id: 'demo:action',
      label: '动作',
      icon: () => createElement('span', null, 'i'),
      run: () => undefined,
    });
    slots.registerFact({
      id: 'demo:fact',
      render: () => createElement('div', { 'data-testid': 'demo-fact' }, 'fact'),
    });
    slots.registerChart({
      id: 'demo:chart',
      priority: 10,
      render: () => createElement('div', { 'data-testid': 'demo-chart' }, 'chart'),
    });
    slots.registerChartOverlay({
      id: 'demo:overlay',
      render: () => createElement('div', { 'data-testid': 'demo-overlay' }, 'overlay'),
    });
    slots.registerChartToolbar({
      id: 'demo:toolbar',
      label: '工具',
      icon: () => createElement('span', null, 't'),
      run: () => undefined,
    });
    const deps: InstrumentDetailInstanceDeps = {
      api,
      locale: () => 'zh',
      templates,
      slots,
      nextId: () => 'detail:fixture',
      translate: (key: string) => key,
      warn: vi.fn(),
    };
    const instance = createInstrumentDetailInstance(deps, {
      target: { instrumentId: 'binance:BTCUSDT' },
      visible: true,
    });
    const view = mount(createElement(instance.View));
    await settle();

    expect(view.query('[data-testid="demo-header"]')).not.toBeNull();
    expect(view.query('[data-testid="detail-action-demo:action"]')).not.toBeNull();
    expect(view.query('[data-testid="demo-chart"]')).not.toBeNull();
    expect(view.query('[data-testid="demo-fact"]')).not.toBeNull();
    expect(view.query('[data-testid="detail-chart-action-demo:toolbar"]')).not.toBeNull();
    expect(view.query('[data-testid="demo-overlay"]')).not.toBeNull();
    // filter 隐藏了核心盘口；插件 tab 还在。
    expect(view.query('[data-testid="instrument-detail-tab-core:depth"]')).toBeNull();
    expect(view.query('[data-testid="instrument-detail-tab-demo:notes"]')).not.toBeNull();

    await flush(() => { (view.query('[data-testid="instrument-detail-tab-demo:notes"]') as HTMLElement).click(); });
    await settle();
    expect(view.query('[data-testid="demo-tab"]')?.textContent).toBe('binance:BTCUSDT');

    view.unmount();
    instance.dispose();
  });
});

// 让类型只在编译面出现。
const _node: ReactNode = null;
void _node;
