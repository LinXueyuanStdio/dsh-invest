/**
 * 四张信号名单卡：重点监控、严重异常波动、新股申购、人气榜。
 *
 * 排版与「共 N 条」那一行复用 `./list-body`；四张卡只差表格列与格式化，所以按
 * dataset id 查一份 {@link CardSpec}，卡片与详情组件各只写一遍。
 *
 * @module dsh-invest-provider-eastmoney/client/cards/signal-lists
 */

import type { ReactElement } from 'react';
import type { HomeCardDetailProps, HomeCardProps } from 'dsh-invest-home/client/service';
import {
  ANOMALY_DATASET,
  HOT_RANK_DATASET,
  IPO_DATASET,
  MONITOR_DATASET,
} from '../../shared/datasets.ts';
import {
  CardBody,
  DASH,
  formatPct,
  numberOf,
  rowsOf,
  staleBlock,
  stateBlock,
  textOf,
  toneClass,
  translator,
  type Translate,
} from './common.tsx';
import { CARD_ROWS, CountLine, DETAIL_ROWS, ListTable, type ListRow } from './list-body.tsx';

/** 一张卡的数据面。 */
interface ListSection {
  readonly countLabel: string;
  readonly count: number;
  /** 卡片顶部额外的一行（统计日/交易日）；不是所有卡都有。 */
  readonly note?: { readonly label: string; readonly value: string };
  readonly rows: readonly ListRow[];
}

/** 一张卡的规格。 */
interface CardSpec {
  readonly table: string;
  readonly headers: (t: Translate) => readonly string[];
  readonly read: (value: unknown, locale: string | undefined) => ListSection | undefined;
}

/** 收窄成「张数 + 行」，缺 count 时退回行数。 */
function listOf(value: unknown): { count: number; rows: readonly Record<string, unknown>[] } | undefined {
  const rows = rowsOf(value);
  if (rows === undefined) return undefined;
  return { rows, count: numberOf((value as { count?: unknown }).count) ?? rows.length };
}

const SPECS: Readonly<Record<string, CardSpec>> = {
  [MONITOR_DATASET]: {
    table: 'monitor',
    headers: (t) => [t('monitor.name'), t('monitor.window')],
    read: (value, locale) => {
      const list = listOf(value);
      if (list === undefined) return undefined;
      const rows: ListRow[] = [];
      for (const raw of list.rows) {
        const ticker = textOf(raw['ticker']);
        const name = textOf(raw['name']);
        const from = textOf(raw['from']);
        const to = textOf(raw['to']);
        if (ticker === undefined || name === undefined) continue;
        rows.push({
          key: `${ticker}:${from ?? ''}`,
          ticker,
          title: name,
          cells: [from === undefined || to === undefined ? DASH : `${from.slice(5)}~${to.slice(5)}`],
        });
      }
      return { countLabel: translator(locale)('monitor.count'), count: list.count, rows };
    },
  },
  [ANOMALY_DATASET]: {
    table: 'anomaly',
    headers: (t) => [t('anomaly.name'), t('anomaly.deviation'), t('anomaly.change')],
    read: (value, locale) => {
      const list = listOf(value);
      if (list === undefined) return undefined;
      const rows: ListRow[] = [];
      for (const raw of list.rows) {
        const ticker = textOf(raw['ticker']);
        const name = textOf(raw['name']);
        if (ticker === undefined || name === undefined) continue;
        const deviation = numberOf(raw['deviation']);
        const days = numberOf(raw['days']);
        const changePct = numberOf(raw['changePct']);
        const ruleText = textOf(raw['ruleText']);
        rows.push({
          key: ticker,
          ticker,
          title: name,
          ...(ruleText === undefined ? {} : { meta: ruleText }),
          cells: [
            deviation === undefined
              ? DASH
              : `${days === undefined ? '' : `${String(days)}日`}${formatPct(deviation)}`,
            changePct === undefined ? DASH : formatPct(changePct),
          ],
          tones: ['', changePct === undefined ? '' : toneClass(changePct)],
        });
      }
      const date = textOf((value as { date?: unknown }).date);
      return {
        countLabel: translator(locale)('anomaly.count'),
        count: list.count,
        ...(date === undefined ? {} : { note: { label: translator(locale)('anomaly.date'), value: date } }),
        rows,
      };
    },
  },
  [IPO_DATASET]: {
    table: 'ipo',
    headers: (t) => [t('ipo.name'), t('ipo.applyDate'), t('ipo.price')],
    read: (value, locale) => {
      const list = listOf(value);
      if (list === undefined) return undefined;
      const rows: ListRow[] = [];
      for (const raw of list.rows) {
        const ticker = textOf(raw['ticker']);
        const name = textOf(raw['name']);
        const applyDate = textOf(raw['applyDate']);
        if (ticker === undefined || name === undefined || applyDate === undefined) continue;
        const board = textOf(raw['board']);
        const issuePrice = numberOf(raw['issuePrice']);
        const winRate = numberOf(raw['winRatePct']);
        rows.push({
          key: ticker,
          ticker,
          title: name,
          ...(board === undefined && winRate === undefined
            ? {}
            : { meta: [board, winRate === undefined ? undefined : `中签率 ${winRate.toFixed(4)}%`]
              .filter((one): one is string => one !== undefined).join(' · ') }),
          cells: [applyDate.slice(5), issuePrice === undefined ? DASH : issuePrice.toFixed(2)],
        });
      }
      return { countLabel: translator(locale)('ipo.count'), count: list.count, rows };
    },
  },
  [HOT_RANK_DATASET]: {
    table: 'hot-rank',
    headers: (t) => [t('hotRank.name'), t('hotRank.rank'), t('hotRank.change')],
    read: (value, locale) => {
      const list = listOf(value);
      if (list === undefined) return undefined;
      const rows: ListRow[] = [];
      for (const raw of list.rows) {
        const ticker = textOf(raw['ticker']);
        const rank = numberOf(raw['rank']);
        if (ticker === undefined || rank === undefined) continue;
        const name = textOf(raw['name']);
        const rankChange = numberOf(raw['rankChange']);
        const changePct = numberOf(raw['changePct']);
        rows.push({
          key: ticker,
          ticker,
          title: name ?? ticker,
          cells: [
            rankChange === undefined ? DASH : rankChange > 0 ? `+${String(rankChange)}` : String(rankChange),
            changePct === undefined ? DASH : formatPct(changePct),
          ],
          tones: [rankChange === undefined ? '' : toneClass(rankChange),
            changePct === undefined ? '' : toneClass(changePct)],
        });
      }
      // 补全失败时行里没有名称，卡片照画排名（`enriched` 不进界面）。
      return { countLabel: translator(locale)('hotRank.count'), count: list.count, rows };
    },
  },
};

