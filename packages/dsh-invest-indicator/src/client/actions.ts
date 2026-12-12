/**
 * 图表页的 Agent 动作：搜索、列图、打开、添加、移除、收藏。
 *
 * 动作由包注册成 `ChartAgentActionContribution`；核心在图表页把它们投影进
 * `investActions`，执行时把当前页的 `ChartApi` 交给这里。
 *
 * @module dsh-invest-indicator/client/actions
 */

import type { ChartAgentActionContribution, ChartApi, IndicatorHandleView } from 'dsh-invest/client/service';
import { displayTitle, filterPickerEntries, libraryEntries, nativeEntries } from './picker/catalog.ts';
import { favoriteIndicator, fetchIndicatorSource, fetchLibrary } from './picker/library.ts';
import { openIndicatorPicker } from './picker/open.ts';
import type { IndicatorFamily } from './picker/types.ts';

/** 带失败码的错误。 */
function coded(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

/** 参数对象。 */
function objectOf(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw coded('bad-args', '参数必须是对象');
  return value as Record<string, unknown>;
}

/** 字符串参数。 */
function textOf(value: unknown, key: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw coded('bad-args', `${key} 必填`);
  return value.trim();
}

/** 当前图上的 handle 视图。 */
function handleView(handle: IndicatorHandleView): Record<string, unknown> {
  return {
    handleId: handle.id,
    source: handle.nativeType === undefined ? 'script' : 'native',
    ...(handle.nativeType === undefined ? {} : { type: handle.nativeType }),
    title: handle.title,
    visible: handle.visible,
    inputs: handle.inputs,
  };
}

/** 造 6 条图表动作。 */
export function indicatorChartActions(): ChartAgentActionContribution[] {
  const search: ChartAgentActionContribution = {
    id: 'dsh-invest-indicator:agent-search',
    name: 'chart.indicator_search',
    title: '按关键词 / 分类 / 来源搜索指标，并带当前图是否已启用',
    args: {
      type: 'object',
      properties: {
        q: { type: 'string' },
        categories: { type: 'array', items: { type: 'string', enum: ['trend', 'channel', 'momentum', 'volatility', 'volume', 'statistics', 'cycle', 'other'] } },
        source: { type: 'string', enum: ['all', 'native', 'library'] },
        sort: { type: 'string', enum: ['relevance', 'title', 'updated'] },
        offset: { type: 'number' },
        limit: { type: 'number' },
        ids: { type: 'array', items: { type: 'string' } },
      },
    },
    class: 'headless',
    idempotency: 'pure',
    autoOpen: 'chart',
    returns: { type: 'object' },
    errors: ['bad-args', 'client-unavailable', 'ui-not-ready', 'data-unavailable'],
    async run(args, api) {
      const value = objectOf(args);
      const q = typeof value['q'] === 'string' ? value['q'] : '';
      const categories = Array.isArray(value['categories'])
        ? value['categories'].filter((one): one is IndicatorFamily => typeof one === 'string') : [];
      const source = value['source'] === 'native' || value['source'] === 'library' ? value['source'] : 'all';
      const sort = value['sort'] === 'title' || value['sort'] === 'updated' || value['sort'] === 'relevance'
        ? value['sort'] : 'relevance';
      const limit = typeof value['limit'] === 'number' ? value['limit'] : 50;
      const offset = typeof value['offset'] === 'number' ? value['offset'] : 0;
      const handles = api.indicators.handles();
      const native = source === 'library'
        ? []
        : nativeEntries(await api.indicators.native(), handles);
      let library: ReturnType<typeof libraryEntries> = [];
      if (source !== 'native') {
        const page = await fetchLibrary({
          ...(q.trim() === '' ? {} : { q }),
          ...(categories.length === 0 ? {} : { categories }),
          scope: 'all',
          limit: 100,
          ...(sort === 'relevance' ? {} : { sort: sort === 'title' ? 'title' : 'updated' }),
          lang: api.locale,
        });
        library = libraryEntries(page.items, handles);
      }
      const rows = filterPickerEntries([...native, ...library], {
        tab: 'all', query: q, families: new Set(categories),
        sort: sort === 'title' ? 'title' : sort === 'updated' ? 'updated' : 'default',
      });
      const page = rows.slice(offset, offset + limit);
      return {
        items: page.map((entry) => ({
          id: entry.id,
          source: entry.source,
          title: displayTitle(entry, api.locale),
          family: entry.family,
          overlay: entry.overlay,
          present: entry.presentCount > 0,
          ...(entry.kind === 'native' ? { type: entry.type } : { key: entry.externalKey, version: entry.version }),
        })),
        total: rows.length,
        totalNative: native.length,
        totalLibrary: library.length,
        hasMore: offset + page.length < rows.length,
        ...(offset + page.length < rows.length ? { nextOffset: offset + page.length } : {}),
      };
    },
  };

  const list: ChartAgentActionContribution = {
    id: 'dsh-invest-indicator:agent-list',
    name: 'chart.indicator_list',
    title: '列出当前图表上的原生与脚本指标实例',
    args: { type: 'object' },
    class: 'headless',
    idempotency: 'pure',
    autoOpen: 'chart',
    returns: { type: 'object' },
    errors: ['client-unavailable', 'ui-not-ready'],
    async run(_args, api) {
      const handles = api.indicators.handles();
      return { chart: api.symbol, count: handles.length, items: handles.map(handleView) };
    },
  };

  const open: ChartAgentActionContribution = {
    id: 'dsh-invest-indicator:agent-open',
    name: 'chart.indicator_open',
    title: '打开指标选择器（默认热门）',
    args: { type: 'object', properties: { tab: { type: 'string', enum: ['onChart', 'popular', 'mine', 'favorites', 'all'] }, q: { type: 'string' } } },
    class: 'display',
    idempotency: 'pure',
    autoOpen: 'chart',
    returns: { type: 'object' },
    errors: ['bad-args', 'client-unavailable', 'ui-not-ready'],
    async run(args, api) {
      const value = objectOf(args);
      const tab = value['tab'] === 'onChart' || value['tab'] === 'all' || value['tab'] === 'mine'
        || value['tab'] === 'favorites' ? value['tab'] : 'popular';
      const query = typeof value['q'] === 'string' ? value['q'] : undefined;
      openIndicatorPicker(api, { tab, ...(query === undefined ? {} : { query }) });
      return { opened: true, tab };
    },
  };

  const add: ChartAgentActionContribution = {
    id: 'dsh-invest-indicator:agent-add',
    name: 'chart.indicator_add',
    title: '把一条指标加到当前图表（原生 type 或指标库 UUID）',
    args: {
      type: 'object', required: ['id'],
      properties: { id: { type: 'string' }, inputs: { type: 'object' } },
    },
    class: 'display',
    idempotency: 'mutable',
    autoOpen: 'chart',
    returns: { type: 'object' },
    errors: ['bad-args', 'client-unavailable', 'already-present', 'data-unavailable', 'ui-not-ready'],
    async run(args, api) {
      const value = objectOf(args);
      const id = textOf(value['id'], 'id');
      const inputs = typeof value['inputs'] === 'object' && value['inputs'] !== null && !Array.isArray(value['inputs'])
        ? value['inputs'] as Record<string, unknown> : undefined;
      let handleId: string;
      if (id.startsWith('native:')) {
        const type = id.slice('native:'.length);
        const meta = (await api.indicators.native()).find((entry) => entry.type === type);
        if (meta === undefined) throw coded('bad-args', `未知原生指标 ${type}`);
        if (meta.present && meta.multiInstance !== true) throw coded('already-present', '这个指标只允许一个实例');
        handleId = await api.indicators.add({ kind: 'native', type, ...(inputs === undefined ? {} : { inputs }) });
      } else {
        const source = await fetchIndicatorSource(id);
        handleId = await api.indicators.add({
          kind: 'script', id, title: source.nameZh, script: source.source,
          source: { sourceId: source.sourceId, sourceSlug: source.sourceSlug, sourceHash: source.sourceHash },
        });
      }
      return { added: true, handleId, title: id, count: api.indicators.handles().length };
    },
  };

  const remove: ChartAgentActionContribution = {
    id: 'dsh-invest-indicator:agent-remove',
    name: 'chart.indicator_remove',
    title: '按 handle id 移除当前图表上的一个指标实例',
    args: { type: 'object', required: ['handleId'], properties: { handleId: { type: 'string' } } },
    class: 'display',
    idempotency: 'mutable',
    autoOpen: 'chart',
    returns: { type: 'object' },
    errors: ['bad-args', 'client-unavailable', 'not-found', 'ui-not-ready'],
    async run(args, api) {
      const value = objectOf(args);
      const handleId = textOf(value['handleId'], 'handleId');
      if (!api.indicators.handles().some((handle) => handle.id === handleId)) throw coded('not-found', '这个 handle 不在图上');
      api.indicators.remove(handleId);
      return { removed: true, handleId, count: api.indicators.handles().length };
    },
  };

  const favorite: ChartAgentActionContribution = {
    id: 'dsh-invest-indicator:agent-favorite',
    name: 'chart.indicator_favorite',
    title: '收藏 / 取消收藏一条指标（不改图表）',
    args: {
      type: 'object', required: ['id', 'favorite'],
      properties: { id: { type: 'string' }, favorite: { type: 'boolean' } },
    },
    class: 'headless',
    idempotency: 'pure',
    autoOpen: 'chart',
    returns: { type: 'object' },
    errors: ['bad-args', 'not-found', 'client-unavailable'],
    async run(args, api) {
      const value = objectOf(args);
      const id = textOf(value['id'], 'id');
      if (typeof value['favorite'] !== 'boolean') throw coded('bad-args', 'favorite 必须是布尔值');
      await favoriteIndicator(id, value['favorite']);
      return { id, favorite: value['favorite'] };
    },
  };

  return [search, list, open, add, remove, favorite];
}
