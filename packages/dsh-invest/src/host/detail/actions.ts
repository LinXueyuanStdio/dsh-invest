/** 标的档案的详情、场景与合约分区。 */
import { codedError, type ActionRunContext } from '../../shared/actions.ts';
import { datasetTopicKey } from '../../shared/invest/dataset.ts';
import { thrownCode } from '../actions/broker.ts';
import { INSTRUMENT_SCHEMA, instrumentOf, type ActionInstrument } from '../data/instrument-ref.ts';
import { restrictedDataset, type ResourceDeps } from '../data/resources.ts';
import {
  type DetailProviderInfo,
  type DetailSection,
  type InvestDetailsCatalog,
  type NewsFeed,
  type NewsItem,
  type ProfileDocument,
} from '../../shared/detail.ts';
import { readCatalogSection, type CatalogDepsFor } from '../catalog/actions.ts';
import { optionalText, recordOf, stringsOf } from '../actions/inputs.ts';
import type { ActionRegistry } from '../actions/registry.ts';
import type { DetailService } from './service.ts';

/** 界面语言;缺省中文(与面板一致)。 */
function localeOf(args: unknown): 'zh' | 'en' {
  const value = recordOf(args)?.['locale'];
  if (value === undefined) return 'zh';
  if (value === 'zh' || value === 'en') return value;
  throw codedError('bad-args', 'locale 只支持 zh / en');
}

/** news / announcements 的每页条数(1–50);缺省 10。 */
function limitOf(args: unknown): number {
  const value = recordOf(args)?.['limit'];
  if (value === undefined) return 10;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 50) {
    throw codedError('bad-args', 'limit 必须是 1–50 的整数');
  }
  return value;
}

/** profile 要读正文的段落 id;缺省 = 只读目录。 */
function profileSectionIdsOf(args: unknown): string[] | undefined {
  const value = recordOf(args)?.['profileSectionIds'];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0) {
    throw codedError('bad-args', 'profileSectionIds 必须是非空字符串数组');
  }
  const ids: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || entry.trim() === '') {
      throw codedError('bad-args', 'profileSectionIds 的每一项都必须是非空字符串');
    }
    const id = entry.trim();
    if (id.length > 64) throw codedError('bad-args', 'profileSectionIds 的单项不能超过 64 个字符');
    if (!ids.includes(id)) ids.push(id);
  }
  if (ids.length > 32) throw codedError('bad-args', 'profileSectionIds 一次最多 32 项');
  return ids;
}

/**
 * 把 ProfileDocument 折成 agent 侧的两段式视图。
 *
 * 目录永远给(便宜、能回答「有哪些段」);正文只在被点名时给,避免一次把整份
 * F10 塞进上下文后被工具层截断成半段 JSON。
 * @param document - provider 返回的简况。
 * @param profileSectionIds - 要读正文的段落;undefined = 只要目录。
 * @returns 动作结果里的 `data`。
 */
function profileView(document: ProfileDocument, profileSectionIds: string[] | undefined): Record<string, unknown> {
  const outline = document.sections.map((section) => ({
    profileSectionId: section.id,
    title: section.title,
    kind: section.kind,
  }));
  const base = {
    title: document.title,
    ...(document.subtitle === undefined ? {} : { subtitle: document.subtitle }),
    ...(document.updatedAt === undefined ? {} : { updatedAt: document.updatedAt }),
    ...(document.warnings === undefined ? {} : { warnings: document.warnings }),
    outline,
  };
  if (profileSectionIds === undefined) {
    return {
      ...base,
      hint: '这是段落目录;传 profileSectionIds(可多选)读正文。',
    };
  }
  const wanted = new Set(profileSectionIds);
  const sections = document.sections.filter((section) => wanted.has(section.id));
  const missing = profileSectionIds.filter((id) => !document.sections.some((section) => section.id === id));
  return {
    ...base,
    sections: sections.map(({ id, ...section }) => ({ profileSectionId: id, ...section })),
    ...(missing.length === 0 ? {} : { missing }),
  };
}

