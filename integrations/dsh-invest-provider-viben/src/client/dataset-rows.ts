/**
 * 首页「热榜」两个 dataset 的订阅与解析。
 *
 * 面板与整页共用这一份:同一份数据在两处画,行形状与解析规则不能各自长一个。
 * 只做「订阅 → 一帧 → 行」,不碰 DOM;排版在 `trending-panel.tsx` / `hot-page.tsx`。
 *
 * @module dsh-invest-provider-viben/client/dataset-rows
 */

import { useCallback, useEffect, useState } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';

/** 人气榜 dataset（同花顺）。 */
export const TRENDING_HOT_DATASET = 'ths:hot-list';
/** 7×24 快讯 dataset（东财）。 */
export const TRENDING_WIRE_DATASET = 'eastmoney:flash';

/** 人气榜的一行。 */
export interface HotRow {
  readonly ticker: string;
  readonly name: string;
  readonly rank: number;
  readonly changePct?: number;
  /** 排名变化（正数=上升；上游 `hot_rank_chg`）。 */
  readonly rankChange?: number;
  /** 题材归因（上游 `analyse_title`）。 */
  readonly reason?: string;
  /** 概念标签，归因缺席时用来补一行「为什么在榜上」。 */
  readonly concepts?: readonly string[];
  /** 连板/人气标签（如「2天1板」「持续上榜」）。 */
  readonly tag?: string;
}

/** 快讯的一行。 */
export interface WireRow {
  readonly id: string;
  readonly title: string;
  readonly time: string;
  readonly summary?: string;
  readonly url?: string;
}

/** 一个涨跌幅的文本与方向。 */
export interface Pct {
  readonly text: string;
  readonly tone: 'up' | 'down' | 'flat';
}

/**
 * 涨跌幅的文本与方向。
 *
 * 缺值画破折号并归到中性 —— 把「没有这一格」画成 0% 或上涨色都是在编数据。
 * @param value - 百分数。
 * @returns 文本与方向。
 */
