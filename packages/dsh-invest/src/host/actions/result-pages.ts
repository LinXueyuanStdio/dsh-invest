/** 工具结果按原始 JSON 路径分段。续读只取同一快照，不再次派发业务动作。 */
import { randomUUID } from 'node:crypto';
import { failure, type ActionResult, type ActionRunContext } from '../../shared/actions.ts';
import { isSecretKey, redactSecrets } from '../../shared/log.ts';
import { validateArgs } from './args.ts';

export const MAX_RESULT_CHARS = 4000;
// 给页码、总页数、随机 id 及下一次调用留空间。
const PART_BUDGET = MAX_RESULT_CHARS - 300;
const MAX_CACHE_CHARS = 16 * 1024 * 1024;
const MAX_SNAPSHOTS = 32;
const TTL_MS = 10 * 60 * 1000;

export const READ_RESULT_ARGS = {
  type: 'object',
  properties: {
    resultId: { type: 'string', description: 'read_result 使用，照抄上页 next.args.resultId' },
    page: { type: 'integer', minimum: 1, description: 'read_result 使用，从 1 开始的页码' },
  },
  required: ['resultId', 'page'],
  additionalProperties: false,
};

export function canPage(name: string): boolean {
  // 密钥只在签发时展示一次，禁止生成可重读的副本。
  return ['strategy.document.get', 'strategy.list', 'strategy.status', 'strategy.nav'].includes(name)
    || name.startsWith('data.')
    || (name.startsWith('executor.') && !name.startsWith('executor.api_key.'));
}

/** JSON.stringify 的 replacer。不套用日志的深度、数组长度和字符串限制。 */
export function redactResult(key: string, value: unknown): unknown {
  if (value == null || typeof value === 'boolean') return value;
  if (isSecretKey(key) || /^(?:credentials?|api[-_]?secret|private[-_]?key|x-dsh-invest-token)$/i.test(key)) {
    return '[redacted]';
  }
  return typeof value === 'string' ? redactSecrets(value) : value;
}

type Path = readonly (string | number)[];

/**
 * 能整块放下的子树原样保留。数组沿行边界分，单行过大再向内拆；
 * 字符串按 UTF-16 偏移拼接，不切断代理对。数字路径表示数组下标。
 */
function* split(value: unknown, path: Path = [], offset?: number): Generator<string> {
  const text = JSON.stringify({ path, offset, value });
  if (text.length <= PART_BUDGET) {
    yield text;
  } else if ((Array.isArray(value) && value.length > 1) || (typeof value === 'string' && value.length > 2)) {
    let mid = Math.floor(value.length / 2);
    if (typeof value === 'string' && /[\uDC00-\uDFFF]/.test(value[mid]!)) mid++;
    yield* split(value.slice(0, mid), path, offset ?? 0);
    yield* split(value.slice(mid), path, (offset ?? 0) + mid);
  } else if (Array.isArray(value) && value.length === 1) {
    yield* split(value[0], [...path, offset ?? 0]);
  } else if (value !== null && typeof value === 'object' && Object.keys(value).length) {
    for (const [key, child] of Object.entries(value)) yield* split(child, [...path, key]);
  } else {
    // 极端情形：路径本身长过一页。通知上层放弃分页，不能悄悄缺字段。
    yield text;
  }
}

interface Snapshot {
  sessionId: string;
  cwd: string;
  pages: string[];
  size: number;
  expires: number;
  timer: ReturnType<typeof setTimeout>;
}

/** 一个工具注册实例一个缓存。总量和条数都有限，卸载时同步释放。 */
export class ResultPages {
  private readonly snapshots = new Map<string, Snapshot>();
  private size = 0;
  private disposed = false;

  private drop(id: string): void {
    const entry = this.snapshots.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.size -= entry.size;
    this.snapshots.delete(id);
  }

  dispose(): void {
    this.disposed = true;
    for (const id of this.snapshots.keys()) this.drop(id);
  }

  /** 仅接收已经脱敏并经过 JSON 往返的普通结果。 */
  first(value: unknown, context: ActionRunContext): unknown {
    const { sessionId, cwd } = context;
    if (this.disposed || !sessionId || !cwd || context.signal?.aborted) return value;
    const pages: string[] = [];
    let current = '';
    let size = 0;
    for (const part of split(value)) {
      size += part.length + 2;
      if (size > MAX_CACHE_CHARS || part.length > PART_BUDGET) return value;
      if (current.length + part.length + 1 > PART_BUDGET && current) {
        pages.push('[' + current + ']');
        current = '';
      }
      current += (current ? ',' : '') + part;
    }
    pages.push('[' + current + ']');
    for (const oldest of this.snapshots.keys()) {
      if (this.size + size <= MAX_CACHE_CHARS && this.snapshots.size < MAX_SNAPSHOTS) break;
      this.drop(oldest);
    }
    const id = randomUUID();
    const timer = setTimeout(() => this.drop(id), TTL_MS);
    timer.unref?.();
    this.snapshots.set(id, { sessionId, cwd, pages, size, expires: Date.now() + TTL_MS, timer });
    this.size += size;
    return this.page(id, pages, 1);
  }

  read(args: Record<string, unknown>, context: ActionRunContext): ActionResult {
    const invalid = validateArgs(READ_RESULT_ARGS, args);
    if (invalid) return failure('bad-args', invalid);
    const { resultId, page } = args as { resultId: string; page: number };
    const entry = this.snapshots.get(resultId);
    if (!entry || entry.sessionId !== context.sessionId || entry.cwd !== context.cwd || entry.expires <= Date.now()) {
      return failure('bad-args', '本会话和工作区没有此结果，或快照已过期。可重新查询，勿重复提交写操作。');
    }
    if (page > entry.pages.length) return failure('bad-args', 'page 超出结果范围');
    return { ok: true, result: this.page(resultId, entry.pages, page) };
  }

  private page(resultId: string, pages: string[], page: number): unknown {
    return {
      format: 'json-parts', page, totalPages: pages.length,
      parts: JSON.parse(pages[page - 1]!),
      next: page < pages.length ? { name: 'read_result', args: { resultId, page: page + 1 } } : null,
    };
  }
}
