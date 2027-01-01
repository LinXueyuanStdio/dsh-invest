import { pageOf, pagination } from './pagination.ts';
import { codedError, type ActionRunContext } from '../../shared/actions.ts';
import { DETAIL_DATASET_IDS, DETAIL_SCENES } from '../../shared/detail.ts';
import { canonicalParams, datasetTopicKey, type DatasetInfo } from '../../shared/invest/dataset.ts';
import { redactString } from '../../shared/log.ts';
import { validateArgs } from '../actions/args.ts';
import { optionalText, recordOf, requiredText, stringsOf } from '../actions/inputs.ts';
import type { ActionRegistry } from '../actions/registry.ts';
import type { DatasetReader } from '../invest/datasets/read.ts';
import { validatePayload } from '../invest/datasets/schema.ts';
import type { InvestRuntime } from '../invest/runtime.ts';
import type { SceneRuntime } from '../invest/scenes/runtime.ts';
import { AGENT_DATASET_DECISIONS } from '../trading/wake-policy.ts';

export interface ResourceDeps {
  readonly runtime: Pick<InvestRuntime, 'datasets' | 'datasetOf' | 'scenes' | 'sceneRegistry'>;
  readonly reader: DatasetReader;
  readonly scenes: SceneRuntime;
}

type Kind = 'dataset' | 'scene';
type Resource = { keywords?: string } & (
  | ({ kind: 'dataset'; datasetId: string } & Pick<DatasetInfo, 'title' | 'description' | 'plugin'>)
  | { kind: 'scene'; sceneId: string; title: DatasetInfo['title']; candidates: readonly string[] }
);

// 执行会话的页面订阅允许在参数里指定工作区。通用金融数据入口不能沿用这种权限。
export function restrictedDataset(runtime: Pick<InvestRuntime, 'datasetOf'>, id: string) {
  return Object.hasOwn(AGENT_DATASET_DECISIONS, id) || runtime.datasetOf(id)?.control === true;
}

export function assertResourceAccess(
  runtime: Pick<InvestRuntime, 'sceneRegistry' | 'datasetOf'>, kind: Kind, id: string,
  params?: Record<string, unknown>,
): void {
  const exists = kind === 'dataset' ? runtime.datasetOf(id) : runtime.sceneRegistry().scene(id);
  if (!exists) throw codedError('data-unavailable', `not-covered: 未注册 ${kind} ${id}`);
  const sources = kind === 'dataset' ? [id] : runtime.sceneRegistry().candidatesOf(id).map(candidate => candidate.source);
  if (sources.some(source => restrictedDataset(runtime, source))) {
    throw codedError('blocked-session', '执行会话和页面控制数据须通过专用动作访问');
  }
  // 候选声明可能不同。只有所有候选都明确拒绝才能在选源前判定参数错误。
  if (params && sources.length) {
    const errors = sources.map(source => {
      const schema = runtime.datasetOf(source)?.params;
      return schema && paramsError(schema, params);
    });
    if (errors.every(Boolean)) throw codedError('bad-args', errors[0]!);
  }
}

export function resourceParams(value: unknown): Record<string, unknown> {
  if (value === undefined) return {};
  const params = recordOf(value);
  if (!params || canonicalParams(params) === undefined) {
    throw codedError('bad-args', 'params 必须是最多 8 层、2048 字节以内的 JSON 对象');
  }
  for (const key of ['workspace', 'cwd', 'sessionId', 'executorSessionId', 'accountId']) {
    if (Object.hasOwn(params, key)) throw codedError('bad-args', `params 不能指定 ${key}`);
  }
  return params;
}

function checkSignal(signal?: AbortSignal) {
  if (signal?.aborted) throw codedError('superseded', '数据请求已取消');
}