/**
 * 资讯/公告的默认视图:标题与来源是辨识信息,摘要是正文——按需 fields。
 *
 * 服务返回的条数可能大于 `limit`(不是每个 provider 都支持 limit);这时只切到
 * `limit` 条并**丢掉 nextCursor** —— 拿原来那页的游标去翻会跳过被切掉的条目。
 * @param feed - provider 返回的一页。
 * @param fields - 放大开关(目前只有 summary)。
 * @param limit - 本页最多几条。
 * @returns 可序列化的 data。
 */
function feedView(feed: NewsFeed, fields: ReadonlySet<string>, limit: number): Record<string, unknown> {
  const items: Array<Record<string, unknown>> = feed.items.slice(0, limit).map((item: NewsItem) => ({
    itemId: item.id,
    title: item.title,
    source: item.source,
    publishedAt: item.publishedAt,
    ...(item.url === undefined ? {} : { url: item.url }),
    ...(item.kind === undefined ? {} : { kind: item.kind }),
    ...(fields.has('summary') && item.summary !== undefined ? { summary: item.summary } : {}),
  }));
  const truncated = feed.items.length > items.length;
  return {
    items,
    returned: items.length,
    ...(truncated
      ? { truncated: true, moreInPage: feed.items.length - items.length }
      : feed.nextCursor === undefined
        ? {}
        : { nextCursor: feed.nextCursor }),
    ...(fields.has('summary') ? {} : { hint: '摘要默认不带;要摘要加 fields:["summary"]。' }),
  };
}

type Row = Record<string, unknown>;
interface InstrumentDeps {
  catalog?: CatalogDepsFor;
  resources?: ResourceDeps;
}

const SECTION_TERMS: Record<string, string> = {
  themes: '主题 板块 theme',
  industry: '行业 industry',
  reports: '研报 research',
  valuation: '估值 valuation',
  financials: '财务 financial',
  funding: '资金费率 funding',
};
const CONTRACT = ['underlying', 'specification', 'leverage', 'funding', 'margin'];
const SECTIONS = [
  'identity',
  'alternatives',
  'outcomes',
  'news',
  'profile',
  'announcements',
  'quote',
  ...CONTRACT,
  'industry',
  'themes',
  'reports',
  'financials',
  'valuation',
  'events',
  'related',
  'datasets',
  'scenes',
];

function readOptions(args: unknown) {
  const input = recordOf(args) ?? {};
  const one = input.instrument !== undefined;
  if (one === (input.instruments !== undefined)) throw codedError('bad-args', 'instrument 和 instruments 必须二选一');
  const targets = one ? [input.instrument] : input.instruments;
  if (!Array.isArray(targets) || targets.length === 0 || targets.length > 20) {
    throw codedError('bad-args', 'instruments 一次 1–20 个标的');
  }
  const sections = stringsOf(args, 'sections', SECTIONS.length) ?? ['identity'];
  const cursor = optionalText(args, 'cursor');
  if (
    cursor &&
    (targets.length > 1 || sections.length > 1 || !['news', 'announcements'].includes(sections[0]!))
  ) {
    throw codedError('bad-args', 'cursor 仅适用于单标的的一项资讯或公告');
  }
  const risk: Row = {};
  for (const key of ['leverage', 'notional', 'side']) {
    if (input[key] !== undefined) risk[key] = input[key];
  }
  if (risk.notional !== undefined && !(Number(risk.notional) > 0))
    throw codedError('bad-args', 'notional 必须大于 0');
  return {
    one,
    instruments: targets.map(instrumentOf),
    sections,
    risk,
    cursor,
    locale: localeOf(args),
    limit: limitOf(args),
    profileSectionIds: profileSectionIdsOf(args),
    fields: new Set(stringsOf(args, 'fields', 1)),
  };
}

type Options = ReturnType<typeof readOptions>;

async function detailSection(
  service: DetailService,
  section: DetailSection,
  instrument: ActionInstrument,
  opts: Options,
  context?: ActionRunContext,
) {
  const { locale, limit, cursor } = opts;
  const result = await service.read(
    section,
    { ...instrument, locale, limit, cursor },
    { workspace: context?.cwd, sessionId: context?.sessionId },
  );
  if (!result.ok) return result;
  const data =
    section === 'profile'
      ? profileView(result.data as ProfileDocument, opts.profileSectionIds)
      : feedView(result.data as NewsFeed, opts.fields, limit);
  const { id: providerId, ...source } = result.source;
  return { ...result, source: { providerId, ...source }, data };
}