/** 卡与详情共用的主体。 */
function SignalBody(props: {
  readonly id: string;
  readonly locale?: string;
  readonly data: HomeCardProps['data'];
  readonly limit: number;
  readonly headers?: readonly string[];
  readonly detail: boolean;
  openInstrument(instrumentId: string, template?: string, name?: string): void;
}): ReactElement {
  const spec = SPECS[props.id];
  const t = translator(props.locale);
  if (spec === undefined) return stateBlock(t, 'state.empty');
  return (
    <CardBody
      locale={props.locale}
      data={props.data}
      ready={(value, stale) => {
        const section = spec.read(value, props.locale);
        if (section === undefined || section.rows.length === 0) return stateBlock(t, 'state.empty');
        return (
          <>
            {props.detail ? staleBlock(t, stale) : null}
            {section.note === undefined ? null : (
              <div className="dsh-invest-eastmoney-count">
                <span className="dsh-invest-eastmoney-count-label">{section.note.label}</span>
                <span className="dsh-invest-eastmoney-count-value">{section.note.value}</span>
              </div>
            )}
            <CountLine t={t} label={section.countLabel} count={section.count} />
            <ListTable
              rows={section.rows.slice(0, props.limit)}
              table={spec.table}
              {...(props.headers === undefined ? {} : { headers: props.headers })}
              openInstrument={props.openInstrument}
            />
          </>
        );
      }}
    />
  );
}

/** 卡片。 */
export function SignalCard(props: HomeCardProps): ReactElement {
  return (
    <SignalBody id={props.id} locale={props.locale} data={props.data} limit={CARD_ROWS} detail={false}
      openInstrument={props.openInstrument} />
  );
}

/** 详情（同 id，画满并带表头）。 */
export function SignalDetail(props: HomeCardDetailProps): ReactElement {
  const spec = SPECS[props.card.id];
  const t = translator(props.locale);
  return (
    <SignalBody id={props.card.id} locale={props.locale} data={props.data} limit={DETAIL_ROWS} detail={true}
      {...(spec === undefined ? {} : { headers: spec.headers(t) })}
      openInstrument={props.openInstrument} />
  );
}