// 单飞的后续调用只等待首个读取，取消该等待不能打断首个调用者。
async function waitForRead<T>(task: Promise<T>, signal?: AbortSignal) {
  if (!signal) return task;
  let abort!: () => void;
  const stopped = new Promise<never>((_, reject) => {
    abort = () => reject(codedError('superseded', '数据请求已取消'));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([task, stopped]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

export function searchResources(
  { runtime }: ResourceDeps, query: string, context?: ActionRunContext, withKeywords = false,
): Resource[] {
  checkSignal(context?.signal);
  const words = query.trim().toLowerCase().split(/\s+/u);
  const matches = (...values: unknown[]) => {
    const text = values.join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  };
  const found: Resource[] = [];
  const sourceText = new Map<string, string>();
  for (const { id, title, description, plugin, columns, current, params, schemas } of runtime.datasets()) {
    if (restrictedDataset(runtime, id)) continue;
    const fields = columns?.[current]?.map(column => [column.key, column.label.zh, column.label.en, column.unit].join(' '));
    const schema = schemas === 'opaque' ? undefined : recordOf(schemas[current]);
    const keywords = [
      fields?.join(' '), Object.keys(recordOf(schema?.properties) ?? {}).join(' '),
      Object.keys(recordOf(params?.properties) ?? params ?? {}).join(' '),
    ].join(' ').trim();
    const text = [id, title.zh, title.en, description?.zh, description?.en, plugin, keywords].join(' ');
    sourceText.set(id, text);
    if (matches(text)) {
      found.push({ kind: 'dataset', datasetId: id, title, description, plugin, ...(withKeywords && { keywords }) });
    }
  }
  for (const { id, title, candidates } of runtime.scenes()) {
    if (candidates.some(source => restrictedDataset(runtime, source))) continue;
    const keywords = candidates.map(source => sourceText.get(source) ?? source).join(' ');
    if (matches(id, title.zh, title.en, keywords)) {
      found.push({ kind: 'scene', sceneId: id, title, candidates, ...(withKeywords && { keywords }) });
    }
  }
  return found;
}

function definition(info: DatasetInfo) {
  return {
    datasetId: info.id, title: info.title, description: info.description, plugin: info.plugin,
    params: info.params, version: info.current, versions: info.versions,
    schema: info.schemas === 'opaque' ? 'opaque' : info.schemas[info.current] ?? 'opaque',
    fields: info.columns?.[info.current], minIntervalMs: info.minIntervalMs,
    control: info.control, delivery: info.delivery, hasSubscribe: info.hasSubscribe,
  };
}

async function viewResource(
  { runtime, scenes }: ResourceDeps, kind: Kind, id: string, params: unknown, context?: ActionRunContext,
) {
  const query = params === undefined ? undefined : resourceParams(params);
  assertResourceAccess(runtime, kind, id, query);
  const datasets = new Map(runtime.datasets().map(info => [info.id, info]));
  if (kind === 'dataset') return definition(datasets.get(id)!);
  const registry = runtime.sceneRegistry();
  const scene = registry.scene(id)!;
  const configured = query === undefined || !scenes.configured ? undefined
    : await waitForRead(scenes.configured(id, query, context?.cwd), context?.signal) ?? null;
  checkSignal(context?.signal);
  const report = scenes.report(id, context?.cwd);
  const candidates = registry.candidatesOf(id).map(({ source, binding }) => {
    const info = datasets.get(source);
    const { source: _, ...coverage } = report?.candidates.find(candidate => candidate.source === source) ?? {};
    return {
      ...coverage, datasetId: source, registered: !!info, adapted: !!binding.adapt, checksCoverage: !!binding.supports,
      ...(info && definition(info)),
    };
  });
  return {
    sceneId: id, title: scene.title, version: scene.version, push: !!scene.push,
    minIntervalMs: scenes.floorMs(id), configured, candidates,
    nextDatasetId: report?.next, reason: report?.reason, pinnedDatasetId: report?.pinned,
  };
}

function project(data: unknown, fields: string[] | undefined, page: ReturnType<typeof pageOf>) {
  const envelope = recordOf(data);
  const container = recordOf(envelope?.data) ?? envelope;
  const key = ['rows', 'items', 'data', 'points'].find(name => Array.isArray(container?.[name]));
  const rows = key ? container?.[key] : data;
  const pick = (item: unknown) => {
    if (!fields) return item;
    const record = recordOf(item);
    if (!record) throw codedError('bad-args', 'fields 只能用于对象或对象行');
    return Object.fromEntries(fields.filter(field => Object.hasOwn(record, field)).map(field => [field, record[field]]));
  };
  if (fields) {
    const records = Array.isArray(rows) ? rows : [data];
    const invalid = fields.find(field => !records.some(item => item != null && Object.hasOwn(item, field)));
    if (records.length && invalid) throw codedError('bad-args', `数据中没有字段 ${invalid}`);
  }
  if (!Array.isArray(rows)) return { data: pick(data) };
  const { items, ...meta } = page(rows);
  const selected = items.map(pick);
  const projected = key ? { ...container, [key]: selected } : selected;
  return { ...meta, data: container === envelope ? projected : { ...envelope, data: projected } };
}

function paramsError(schema: Record<string, unknown>, params: Record<string, unknown>) {
  // 注册的参数有字段字典和完整对象 schema 两种形状。
  const objectSchema = schema.type === 'object' ? schema : { type: 'object', properties: schema };
  return validateArgs({ additionalProperties: false, ...objectSchema }, params)?.replace(/^args/, 'params');
}

async function readResource(
  { runtime, reader, scenes }: ResourceDeps, kind: Kind, id: string,
  args: Record<string, unknown>, context?: ActionRunContext,
) {
  const page = pageOf(args);
  const params = resourceParams(args.params);
  assertResourceAccess(runtime, kind, id, params);
  const fields = stringsOf(args, 'fields', 128);
  const options = { workspace: context?.cwd, signal: context?.signal };
  const provider = kind === 'dataset' ? runtime.datasetOf(id) : undefined;
  const version = provider ? provider.current ?? 1 : scenes.version?.(id);
  const schema = provider?.versions?.[version ?? 1]?.schema;
  const reading = provider
    ? reader.read(provider, params, { ...options, accept: data => validatePayload(schema, data) })
    : scenes.read(id, params, { ...options, topic: datasetTopicKey(options.workspace, id, params, 'scene') });
  const result = await waitForRead(reading, options.signal);
  checkSignal(options.signal);
  if (!result.ok) {
    const { code, message, retryAfterMs } = result.error;
    const retry = retryAfterMs === undefined ? '' : `（${retryAfterMs}ms 后重试）`;
    throw codedError(code === 'bad-request' ? 'bad-args' : 'data-unavailable', `${code}: ${redactString(message)}${retry}`);
  }
  return {
    [kind + 'Id']: id, version, datasetId: provider?.id ?? result.source, asOf: result.asOf,
    cached: !!result.cached, stale: !!result.stale, degraded: !!result.degraded, floorMs: result.floorMs,
    ...(result.error && { error: { ...result.error, message: redactString(result.error.message) } }),
    ...project(result.data, fields, page),
  };
}

export function registerResourceActions(registry: ActionRegistry, deps: ResourceDeps): () => void {
  const stops: Array<() => void> = [];
  const dispose = () => { for (const stop of stops.splice(0).reverse()) stop(); };
  try {
    for (const kind of ['dataset', 'scene'] as const) {
      const key = kind + 'Id';
      const label = kind === 'dataset' ? '数据集' : '场景';
      const identity = { [key]: { type: 'string' } };
      const summary = {
        ...identity, title: { type: 'object' },
        ...(kind === 'scene' ? { candidates: { type: 'array', items: { type: 'string' } } }
          : { description: { type: 'object' }, plugin: { type: 'string' } }),
      };
      const pageFields = { total: { type: 'integer' }, nextCursor: { type: 'string' } };
      const params = { type: 'object', additionalProperties: true, description: '按资源定义填写查询参数，工作区由宿主绑定' };
      const sample = { [key]: kind === 'dataset' ? DETAIL_DATASET_IDS.news : DETAIL_SCENES.news };
      const register = (
        verb: 'search' | 'view' | 'read', title: string, properties: Record<string, unknown>,
        run: (input: Record<string, unknown>, id: string, context?: ActionRunContext) => unknown,
      ) => {
        const name = `data.${verb}_${kind}`;
        const args = { type: 'object', properties, required: verb === 'search' ? [] : [key], additionalProperties: false };
        stops.push(registry.register({
          name, side: 'host', idempotency: 'pure', title, args,
          errors: ['bad-args', 'blocked-session', 'data-unavailable', 'superseded'],
          links: [`data.search_${kind}`, `data.view_${kind}`, `data.read_${kind}`].filter(link => link !== name),
          examples: [verb === 'search' ? { query: '资讯' } : verb === 'view' ? sample
            : { ...sample, params: { venue: 'tencent', ticker: '600519' }, limit: 10 }],
          returns: {
            type: 'object',
            required: verb === 'search' ? ['items', 'total'] : verb === 'view' ? [key, 'version', 'title']
              : [key, 'data', 'asOf', 'cached', 'stale', 'degraded'],
            properties: verb === 'search' ? {
              ...pageFields,
              items: { type: 'array', items: { type: 'object', properties: { ...summary, kind: { const: kind } } } },
            } : verb === 'view' ? {
              ...summary, version: { type: 'number' }, minIntervalMs: { type: 'number' },
              ...(kind === 'scene' ? {
                candidates: { type: 'array', items: { type: 'object' } }, nextDatasetId: { type: ['string', 'null'] },
                push: { type: 'boolean' }, configured: { type: ['boolean', 'null'] },
                reason: { type: 'string' }, pinnedDatasetId: { type: ['string', 'null'] },
              } : {
                schema: { description: '当前版本的结构，未声明时为 opaque' }, params: { type: 'object' },
                versions: { type: 'array', items: { type: 'number' } }, fields: { type: 'array', items: { type: 'object' } },
                delivery: { type: 'string' }, control: { type: 'boolean' }, hasSubscribe: { type: 'boolean' },
              }),
            } : {
              ...identity, datasetId: { type: 'string' }, version: { type: 'number' }, asOf: { type: 'integer', description: 'epoch ms' },
              cached: { type: 'boolean' }, stale: { type: 'boolean' }, degraded: { type: 'boolean' },
              floorMs: { type: 'number' }, error: { type: 'object' },
              data: { description: '按资源版本和 fields 投影的 JSON' }, ...pageFields,
            },
          },
          async run(value, context) {
            checkSignal(context?.signal);
            const input = recordOf(value);
            const invalid = validateArgs(args, value);
            if (!input || invalid) throw codedError('bad-args', invalid ?? '参数必须是对象');
            const id = verb === 'search' ? '' : requiredText(input, key);
            return run(input, id, context);
          },
        }));
      };
      register('search', `按名称、来源或字段搜索${label}，留空列目录`, {
        query: { type: 'string' }, ...pagination,
      }, (args, _id, context) => {
        const query = optionalText(args, 'query', 256) ?? '';
        return pageOf(args)(searchResources(deps, query, context).filter(entry => entry.kind === kind));
      });
      register('view', `查看${label}定义、参数和来源`, {
        ...identity, ...(kind === 'scene' && { params }),
      }, (args, id, context) => viewResource(deps, kind, id, args.params, context));
      register('read', `读取一次${label}，返回实际来源、时间和缓存状态`, {
        ...identity, params, ...pagination,
        fields: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 128, description: '对象字段或数组行字段' },
      }, (args, id, context) => readResource(deps, kind, id, args, context));
    }
  } catch (error) {
    dispose();
    throw error;
  }
  return dispose;
}