export function pctOf(value: number | undefined): Pct {
  if (value === undefined || Number.isNaN(value)) return { text: '—', tone: 'flat' };
  const text = `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
  return { text, tone: value > 0 ? 'up' : value < 0 ? 'down' : 'flat' };
}

/** 一份 dataset 的三种落定状态。 */
export type Loaded<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly rows: readonly T[] }
  | { readonly status: 'error'; readonly message: string };

/** 订阅结果：当前状态 + 重试。 */
export interface DatasetRows<T> {
  readonly state: Loaded<T>;
  /** 丢掉当前订阅重订一次（失败态的「重试」）。 */
  retry(): void;
}

/** 上游一帧的处理器形状（只取用得到的两个回调）。 */
type FrameHandler<T> = {
  readonly parse: (value: unknown) => readonly T[];
  readonly resolve: (rows: readonly T[]) => void;
  readonly reject: (message: string) => void;
};

/** 等第一帧的上限：超过就落到可重试的失败态，而不是一直转圈。 */
const FIRST_FRAME_TIMEOUT_MS = 12_000;

/**
 * 解析人气榜。
 *
 * 缺代码/名称/名次的行跳过 —— 榜单里缺一格不该让整表失败。其余字段按上游有没有
 * 原样带上；不用 0 或空串顶替缺失值，否则「没有这一格」会被画成一个像值的数。
 * @param value - dataset 载荷。
 * @returns 按名次排好的行。
 */
export function parseHot(value: unknown): HotRow[] {
  if (typeof value !== 'object' || value === null) return [];
  const items = (value as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  const rows: HotRow[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record['ticker'] !== 'string' || record['ticker'] === '') continue;
    if (typeof record['name'] !== 'string' || record['name'] === '') continue;
    const rank = typeof record['rank'] === 'number' ? record['rank'] : rows.length + 1;
    const concepts = Array.isArray(record['concepts'])
      ? record['concepts'].filter((one): one is string => typeof one === 'string' && one !== '')
      : [];
    rows.push({
      ticker: record['ticker'],
      name: record['name'],
      rank,
      ...(typeof record['changePct'] === 'number' ? { changePct: record['changePct'] } : {}),
      ...(typeof record['rankChange'] === 'number' ? { rankChange: record['rankChange'] } : {}),
      ...(typeof record['reason'] === 'string' && record['reason'] !== '' ? { reason: record['reason'] } : {}),
      ...(concepts.length === 0 ? {} : { concepts }),
      ...(typeof record['tag'] === 'string' && record['tag'] !== '' ? { tag: record['tag'] } : {}),
    });
  }
  return rows.sort((a, b) => a.rank - b.rank);
}

/**
 * 解析 7×24 快讯。
 * @param value - dataset 载荷。
 * @returns 行（保持上游顺序）。
 */
export function parseWire(value: unknown): WireRow[] {
  if (typeof value !== 'object' || value === null) return [];
  const items = (value as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  const rows: WireRow[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record['id'] !== 'string' || typeof record['title'] !== 'string') continue;
    const url = typeof record['url'] === 'string' && /^https?:\/\//.test(record['url']) ? record['url'] : undefined;
    rows.push({
      id: record['id'],
      title: record['title'],
      time: typeof record['time'] === 'string' ? record['time'] : '',
      ...(typeof record['summary'] === 'string' && record['summary'] !== '' ? { summary: record['summary'] } : {}),
      ...(url === undefined ? {} : { url }),
    });
  }
  return rows;
}

/**
 * 订阅一份 dataset（面板与整页共用）。
 *
 * 重订只发生在 `retry()` 或参数变化时；`active` 变 false 只退订、**不**清空上一次
 * 的行 —— 切走再切回来时，旧榜单先顶上，新一帧到了再换，列表不会闪成空白。
 * @param options - 数据面、dataset、参数、前台信号、解析器。
 * @returns 状态与重试。
 */
export function useDatasetRows<T>(options: {
  readonly data: InvestDataApi | undefined;
  readonly dataset: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly active: boolean;
  readonly parse: (value: unknown) => readonly T[];
}): DatasetRows<T> {
  const { data, dataset, active, parse } = options;
  const key = JSON.stringify(options.params);
  const [state, setState] = useState<Loaded<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (data === undefined || !active) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const handler: FrameHandler<T> = {
      parse,
      resolve(rows) {
        if (cancelled) return;
        if (timer !== undefined) clearTimeout(timer);
        setState({ status: 'ready', rows });
      },
      reject(message) {
        if (cancelled) return;
        if (timer !== undefined) clearTimeout(timer);
        setState({ status: 'error', message });
      },
    };
    const off = data.subscribe(
      dataset,
      JSON.parse(key) as unknown,
      (frame: { readonly data: unknown }) => { handler.resolve(handler.parse(frame.data)); },
      (error: unknown) => { handler.reject(error instanceof Error ? error.message : String(error)); },
    );
    /*
     * 超时只把「还在等」变成失败：同步首帧（store 里已有旧值）会在 subscribe 返回前
     * 就 resolve，那时定时器还没赋值；直接 reject 会把已经画好的列表改回失败态。
     */
    timer = setTimeout(() => {
      setState((current) => (current.status === 'loading' ? { status: 'error', message: 'timeout' } : current));
    }, FIRST_FRAME_TIMEOUT_MS);
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
      off();
    };
    // key 是 params 的稳定形式；params 对象本身每次渲染都是新的。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, dataset, key, active, parse, attempt]);

  const retry = useCallback((): void => {
    setState({ status: 'loading' });
    setAttempt((current) => current + 1);
  }, []);

  return { state, retry };
}

/**
 * 快讯时间只画 `HH:MM`（上游是 `YYYY-MM-DD HH:MM:SS`）。
 * @param time - 上游时间字符串。
 * @returns 时钟；认不出时原样返回。
 */
export function clockOf(time: string): string {
  const match = /^\d{4}-\d{2}-\d{2} (\d{2}:\d{2})/.exec(time);
  return match?.[1] ?? time;
}

/**
 * 快讯摘要是否真的补充了信息。
 *
 * 东财的 `summary` 常常就是标题的加长版（或逐字重复），两行一起画就是同一句话说
 * 两遍。只比较去掉空白与标点后的开头，够挡住这类重复，又不会误杀真正不同的摘要。
 * @param title - 标题。
 * @param summary - 摘要。
 * @returns 摘要值得占一行时为 true。
 */
export function summaryAddsInfo(title: string, summary: string | undefined): summary is string {
  if (summary === undefined) return false;
  const normalize = (text: string): string => text.replace(/[\s，。、；：！？,.;:!?「」『』【】()（）"'“”‘’]/g, '');
  const normalizedSummary = normalize(summary);
  const normalizedTitle = normalize(title);
  if (normalizedSummary === '' || normalizedTitle === '') return false;
  const head = normalizedTitle.slice(0, Math.min(24, normalizedTitle.length));
  return !normalizedSummary.startsWith(head);
}