function sceneSections(deps: ResourceDeps | undefined, instrument: ActionInstrument, limit: number) {
  const found = new Map<string, { sceneId: string; params: Row }>();
  if (deps) {
    const registry = deps.runtime.sceneRegistry();
    for (const { id, candidates } of deps.runtime.scenes()) {
      if (!candidates.length) continue;
      const mappings = registry.scene(id)?.instrumentSections;
      if (!mappings || candidates.some(id => restrictedDataset(deps.runtime, id))) continue;
      for (const [key, map] of Object.entries(mappings)) {
        const params = map(instrument, limit);
        if (params && !found.has(key)) found.set(key, { sceneId: id, params });
      }
    }
  }
  return found;
}

async function instrumentView(
  registry: ActionRegistry,
  service: DetailService,
  details: InvestDetailsCatalog,
  sources: InstrumentDeps | undefined,
  instrument: ActionInstrument,
  opts: Options,
  context?: ActionRunContext,
) {
  const all = new Map(details.list().map((info) => [info.id, info]));
  const providers = details
    .providers(instrument)
    .map((provider) => all.get(provider.id))
    .filter((info): info is DetailProviderInfo => info !== undefined);
  const deps = sources?.resources;
  const scenes = sceneSections(deps, instrument, opts.limit);
  const provider = deps?.runtime.datasetOf(instrument.venue + ':instrument-context');
  const contractSections = provider && deps && !restrictedDataset(deps.runtime, provider.id)
    ? provider.instrumentSections?.[instrument.market] ?? []
    : [];
  const dataset = contractSections.length ? provider : undefined;
  const supported = new Set([
    ...(sources?.catalog ? ['identity', 'alternatives', 'outcomes'] : []),
    ...providers.flatMap((info) => info.sections),
    ...scenes.keys(),
    ...contractSections,
    ...(registry.get('data.read_quotes') ? ['quote'] : []),
  ]);
  const sections: Row = {};
  const options = { signal: context?.signal, workspace: context?.cwd };
  const contract = opts.sections.filter((key) => contractSections.includes(key));
  if (contract.length && dataset && deps) {
    const page = await deps.reader.read(
      dataset,
      { instrument, sections: contract, limit: opts.limit, ...opts.risk },
      options,
    );
    const values = page.ok ? recordOf(page.data) : undefined;
    for (const key of contract) {
      const data = recordOf(values?.[key]);
      sections[key] =
        page.ok && data
          ? {
              ok: data.available !== false,
              data,
              datasetId: dataset.id,
              asOf: page.asOf,
              stale: !!page.stale,
              ...(page.error && { code: page.error.code }),
            }
          : { ok: false, code: page.error?.code ?? 'not-covered', datasetId: dataset.id };
    }
  }
  for (const key of opts.sections) {
    if (Object.hasOwn(sections, key)) continue;
    if (context?.signal?.aborted) throw codedError('superseded', '标的查询已取消');
    const scene = scenes.get(key);
    try {
      if (sources?.catalog && (key === 'identity' || key === 'alternatives' || key === 'outcomes')) {
        sections[key] = await readCatalogSection(sources.catalog(context), instrument, key);
      } else if (key === 'profile' || key === 'news' || key === 'announcements') {
        sections[key] = await detailSection(service, key, instrument, opts, context);
      } else if (key === 'quote' && registry.get('data.read_quotes')) {
        sections[key] = await registry.get('data.read_quotes')!.run({ instruments: [instrument] }, context);
      } else if (scene && deps) {
        const { sceneId, params } = scene;
        const page = await deps.scenes.read(sceneId, params, {
          ...options,
          topic: datasetTopicKey(context?.cwd, sceneId, params, 'scene'),
        });
        if (page.ok) {
          const { source: datasetId, ...result } = page;
          sections[key] = { sceneId, datasetId, ...result };
        } else sections[key] = { sceneId, ...page };
      } else if (key === 'scenes') {
        sections[key] = Array.from(scenes, ([section, value]) => ({ section, ...value }));
      } else if (key === 'datasets') {
        const sources = new Set(dataset ? [dataset.id] : []);
        for (const { sceneId } of scenes.values()) {
          for (const entry of deps?.runtime.sceneRegistry().candidatesOf(sceneId) ?? [])
            sources.add(entry.source);
        }
        sections[key] = [...sources].map((datasetId) => ({ datasetId }));
      } else {
        sections[key] = {
          ok: false,
          code: 'not-covered',
          next: {
            name: 'data.search',
            args: { types: ['dataset', 'scene'], query: SECTION_TERMS[key] ?? key },
          },
        };
      }
    } catch (error) {
      if (context?.signal?.aborted) throw codedError('superseded', '标的查询已取消');
      sections[key] = { ok: false, code: thrownCode(error) ?? 'data-unavailable' };
    }
  }
  return { instrument, sections, availableSections: [...supported, 'datasets', 'scenes'],
    providers: providers.map(({ id, ...info }) => ({ providerId: id, ...info })) };
}

