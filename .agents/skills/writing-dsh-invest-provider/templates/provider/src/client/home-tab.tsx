/**
 * 首页 tab 的样例：订阅业务场景，读取场景快照并处理断线、重试和新帧。
 *
 * 首页**不传数据端口**，所以 `data` 是入口在 `apply` 里闭包进来的
 * （`ctx.inject(['invest'])` 后取 `invest.data`）。没有 `ctx.market`。
 *
 * 四条纪律（与首页卡片、行情页共用）：只订阅一次；首帧超时要说出来；旧数据不抹掉；
 * `active` 为假立刻退订。取数纪律见技能的 data-in-ui 分册。
 */
import { createElement, useEffect, useState, type ReactElement } from 'react';
import type { InvestHomeTabProps } from 'dsh-invest-home/client/service';
import type { DatasetEvent, InvestDataApi } from 'dsh-invest/client/service';

/** 首页 tab 的实际 props：入口多塞一个数据面。 */
interface AcmeTabProps extends InvestHomeTabProps {
  readonly data?: InvestDataApi;
}

interface Row {
  readonly ticker: string;
  readonly name: string;
  readonly changePct: number;
}

const SCENE = '__slug__:hot-stocks';
const PARAMS = { limit: 20 };
const FIRST_FRAME_TIMEOUT_MS = 12_000;

type State =
  | { status: 'loading' | 'error' | 'unconfigured' }
  | { status: 'ready'; rows: Row[]; asOf: number; stale: boolean; cached: boolean };

function isRow(raw: unknown): raw is Row {
  if (typeof raw !== 'object' || raw === null) return false;
  const row = raw as Partial<Row>;
  return typeof row.ticker === 'string' && typeof row.name === 'string'
    && typeof row.changePct === 'number' && Number.isFinite(row.changePct);
}

/** 旧快照也要检查形状，缺字段不能显示成空榜。 */
function frame(event: DatasetEvent | undefined, cached: boolean): State | undefined {
  const rows = (event?.data as { rows?: unknown } | null)?.rows;
  if (!event || !Array.isArray(rows) || !rows.every(isRow)) return undefined;
  return { status: 'ready', rows, asOf: event.asOf, cached, stale: event.stale === true };
}

function snapshot(data?: InvestDataApi): State | undefined {
  return frame(data?.scene.peek(SCENE, PARAMS), true);
}

/** 固定场景和参数。扩展成可切换的榜单时，按场景和规范化参数重置状态。 */
export function AcmeTab({ active, data, locale }: AcmeTabProps): ReactElement {
  const [state, setState] = useState<State>(() => (active && data && snapshot(data)) || { status: 'loading' });
  const [generation, retry] = useState(0);
  useEffect(() => {
    if (!active) return;
    if (!data) {
      setState({ status: 'error' });
      return;
    }
    let alive = true;
    let received = false;
    const seed = snapshot(data);
    const restore = (saved: State | undefined) => setState(current => {
      if (current.status === 'ready' && (saved?.status !== 'ready' || current.asOf >= saved.asOf)) return current;
      return saved ?? { status: 'loading' };
    });
    restore(seed);
    if (!seed) {
      void data.ready?.().then(() => {
        if (!alive || received) return;
        const saved = snapshot(data);
        if (saved) restore(saved);
      });
    }
    const fail = (status: 'error' | 'unconfigured') => {
      if (alive) setState(current => current.status === 'ready' ? { ...current, stale: true } : { status });
    };
    const timer = setTimeout(() => fail('error'), FIRST_FRAME_TIMEOUT_MS);
    const off = data.scene.subscribe(SCENE, PARAMS, event => {
      if (!alive) return;
      clearTimeout(timer);
      const next = frame(event, false);
      if (!next) return fail('error');
      received = true;
      setState(next);
    }, error => {
      clearTimeout(timer);
      fail(error.code === 'unconfigured' ? 'unconfigured' : 'error');
    }, status => {
      if (status === 'down' || status === 'retrying') fail('error');
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      off();
    };
  }, [active, data, generation]);

  const en = locale?.startsWith('en');
  const button = createElement('button', { type: 'button', onClick: () => retry(n => n + 1) }, en ? 'Retry' : '重试');
  if (state.status === 'loading') return createElement('p', null, en ? 'Loading…' : '加载中…');
  if (state.status !== 'ready') {
    const message = state.status === 'unconfigured'
      ? (en ? 'Source not configured' : '数据源未配置')
      : (en ? 'Data unavailable' : '暂时无法获取数据');
    return createElement('p', null, message, button);
  }
  const notice = state.cached || state.stale
    ? createElement('p', { role: 'status' }, en ? 'Last updated ' : '上次更新 ',
      new Date(state.asOf).toLocaleString(locale), button)
    : null;
  return createElement('section', null, notice, state.rows.length === 0
    ? createElement('p', null, en ? 'No data today' : '今天还没有数据')
    : createElement('ul', null, ...state.rows.map(row =>
      createElement('li', { key: row.ticker }, row.name, ' ', `${row.changePct.toFixed(2)}%`))));
}
