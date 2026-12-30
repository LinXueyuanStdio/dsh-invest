import { RequestWindow, throttled } from './window.ts';
import { createHash } from 'node:crypto';
import type { EgressPort, InvestHostCtx, ProviderConfigBackend } from 'dsh-invest';

export const KEY_REF = 'HITHINK_FINANCE_API_KEY';
type Credentials = Pick<InvestHostCtx['invest']['credentials'], 'resolve' | 'set'>;
type Code = 'unconfigured' | 'bad-args' | 'rate-limited' | 'not-covered' | 'upstream-error';
export type Row = Record<string, unknown>;
export function object(value: unknown): value is Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export class ApiError extends Error {
  constructor(readonly code: Code, message: string) {
    super(message);
  }
}
export function invalid(message: string): never {
  throw new ApiError('bad-args', message);
}
export function malformed(): never {
  throw new ApiError('upstream-error', 'THS returned an invalid response');
}

function configuredLimit(): number {
  const value = Number(process.env.DSH_INVEST_THS_API_RPS);
  return Number.isInteger(value) && value >= 1 && value <= 6 ? value : 6;
}

interface Access {
  workspace?: string;
  credentials?: Readonly<Record<string, string>>;
  signal?: AbortSignal;
}

/** Re-resolve on each read. A change of credential must not inherit a prior quota. */
export class ThsClient {
  private readonly windows = new Map<string, RequestWindow>();

  constructor(
    private readonly credentials: () => Credentials | undefined,
    private readonly environment = () => process.env[KEY_REF],
    private readonly now = () => Date.now(),
    private readonly perSecond = configuredLimit(),
  ) {}

  private async key(access: Access): Promise<string | undefined> {
    const explicit = access.credentials?.[KEY_REF]?.trim() || access.credentials?.apiKey?.trim();
    if (explicit) return explicit;
    const resolved = await this.credentials()?.resolve(KEY_REF, access.workspace);
    return resolved?.value?.trim() || this.environment()?.trim() || undefined;
  }

  config(plugin: string): ProviderConfigBackend {
    const read = async (workspace?: string) => ({ apiKey: (await this.key({ workspace })) ?? '' });
    return {
      id: 'ths', plugin,
      label: { zh: '同花顺金融数据', en: 'HiThink Finance' },
      description: { zh: '官方接口使用 API Key，原有公开榜单无需配置。', en: 'An API key enables official queries. Public rankings work without it.' },
      fields: [{ key: 'apiKey', kind: 'secret', env: KEY_REF,
        description: { zh: '也可使用环境变量 HITHINK_FINANCE_API_KEY。留空保存会保留现有密钥。', en: 'You can also set HITHINK_FINANCE_API_KEY. Leave this field blank to keep the current key.' },
        label: { zh: 'API Key', en: 'API key' } }],
      read,
      write: async (values, workspace) => {
        const value = typeof values.apiKey === 'string' ? values.apiKey.trim() : '';
        if (value) {
          const credentials = this.credentials();
          if (!credentials) throw new Error('Credential storage unavailable');
          await credentials.set(KEY_REF, value);
        }
        return read(workspace);
      },
    };
  }

  async configured(workspace?: string): Promise<boolean> {
    return Boolean(await this.key({ workspace }));
  }

  async get(port: EgressPort, path: string, params: Readonly<Record<string, string | number | boolean>>, access: Access = {}): Promise<Row> {
    const key = await this.key(access);
    if (!key) throw new ApiError('unconfigured', 'Configure HITHINK_FINANCE_API_KEY');
    // Only package-owned paths are accepted. Never follow redirects with the key.
    if (!/^\/api\/[a-z0-9/-]+$/u.test(path)) invalid('Invalid THS path');
    const url = new URL(path, 'https://fuyao.aicubes.cn');
    for (const [field, value] of Object.entries(params)) url.searchParams.set(field, String(value));
    const id = createHash('sha256').update(key).digest('hex');
    const now = this.now();
    for (const [entry, window] of this.windows) if (window.expired(now)) this.windows.delete(entry);
    const window = this.windows.get(id) ?? new RequestWindow(this.now, this.perSecond, 4);
    this.windows.set(id, window);
    return window.run(access.signal, async () => {
      let response;
      try {
        response = await port.fetchJson(url.href, { method: 'GET', redirect: 'manual', headers: { 'X-api-key': key } });
      } catch (error) {
        if (throttled(error)) {
          window.block(this.now() + 1_000);
          throw new ApiError('rate-limited', 'THS throttled');
        }
        throw new ApiError('upstream-error', 'THS request failed');
      }
      const { status, body } = response;
      const code = object(body) ? body.code : undefined;
      if (status === 429 || code === 4001) {
        const daily = object(body) && body.message === 'daily_limited';
        const day = 86_400_000;
        const at = this.now();
        const nextDay = (Math.floor((at + 28_800_000) / day) + 1) * day - 28_800_000;
        window.block(daily ? nextDay : at + 1_000);
        throw new ApiError('rate-limited', daily ? 'THS daily quota exhausted' : 'THS throttled');
      }
      access.signal?.throwIfAborted();
      return parseBody(path, status, body, code);
    }).catch(error => {
      if (throttled(error) && !(error instanceof ApiError)) throw new ApiError('rate-limited', 'THS quota temporarily exhausted');
      throw error;
    });
  }
}

function parseBody(path: string, status: number, body: unknown, code: unknown): Row {
  if (code === 2004) throw new ApiError('not-covered', 'THS account lacks permission for this endpoint');
  if (status === 401 || status === 403 || code === 2001 || code === 2003) {
    throw new ApiError('unconfigured', 'Check the THS API key and account permissions');
  }
  if (typeof code === 'number' && code >= 1001 && code <= 1004) invalid('THS rejected query parameters');
  if (code === 3001 || code === 3004) throw new ApiError('not-covered', 'THS does not cover this instrument');
  if (code === 3002) throw new ApiError('upstream-error', 'THS data is not ready');
  if (code === 5001 || code === 5002 || code === 5003) {
    throw new ApiError('upstream-error', 'THS service unavailable (' + code + '), retry later');
  }
  if (status !== 200 || code !== 0 || !object(body)) malformed();
  // QDII quota endpoints alone use a top-level data array.
  if (path.startsWith('/api/fund/quota/')) {
    if (!Array.isArray(body.data)) malformed();
    return { item: body.data };
  }
  if (!object(body.data)) malformed();
  return body.data;
}

export function items(data: unknown, key = 'item'): Row[] {
  if (!object(data)) malformed();
  const list = data[key];
  if (!Array.isArray(list) || !list.every(row => object(row) && Object.keys(row).length > 0)) malformed();
  return list;
}
