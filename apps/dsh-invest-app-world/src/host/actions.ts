/**
 * 世界的宿主动作：`world.focus` / `world.compare`。
 *
 * 它们不读数据：只把人的意图（看哪个国家 / 指标 / 年份 / 对比）变成一条页面栈的
 * 自动展示请求。真正的数值仍由浏览器通过 `invest.data` 订阅。
 */
import type { ActionRegistry, InvestAction } from 'dsh-invest';
import { WORLD_LENSES, type WorldLensId } from '../shared/metrics.ts';
import type { WorldFocus } from '../shared/contracts.ts';
import {
  WORLD_ACTION_COMPARE,
  WORLD_ACTION_FOCUS,
  WORLD_PAGE_KIND,
} from '../shared/world.ts';

type FailureCode = 'bad-args';

class WorldActionError extends Error {
  readonly code: FailureCode;
  constructor(code: FailureCode, message: string) {
    super(message);
    this.name = 'WorldActionError';
    this.code = code;
  }
}

function failure(message: string): never {
  throw new WorldActionError('bad-args', message);
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function textArg(record: Record<string, unknown>, key: string, max: number): string | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') failure(`${key} 必须是字符串。`);
  const text = value.trim();
  if (text === '' || text.length > max) failure(`${key} 必须是 1–${max} 个字符的字符串。`);
  return text;
}

function countriesArg(record: Record<string, unknown>, key: string, min: number): readonly string[] | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) failure(`${key} 必须是国家代码数组。`);
  if (value.length < min || value.length > 3) failure(`${key} 需要 ${min}–3 个国家。`);
  const out: string[] = [];
  for (const one of value) {
    if (typeof one !== 'string' || one.trim() === '' || one.trim().length > 64) {
      failure(`${key} 里的每一项都必须是非空国家名或 ISO 代码。`);
    }
    out.push(one.trim());
  }
  return out;
}

function focusOf(value: unknown): WorldFocus {
  const record = recordOf(value);
  if (record === undefined) failure('参数必须是 JSON 对象。');
  const country = textArg(record, 'country', 64);
  const indicator = textArg(record, 'indicatorCode', 64);
  if (indicator !== undefined && !/^[A-Za-z0-9_.-]+$/.test(indicator)) {
    failure('indicator 必须是单个 World Bank 指标代码（如 NY.GDP.PCAP.CD）。');
  }
  const lens = textArg(record, 'lens', 32);
  if (lens !== undefined && !WORLD_LENSES.some((one) => one.id === lens)) {
    failure(`lens 只能是 ${WORLD_LENSES.map((one) => one.id).join(' / ')}。`);
  }
  const mode = textArg(record, 'mode', 16);
  if (mode !== undefined && mode !== 'level' && mode !== 'change') {
    failure('mode 只能是 level / change。');
  }
  const yearText = textArg(record, 'year', 16);
  let year: string | null | undefined;
  if (yearText !== undefined) {
    if (yearText === 'latest' || yearText === '最新') year = null;
    else if (/^\d{4}$/.test(yearText)) year = yearText;
    else failure('year 必须是四位年份或 latest。');
  }
  const compare = countriesArg(record, 'compare', 0);
  return {
    ...(country === undefined ? {} : { country }),
    ...(indicator === undefined ? {} : { indicator }),
    ...(lens === undefined ? {} : { lens: lens as WorldLensId }),
    ...(mode === undefined ? {} : { mode: mode as 'level' | 'change' }),
    ...(year === undefined ? {} : { year }),
    ...(compare === undefined ? {} : { compare }),
  };
}

function worldParams({ indicatorCode, ...focus }: Record<string, unknown>) {
  return { ...focus, ...(indicatorCode ? { indicator: indicatorCode } : {}) };
}

function focusResult({ indicator, ...focus }: WorldFocus) {
  return { focus: { ...focus, ...(indicator && { indicatorCode: indicator }) } };
}

interface WorldViewRequest {
  readonly kind: string;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly title?: string;
}

