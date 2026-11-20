/**
 * 「同花顺热榜」整页（首页页面栈的一页）。
 *
 * 面板里只看前 10 名；「查看更多」把它压进核心的页面栈，画完整榜单。整页比面板多
 * 两样只在长列表里才值得画的东西：名次变化（↑/↓）与连板/人气标签；归因缺席的行
 * 退回概念标签。名次仍然是主轴，涨跌幅仍占最右一列 —— 和面板同一套网格，切进切出
 * 不换语法。
 *
 * 页面自己的 header 由本文件画（back + 标题 + 一句副标题）。不 import 核心的
 * `PageHeader`：本包对核心只有类型依赖，运行期 import 会把核心打进产物。
 *
 * @module dsh-invest-provider-viben/client/hot-page
 */

import { ArrowLeft, RefreshCw } from 'lucide-react';
import type { ReactElement } from 'react';
import type { InvestDataApi, PageRenderProps } from 'dsh-invest/client/service';
import {
  parseHot,
  pctOf,
  TRENDING_HOT_DATASET,
  useDatasetRows,
  type HotRow,
  type Loaded,
} from './dataset-rows.ts';
import { boundTranslate, type LocaleSource, type Translate } from './i18n.ts';
import { useLocaleFace } from './hooks.ts';

/** 页面的入口参数（当前只有榜单规模；留成对象便于以后加周期）。 */
export interface HotPageParams {
  /** 最多画几行；缺省 50（dataset 的上限之内）。 */
  readonly limit?: number;
}

/** 整页默认行数。 */
const PAGE_HOT_LIMIT = 50;

/** 页面依赖。 */
export interface HotPageDeps {
  readonly localeSource: LocaleSource;
  readonly data: InvestDataApi;
}

/** 名次变化的小标记；0 / 缺值时不占位。 */
function RankDelta({ value, t }: { readonly value: number | undefined; readonly t: Translate }): ReactElement | null {
  if (value === undefined || value === 0) return null;
  const up = value > 0;
  const label = up
    ? t('trending.rank.up', { count: Math.abs(value) })
    : t('trending.rank.down', { count: Math.abs(value) });
  return (
    <span
      className={`dsh-invest-viben-page-delta is-${up ? 'up' : 'down'}`}
      aria-label={label}
      title={label}
    >
      {up ? '↑' : '↓'}
      {Math.abs(value)}
    </span>
  );
}

/** 一行完整榜单。 */
function HotPageRow(props: {
  readonly row: HotRow;
  readonly t: Translate;
}): ReactElement {
  const { row, t } = props;
  const pct = pctOf(row.changePct);
  const meta = row.reason
    ?? (row.concepts === undefined || row.concepts.length === 0 ? undefined : row.concepts.join(' / '));
  return (
    <li className="dsh-invest-viben-page-row">
      <span
        className="dsh-invest-viben-page-rank"
        data-tier={row.rank <= 3 ? 'top' : undefined}
        data-first={row.rank === 1 ? 'true' : undefined}
      >
        <span className="dsh-invest-viben-page-rank-num">{row.rank}</span>
        <RankDelta value={row.rankChange} t={t} />
      </span>
      <span className="dsh-invest-viben-page-identity">
        <span className="dsh-invest-viben-page-name-line">
          <span className="dsh-invest-viben-page-name">{row.name}</span>
          <span className="dsh-invest-viben-page-ticker">{row.ticker}</span>
          {row.tag === undefined ? null : (
            <span className="dsh-invest-viben-page-tag">{row.tag}</span>
          )}
        </span>
        {meta === undefined ? null : (
          <span className="dsh-invest-viben-page-reason" title={meta}>{meta}</span>
        )}
      </span>
      <span className={`dsh-invest-viben-page-pct is-${pct.tone}`}>{pct.text}</span>
    </li>
  );
}

/** 整页骨架。 */
function PageSkeleton({ label }: { readonly label: string }): ReactElement {
  return (
    <div className="dsh-invest-viben-skeleton-list" role="status" aria-label={label}>
      <span className="dsh-invest-viben-sr">{label}</span>
      {[0, 1, 2, 3, 4, 5].map((key) => (
        <div className="dsh-invest-viben-page-skel" key={key}>
          <span className="dsh-invest-viben-trending-skel is-rank" />
          <span className="dsh-invest-viben-trending-skel is-name" />
          <span className="dsh-invest-viben-trending-skel is-pct" />
        </div>
      ))}
    </div>
  );
}

/** 页面正文（按状态分派）。 */
function PageBody(props: {
  readonly state: Loaded<HotRow>;
  readonly retry: () => void;
  readonly t: Translate;
}): ReactElement {
  const { state, t } = props;
  if (state.status === 'loading') return <PageSkeleton label={t('trending.loading')} />;
  if (state.status === 'error') {
    return (
      <div className="dsh-invest-viben-page-state">
        <span title={state.message}>{t('trending.unavailable')}</span>
        <button type="button" className="dsh-invest-viben-trending-retry" onClick={props.retry}>
          <RefreshCw size={13} aria-hidden="true" />
          {t('trending.retry')}
        </button>
      </div>
    );
  }
  if (state.rows.length === 0) {
    return <div className="dsh-invest-viben-page-state"><span>{t('trending.empty')}</span></div>;
  }
  return (
    <ol className="dsh-invest-viben-page-list">
      {state.rows.map((row) => (
        <HotPageRow key={`${row.rank}-${row.ticker}`} row={row} t={t} />
      ))}
    </ol>
  );
}

/**
 * 造「同花顺热榜」整页。
 * @param deps - 数据面与语言面。
 * @returns 页面组件（`pages.register({ kind: 'viben:hot', component })`）。
 */
export function makeHotPage(deps: HotPageDeps): (props: PageRenderProps<HotPageParams>) => ReactElement {
  return function HotPage({ params, back }: PageRenderProps<HotPageParams>): ReactElement {
    const t = boundTranslate(useLocaleFace(deps.localeSource));
    const limit = params.limit ?? PAGE_HOT_LIMIT;
    const hot = useDatasetRows({
      data: deps.data,
      dataset: TRENDING_HOT_DATASET,
      params: { limit, period: 'day' },
      active: true,
      parse: parseHot,
    });
    return (
      <div className="dsh-invest-viben-page" data-testid="hot-page">
        <header className="dsh-invest-viben-page-head">
          <button
            type="button"
            className="dsh-invest-viben-page-back"
            onClick={back}
            aria-label={t('trending.back')}
            title={t('trending.back')}
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
          <div className="dsh-invest-viben-page-heading">
            <h2 className="dsh-invest-viben-page-title">{t('trending.hotPage.title')}</h2>
            <p className="dsh-invest-viben-page-sub">{t('trending.hotPage.subtitle')}</p>
          </div>
        </header>
        <div className="dsh-invest-viben-page-body">
          <PageBody state={hot.state} retry={hot.retry} t={t} />
        </div>
      </div>
    );
  };
}