const INSTRUMENT_RESULT = {
  type: 'object', required: ['instrument', 'sections', 'availableSections', 'providers'],
  properties: {
    instrument: INSTRUMENT_SCHEMA, sections: { type: 'object' },
    availableSections: { type: 'array', items: { type: 'string' } },
    providers: { type: 'array', items: { type: 'object' } },
  },
};

/** 详情、目录和行情使用同一标的身份。各分区保留自己的来源和失败状态。 */
export function registerDetailActions(
  registry: ActionRegistry,
  service: DetailService,
  details: InvestDetailsCatalog,
  deps?: InstrumentDeps,
): () => void {
  return registry.register({
    name: 'data.view_instrument',
    side: 'host',
    idempotency: 'pure',
    timeoutMs: 60_000,
    title:
      '标的档案与可用分区。按需查跨市场候选、同事件选项、公司、新闻、公告、研报、主题、财务、合约规格、杠杆档位、保证金和资金费率',
    args: {
      type: 'object',
      additionalProperties: false,
      oneOf: [{ required: ['instrument'] }, { required: ['instruments'] }],
      properties: {
        instrument: INSTRUMENT_SCHEMA,
        instruments: { type: 'array', items: INSTRUMENT_SCHEMA, minItems: 1, maxItems: 20 },
        sections: {
          type: 'array',
          items: { type: 'string', enum: SECTIONS },
          minItems: 1,
          maxItems: SECTIONS.length,
          description:
            '缺省仅查 identity 和可用能力。alternatives 按名称与类型匹配其他场所的候选，outcomes 列出预测市场同一事件的选项。合约按需读取 underlying/specification/leverage/funding/margin；参考费率与已结算费率分开。',
        },
        notional: { type: 'number', minimum: 0, description: '标的计价币名义金额，选择适用杠杆档位和保证金' },
        leverage: { type: 'integer', minimum: 1, description: '测算保证金时指定杠杆倍数' },
        side: { type: 'string', enum: ['buy', 'sell'] },
        locale: { type: 'string', enum: ['zh', 'en'] },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
        cursor: { type: 'string' },
        fields: { type: 'array', minItems: 1, maxItems: 1, items: { type: 'string', enum: ['summary'] },
          description: '新闻和公告按需返回摘要' },
        profileSectionIds: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: 32,
          description: 'profile 的段落 id，省略则返回目录',
        },
      },
    },
    examples: [
      {
        instrument: { venue: 'tencent', ticker: '600519', market: 'stock' },
        sections: ['identity', 'alternatives', 'profile', 'news', 'reports'],
      },
      {
        instrument: { venue: 'binance', market: 'linear-usdt', ticker: 'TSLA/USDT:USDT' },
        sections: ['underlying', 'specification', 'leverage', 'funding', 'margin'],
        notional: 5000,
        leverage: 25,
      },
    ],
    returns: {
      description: '单个标的返回分区，批量返回 items。缺失分区不表示零值。',
      anyOf: [
        INSTRUMENT_RESULT,
        { type: 'object', required: ['items'], properties: { items: { type: 'array', items: INSTRUMENT_RESULT } } },
      ],
    },
    links: [
      'data.search_instrument',
      'data.read_quotes',
      'data.view_scene',
      'data.view_dataset',
      'executor.read_account',
    ],
    async run(args, context) {
      const opts = readOptions(args);
      const items = [];
      for (const instrument of opts.instruments) {
        items.push(await instrumentView(registry, service, details, deps, instrument, opts, context));
      }
      return opts.one ? items[0] : { items };
    },
  });
}
