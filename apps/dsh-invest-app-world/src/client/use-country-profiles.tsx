/**
 * 国家档案的按需读取：选中国家、悬停国家与对比国家共用 `worldbank:indicator` 的
 * 12 条指标批量读（国家 × 指标 ≤ 12）。每个国家一个探针组件，自己没有界面。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { PROFILE_METRIC_IDS } from '../shared/metrics.ts';
import type { IndicatorPayload, IndicatorReading, SeriesPoint } from '../shared/contracts.ts';
import { useDataset, type DatasetErrorView } from './use-dataset.ts';

export interface CountryProfileView {
  readonly status: 'loading' | 'ready' | 'empty' | 'error';
  readonly readings: ReadonlyMap<string, IndicatorReading>;
  readonly stale: boolean;
  readonly error?: DatasetErrorView;
  readonly retry?: () => void;
}

const EMPTY_READINGS: ReadonlyMap<string, IndicatorReading> = new Map();

/** 一次国家档案读请求的参数。 */
export function profileParamsOf(countryId: string): Record<string, unknown> {
  return {
    indicator: PROFILE_METRIC_IDS.join(';'),
    country: countryId,
    source: '2',
    frequency: 'year',
    limit: 30,
  };
}

/** 最近一个点。 */
export function latestPointOf(reading: IndicatorReading | undefined): SeriesPoint | undefined {
  return reading?.points[reading.points.length - 1];
}

/** 上一期点。 */
export function previousPointOf(reading: IndicatorReading | undefined): SeriesPoint | undefined {
  const points = reading?.points;
  return points === undefined ? undefined : points[points.length - 2];
}

interface ProbeProps {
  readonly data: InvestDataApi;
  readonly countryId: string;
  readonly onUpdate: (countryId: string, view: CountryProfileView) => void;
  readonly active: boolean;
}

function CountryProfileProbe({ data, countryId, onUpdate, active }: ProbeProps) {
  const view = useDataset<IndicatorPayload>(data, 'worldbank:indicator', profileParamsOf(countryId), { active, timeoutMs: 30_000 });
  const readings = useMemo(() => {
    const map = new Map<string, IndicatorReading>();
    for (const reading of view.value?.readings ?? []) {
      if (reading.indicator.id !== '') map.set(reading.indicator.id, reading);
    }
    return map;
  }, [view.value]);
  const state = useMemo<CountryProfileView>(() => ({
    status: view.status,
    readings: readings.size === 0 && view.status === 'ready' ? EMPTY_READINGS : readings,
    stale: view.stale,
    ...(view.error === undefined ? {} : { error: view.error }),
    retry: view.retry,
  }), [view.status, view.stale, view.error, view.retry, readings]);
  useEffect(() => {
    onUpdate(countryId, state);
  }, [countryId, state, onUpdate]);
  return null;
}

export interface CountryProfileStore {
  readonly viewOf: (countryId: string | null | undefined) => CountryProfileView | undefined;
  readonly probes: ReactNode;
}

/**
 * 维护一组国家的档案视图，并把探针渲染进页面。
 * @param data - 数据面。
 * @param countryIds - 需要的国家（去重）。
 * @param active - 页面是否在前台。
 */
export function useCountryProfiles(
  data: InvestDataApi,
  countryIds: readonly string[],
  active: boolean,
): CountryProfileStore {
  const [profiles, setProfiles] = useState<Record<string, CountryProfileView>>({});
  const ids = useMemo(() => [...new Set(countryIds.filter((id) => id !== ''))], [countryIds]);
  const onUpdate = useCallback((countryId: string, view: CountryProfileView) => {
    setProfiles((previous) => {
      const existing = previous[countryId];
      if (existing !== undefined
        && existing.status === view.status
        && existing.stale === view.stale
        && existing.readings === view.readings
        && existing.error?.code === view.error?.code
        && existing.error?.message === view.error?.message) {
        return previous;
      }
      return { ...previous, [countryId]: view };
    });
  }, []);
  const probes = (
    <>
      {ids.map((id) => (
        <CountryProfileProbe
          key={id}
          data={data}
          countryId={id}
          onUpdate={onUpdate}
          active={active}
        />
      ))}
    </>
  );
  return {
    viewOf: (countryId) => countryId === null || countryId === undefined ? undefined : profiles[countryId],
    probes,
  };
}