function revealOf(result: unknown): WorldViewRequest | undefined {
  const focus = recordOf(result)?.['focus'];
  if (focus === undefined) return undefined;
  return {
    kind: WORLD_PAGE_KIND,
    params: worldParams(focus as Record<string, unknown>),
    title: '世界',
  };
}

const FOCUS_ARGS = {
  type: 'object',
  properties: {
    country: { type: 'string', description: '国家 ISO3 / ISO2 或中英文名称，如 CHN / China / 中国' },
    indicatorCode: { type: 'string', description: 'World Bank WDI 指标代码，如 NY.GDP.PCAP.CD；省略则保持当前指标' },
    lens: {
      type: 'string',
      enum: WORLD_LENSES.map((one) => one.id),
      description: '十个议题之一：growth / people / health / learning / work / food / energy / digital / cities / society',
    },
    mode: { type: 'string', enum: ['level', 'change'], description: 'level = 指标水平；change = 年度变化' },
    year: { type: 'string', description: '四位年份如 2024；latest 或不传 = 各国最新可用' },
    compare: {
      type: 'array',
      items: { type: 'string' },
      maxItems: 3,
      description: '最多三个对比国家（ISO3 / ISO2 / 名称）；可与国家档案一起显示',
    },
  },
};

const COMPARE_ARGS = {
  type: 'object',
  properties: {
    countries: {
      type: 'array',
      items: { type: 'string' },
      minItems: 2,
      maxItems: 3,
      description: '要比较的 2–3 个国家（ISO3 / ISO2 / 名称）',
    },
    indicatorCode: { type: 'string', description: 'World Bank WDI 指标代码；省略则保持当前指标' },
    mode: { type: 'string', enum: ['level', 'change'], description: 'level = 指标水平；change = 年度变化' },
    year: { type: 'string', description: '四位年份如 2024；latest 或不传 = 各国最新可用' },
  },
  required: ['countries'],
};

/** 把世界页的动作注册进宿主动作表；返回一次性撤销器。 */
export function registerWorldActions(registry: ActionRegistry): () => void {
  const disposers: Array<() => void> = [];
  const hint = typeof (registry as unknown as { describe?: unknown }).describe === 'function'
    ? (registry as unknown as { describe(id: string, text: string): () => void }).describe(
      'world',
      '世界页：真实发展指标着色的地球；world.focus 定位国家 / 指标，world.compare 并排比较 2–3 个国家。',
    )
    : undefined;
  if (hint !== undefined) disposers.push(hint);

  const focus: InvestAction = {
    name: WORLD_ACTION_FOCUS,
    side: 'host',
    class: 'display',
    title: '把世界页定位到一个国家 / 指标 / 年份，并可选加入对比国家',
    args: FOCUS_ARGS,
    idempotency: 'pure',
    timeoutMs: 10_000,
    async run(args) {
      return focusResult(focusOf(args));
    },
    reveal: (result) => revealOf(result),
  };
  const compare: InvestAction = {
    name: WORLD_ACTION_COMPARE,
    side: 'host',
    class: 'display',
    title: '把 2–3 个国家放进世界页的对照表',
    args: COMPARE_ARGS,
    idempotency: 'pure',
    timeoutMs: 10_000,
    async run(args) {
      const record = recordOf(args);
      if (record === undefined) failure('参数必须是 JSON 对象。');
      const countries = countriesArg(record, 'countries', 2);
      if (countries === undefined) failure('countries 必填。');
      const rest = focusOf({ ...record, country: countries[0], compare: countries });
      return focusResult(rest);
    },
    reveal: (result) => revealOf(result),
  };

  try {
    disposers.push(registry.register(focus));
    disposers.push(registry.register(compare));
  } catch (error) {
    for (const dispose of disposers.splice(0).reverse()) {
      try {
        dispose();
      } catch {
        /* 已撤销 */
      }
    }
    throw error;
  }
  return () => {
    for (const dispose of disposers.splice(0).reverse()) {
      try {
        dispose();
      } catch {
        /* 已撤销 */
      }
    }
  };
}
