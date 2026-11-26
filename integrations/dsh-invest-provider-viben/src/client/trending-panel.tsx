/**
 * Trending tab：同花顺人气热榜 + 东财 7×24 快讯。
 *
 * 数据全部来自其它 provider 的 dataset（`ths:hot-list` / `eastmoney:flash`），
 * Viben 只提供 tab 外壳与登录。任一 dataset 缺席时只少一块，不把整个 tab 变成空白。
 *
 * 两块是**两种不同的数据形状**，所以不画成两张同款列表：
 *  · 榜单以名次为主轴 —— 名次徽标固定在左侧，名称/代码占一列，涨跌幅右对齐；
 *    「为什么在榜上」的归因退到第二行，不再和涨跌幅抢同一行；
 *  · 快讯以时间为轴 —— 时钟固定在左侧，标题就是链接（不再每行挂一个「原文」），
 *    与标题重复的摘要不画第二遍。
 *
 * 榜单的「查看更多」压进首页的页面栈（核心 `ctx.invest.pages`）；页面栈缺席时
 * 只少这个入口，tab 本身照常完整。
 *
 * @module dsh-invest-provider-viben/client/trending-panel
 */

import { ChevronRight, RefreshCw } from 'lucide-react';
import type { ReactElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { InvestHomeTabProps } from 'dsh-invest-home/client/service';
import {
  clockOf,
  parseHot,
  parseWire,
  pctOf,
  summaryAddsInfo,
  TRENDING_HOT_DATASET,
  TRENDING_WIRE_DATASET,
  useDatasetRows,
  type HotRow,
  type Loaded,
  type WireRow,
} from './dataset-rows.ts';
import { boundTranslate, type LocaleSource, type Translate } from './i18n.ts';
import { useLocaleFace } from './hooks.ts';

/** 面板依赖。 */
export interface TrendingPanelDeps {
  readonly data: InvestDataApi;
  readonly localeSource: LocaleSource;
  /** 打开整页榜单；缺省时不画「查看更多」。 */
  readonly openMore?: () => void;
}

/** 面板里榜单显示前 N 名；整页才是全部。 */
const PANEL_HOT_LIMIT = 10;

/** 快讯在面板里的条数。 */
const PANEL_WIRE_LIMIT = 30;

/** 段头：标题 + 来源，可选的动作贴右。 */
function SectionHead(props: {
  readonly title: string;
  readonly source: string;
  readonly action?: ReactElement;
}): ReactElement {
  return (
    <div className="dsh-invest-viben-trending-head">
      <div className="dsh-invest-viben-trending-kicker">
        <h3 className="dsh-invest-viben-trending-title">{props.title}</h3>
        <span className="dsh-invest-viben-trending-source">{props.source}</span>
      </div>
      {props.action ?? null}
    </div>
  );
}

/** 一行涨跌幅（右对齐，表格数字）。 */
function PctValue({ value }: { readonly value: number | undefined }): ReactElement {
  const pct = pctOf(value);
  return <span className={`dsh-invest-viben-trending-pct is-${pct.tone}`}>{pct.text}</span>;
}

/** 榜单骨架：行高与真行一致，数据到达时列表不跳。 */
function HotSkeleton({ label }: { readonly label: string }): ReactElement {
  return (
    <div
      className="dsh-invest-viben-skeleton-list"
      role="status"
      aria-label={label}
    >
      <span className="dsh-invest-viben-sr">{label}</span>
      {[0, 1, 2, 3].map((key) => (
        <div className="dsh-invest-viben-trending-skeleton-row" key={key}>
          <span className="dsh-invest-viben-trending-skel is-rank" />
          <span className="dsh-invest-viben-trending-skel is-name" />
          <span className="dsh-invest-viben-trending-skel is-pct" />
        </div>
      ))}
    </div>
  );
}

/** 快讯骨架。 */
function WireSkeleton({ label }: { readonly label: string }): ReactElement {
  return (
    <div
      className="dsh-invest-viben-skeleton-list dsh-invest-viben-trending-wire-skeleton"
      role="status"
      aria-label={label}
    >
      <span className="dsh-invest-viben-sr">{label}</span>
      {[0, 1, 2].map((key) => (
        <div className="dsh-invest-viben-trending-wire-skel" key={key}>
          <span className="dsh-invest-viben-trending-skel is-time" />
          <span className="dsh-invest-viben-trending-skel is-title" />
        </div>
      ))}
    </div>
  );
}

/** 段内失败：一句话 + 就地重试，不清掉另一段。 */
function SectionError(props: {
  readonly label: string;
  readonly message: string;
  readonly retry: string;
  readonly onRetry: () => void;
}): ReactElement {
  return (
    <div className="dsh-invest-viben-trending-error">
      <span className="dsh-invest-viben-trending-error-text" title={props.message}>{props.label}</span>
      <button
        type="button"
        className="dsh-invest-viben-trending-retry"
        onClick={props.onRetry}
      >
        <RefreshCw size={13} aria-hidden="true" />
        {props.retry}
      </button>
    </div>
  );
}

/** 段内空态。 */
function SectionEmpty({ label }: { readonly label: string }): ReactElement {
  return <p className="dsh-invest-viben-trending-state">{label}</p>;
}

/** 一行人气榜（面板）。 */
function HotRowItem({ row }: { readonly row: HotRow }): ReactElement {
  return (
    <li className="dsh-invest-viben-trending-row">
      <span
        className="dsh-invest-viben-trending-rank"
        data-tier={row.rank <= 3 ? 'top' : undefined}
        data-first={row.rank === 1 ? 'true' : undefined}
      >
        {row.rank}
      </span>
      <span className="dsh-invest-viben-trending-identity">
        <span className="dsh-invest-viben-trending-name-line">
          <span className="dsh-invest-viben-trending-name">{row.name}</span>
          <span className="dsh-invest-viben-trending-ticker">{row.ticker}</span>
        </span>
        {row.reason === undefined ? null : (
          <span className="dsh-invest-viben-trending-reason" title={row.reason}>{row.reason}</span>
        )}
      </span>
      <PctValue value={row.changePct} />
    </li>
  );
}

/** 榜单段。 */
function HotSection(props: {
  readonly state: Loaded<HotRow>;
  readonly retry: () => void;
  readonly openMore?: () => void;
  readonly t: Translate;
}): ReactElement {
  const { state, t } = props;
  // 没有可画的行就不给「查看更多」:点开一页空的/失败的不是入口,是死路。
  const more = state.status === 'ready' && state.rows.length > 0 ? props.openMore : undefined;
  return (
    <section className="dsh-invest-viben-trending-section" data-trending-section="hot" data-testid="trending-hot">
      <SectionHead
        title={t('trending.hot')}
        source={t('trending.source.ths')}
        {...(more === undefined ? {} : {
          action: (
            <button
              type="button"
              className="dsh-invest-viben-trending-more"
              onClick={more}
              data-testid="trending-more"
            >
              {t('trending.more')}
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          ),
        })}
      />
      {state.status === 'loading' ? <HotSkeleton label={t('trending.loading')} />
        : state.status === 'error' ? (
          <SectionError
            label={t('trending.unavailable')}
            message={state.message}
            retry={t('trending.retry')}
            onRetry={props.retry}
          />
        )
          : state.rows.length === 0 ? <SectionEmpty label={t('trending.empty')} />
            : (
              <ol className="dsh-invest-viben-trending-list">
                {state.rows.map((row) => <HotRowItem key={`${row.rank}-${row.ticker}`} row={row} />)}
              </ol>
            )}
    </section>
  );
}

/** 一行快讯：标题即链接，摘要只在真的补充信息时出现。 */
function WireRowItem({ row }: { readonly row: WireRow }): ReactElement {
  const body = (
    <>
      <time className="dsh-invest-viben-trending-time" dateTime={row.time}>{clockOf(row.time)}</time>
      <span className="dsh-invest-viben-trending-wire-main">
        <span className="dsh-invest-viben-trending-wire-title">{row.title}</span>
        {summaryAddsInfo(row.title, row.summary)
          ? <span className="dsh-invest-viben-trending-wire-summary">{row.summary}</span>
          : null}
      </span>
    </>
  );
  return (
    <li className="dsh-invest-viben-trending-wire-row">
      {row.url === undefined
        ? <span className="dsh-invest-viben-trending-wire-link is-static">{body}</span>
        : (
          <a
            className="dsh-invest-viben-trending-wire-link"
            href={row.url}
            target="_blank"
            rel="noreferrer noopener"
          >
            {body}
          </a>
        )}
    </li>
  );
}

/** 快讯段。 */
function WireSection(props: {
  readonly state: Loaded<WireRow>;
  readonly retry: () => void;
  readonly t: Translate;
}): ReactElement {
  const { state, t } = props;
  return (
    <section className="dsh-invest-viben-trending-section" data-trending-section="wire" data-testid="trending-wire">
      <SectionHead title={t('trending.wire')} source={t('trending.source.eastmoney')} />
      {state.status === 'loading' ? <WireSkeleton label={t('trending.loading')} />
        : state.status === 'error' ? (
          <SectionError
            label={t('trending.unavailable')}
            message={state.message}
            retry={t('trending.retry')}
            onRetry={props.retry}
          />
        )
          : state.rows.length === 0 ? <SectionEmpty label={t('trending.empty')} />
            : (
              <ol className="dsh-invest-viben-trending-wire">
                {state.rows.map((row) => <WireRowItem key={row.id} row={row} />)}
              </ol>
            )}
    </section>
  );
}

/**
 * 造 Trending 面板。
 * @param deps - 数据面、语言面与整页入口。
 * @returns tab 组件。
 */
export function makeTrendingPanel(deps: TrendingPanelDeps): (props: InvestHomeTabProps) => ReactElement {
  return function TrendingPanel(props: InvestHomeTabProps): ReactElement {
    const t = boundTranslate(useLocaleFace(deps.localeSource));
    const hot = useDatasetRows({
      data: deps.data,
      dataset: TRENDING_HOT_DATASET,
      params: { limit: PANEL_HOT_LIMIT, period: 'day' },
      active: props.active,
      parse: parseHot,
    });
    const wire = useDatasetRows({
      data: deps.data,
      dataset: TRENDING_WIRE_DATASET,
      params: { limit: PANEL_WIRE_LIMIT },
      active: props.active,
      parse: parseWire,
    });
    return (
      <div className="dsh-invest-viben-trending" data-testid="trending">
        <HotSection
          state={hot.state}
          retry={hot.retry}
          t={t}
          {...(deps.openMore === undefined ? {} : { openMore: deps.openMore })}
        />
        <WireSection state={wire.state} retry={wire.retry} t={t} />
      </div>
    );
  };
}
