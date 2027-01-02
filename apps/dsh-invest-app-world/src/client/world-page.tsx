/**
 * 「世界」页：数据订阅、状态编排与三块界面的组合。
 *
 * 数据来自 `world:countries`、`world:sources`、`world:snapshot`、
 * `world:indicator`、`world:indicators`（搜索）与 `world:boundaries`。
 * 页面不 fetch，也不自己缓存；手动重试由核心刷新。
 */
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  ChartCandlestick,
  Compass,
  Maximize2,
  Minimize2,
  Pause,
  Play,
} from 'lucide-react';
import type { InvestDataApi, LocaleId } from 'dsh-invest/client/service';
import type {
  CountriesPayload,
  IndicatorPayload,
  NaturalEarthCountriesPayload,
  SnapshotPayload,
  SourcesPayload,
  WorldFocus,
} from '../shared/contracts.ts';
import {
  WORLD_LENSES,
  WORLD_PULSE_IDS,
  curatedMetricOf,
  type CuratedMetric,
  type WorldLensId,
} from '../shared/metrics.ts';
import type { Translate } from './i18n.ts';
import {
  applyFocusToPrefs,
  loadWorldPrefs,
  saveWorldPrefs,
  type PrefsStorage,
  type WorldPrefs,
  type WorldMode,
} from './prefs.ts';
import { useDataset } from './use-dataset.ts';
import { snapshotParams, warmDataset } from './prewarm.ts';
import { useCountryProfiles, type CountryProfileView } from './use-country-profiles.tsx';
import {
  buildSnapshotModel,
  type SnapshotModel,
} from './snapshot-model.ts';
import { effectiveMetricOf } from './effective-metric.ts';
import {
  countryNameOf,
  focusPointOf,
  localizedRef,
  resolveCountryInput,
} from './country-utils.ts';
import { useQuoteColors, type QuoteColorSource } from 'dsh-invest-ui-primitives/quote-colors';
import { useDebounced, useReducedMotion } from './hooks.ts';
import {
  formatMetricValue,
  formatSignedPercent,
  formatSignedValue,
  yearLabel,
} from './format.ts';
import { GlobeStage } from './components/globe-stage.tsx';
import { WorldToolbar } from './components/world-toolbar.tsx';
import { WorldMarkets } from './components/world-markets.tsx';
import { useMarkets, type MarketKind, type MarketQuote } from './markets.ts';
import { WorldPanel, type Panel } from './components/world-panel.tsx';
import { WorldTable } from './components/world-table.tsx';
import { WorldPulse } from './components/world-pulse.tsx';
import { WorldOverview } from './components/world-overview.tsx';
import { CountryDossier } from './components/country-dossier.tsx';
import { ComparePanel } from './components/compare-panel.tsx';
import { CountrySearch } from './components/country-search.tsx';
import { AiPrompts, type AiPrompt } from './components/ai-prompts.tsx';
import type { CenterRequest } from './components/globe-canvas.tsx';
import { WorldTourCard } from './components/world-tour.tsx';
import { moveTour, startTour, WORLD_TOUR_SCENES, type WorldTourMode } from './tour.ts';

const PULSE_PARAMS = {
  country: 'WLD',
  indicator: WORLD_PULSE_IDS.join(';'),
  source: '2',
  frequency: 'year',
  limit: 25,
};

const PROMPT_FACTS = [
  'NY.GDP.PCAP.PP.CD',
  'SP.DYN.LE00.IN',
  'SE.SEC.ENRR',
  'IT.NET.USER.ZS',
  'EG.ELC.ACCS.ZS',
  'EN.GHG.CO2.PC.CE.AR5',
  'SH.DYN.MORT',
] as const;

/** 把本地偏好与 AI / 页面栈带来的聚焦合并，页面只读一次。 */
function initialPrefsOf(storage: PrefsStorage | undefined, focus: WorldFocus | undefined): WorldPrefs {
  return applyFocusToPrefs(loadWorldPrefs(storage), focus);
}

function scenePrefs(prefs: WorldPrefs, scene: typeof WORLD_TOUR_SCENES[number]): WorldPrefs {
  return {
    ...prefs, indicator: scene.indicator, lens: scene.lens, mode: scene.mode,
    year: null, selectedCountry: scene.country,
  };
}

function promptFactsOf(
  profile: CountryProfileView | undefined,
  locale: LocaleId,
): string {
  if (profile === undefined) return '';
  const facts: string[] = [];
  for (const id of PROMPT_FACTS) {
    const metric = curatedMetricOf(id);
    const reading = profile.readings.get(id);
    const point = reading?.points[reading.points.length - 1];
    if (metric === undefined || point === undefined) continue;
    facts.push(`${metric.name[locale]} ${formatMetricValue(point.value, metric.unit, locale)}（${yearLabel(point.date)}）`);
  }
  return facts.join(locale === 'zh' ? '；' : '; ');
}

function countryPromptOf(input: {
  readonly locale: LocaleId;
  readonly countryName: string;
  readonly metric: CuratedMetric;
  readonly row: SnapshotPayload['rows'][number] | undefined;
  readonly rank: number | undefined;
  readonly total: number | undefined;
  readonly inferredFacts: string;
  readonly income: string;
  readonly region: string;
  readonly mode: WorldMode;
  readonly year: string | null;
}): string {
  const { locale, countryName, metric, row, rank, total, inferredFacts, income, region, mode, year } = input;
  if (locale === 'zh') {
    return [
      `请分析${countryName}的「${metric.name.zh}」。`,
      row === undefined
        ? '当前界面在这个指标上没有该国的观测值。'
        : `世界银行 WDI 观测为 ${formatMetricValue(row.value, metric.unit, 'zh')}（${row.date}）${rank !== undefined && total !== undefined ? `，在 ${total} 个有数据的国家 / 地区中排第 ${rank}` : ''}${row.change === null ? '' : `，较上期 ${formatSignedValue(row.change, metric.unit, 'zh')}${row.changePct === null ? '' : `（${formatSignedPercent(row.changePct, 'zh')}）`}`}。`,
      `该国收入组为${income}，位于${region}${inferredFacts === '' ? '' : `。同国画像：${inferredFacts}`}。`,
      `当前着色方式是${mode === 'change' ? '年度变化' : '指标水平'}${year === null ? '，未指定年份（各国取最新可用观测）' : `，参考年份 ${year}`}。`,
      '请用 3 条重点说明这个国家的发展状态、最明显的短板与可能的解释，区分事实、推断和数据缺口，不要编造缺失数据。',
    ].join('');
  }
  return [
    `Please analyse ${countryName}'s ${metric.name.en}. `,
    row === undefined
      ? 'The current view has no observation for this indicator. '
      : `The World Bank WDI observation is ${formatMetricValue(row.value, metric.unit, 'en')} (${row.date})${rank !== undefined && total !== undefined ? `, ranked ${rank} of ${total} countries and areas with data` : ''}${row.change === null ? '' : `, a change of ${formatSignedValue(row.change, metric.unit, 'en')}${row.changePct === null ? '' : ` (${formatSignedPercent(row.changePct, 'en')})`} from the previous period`}. `,
    `Its income group is ${income} and its region is ${region}${inferredFacts === '' ? '' : `. Related indicators: ${inferredFacts}`}. `,
    `The globe is coloured by ${mode === 'change' ? 'annual change' : 'level'}${year === null ? ', using each country’s latest available survey year' : ` for ${year}`}. `,
    'Give three key observations about development status, the most visible gaps and possible explanations. Separate facts, inference and data gaps; never invent missing values.',
  ].join('');
}

function comparePromptOf(
  locale: LocaleId,
  names: readonly string[],
  metric: CuratedMetric,
): string {
  if (locale === 'zh') {
    return `请比较${names.join('、')}在「${metric.name.zh}」上的差距，并解释这些差距与发展阶段、收入组、区域以及健康、教育、能源可及性之间的关系。请列出共用的最新可比值、各国差异最大的维度、不能直接比较的口径与年份，最后给出 3 条可继续追问的问题。不要编造数字。`;
  }
  return `Compare ${names.join(', ')} on ${metric.name.en}, and explain how the gaps relate to development stage, income group, region, health, education and energy access. State the latest comparable values, the dimensions with the widest gaps and any year or definition limits. End with three follow-up questions. Do not invent numbers.`;
}

function worldPromptOf(
  locale: LocaleId,
  metric: CuratedMetric,
  model: SnapshotModel | null,
  year: string | null,
): string {
  const top = model?.top[0];
  const bottom = model?.bottom[0];
  if (locale === 'zh') {
    return `请解读「${metric.name.zh}」当前的世界分布${year === null ? '（各国最新可用观测）' : `（${year} 年）`}：中位数 ${model?.stats === null || model?.stats === undefined ? '未知' : formatMetricValue(model.stats.median, metric.unit, 'zh')}，有数据国家 ${model?.stats?.count ?? 0} 个${top !== undefined ? `，领先者是 ${top.name}` : ''}${bottom !== undefined ? `，末位是 ${bottom.name}` : ''}。请说明主要地理差异、可能的结构原因、不能从横截面推出的因果，以及三个值得继续查看的指标或国家。不要编造数字。`;
  }
  return `Interpret the current world distribution of ${metric.name.en}${year === null ? ' (latest available per country)' : ` for ${year}`}: median ${model?.stats === null || model?.stats === undefined ? 'unknown' : formatMetricValue(model.stats.median, metric.unit, 'en')}, ${model?.stats?.count ?? 0} countries with data${top === undefined ? '' : `, led by ${top.name}`}${bottom === undefined ? '' : ` and trailing ${bottom.name}`}. Explain the main geographic patterns, plausible structural drivers, what a cross-section cannot establish about causality, and three indicators or countries worth checking next. Do not invent numbers.`;
}

export interface WorldPageProps {
  readonly data: InvestDataApi;
  readonly colorScheme?: QuoteColorSource;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly storage?: PrefsStorage;
  readonly initialFocus?: WorldFocus;
  readonly askAi?: (prompt: string) => boolean;
  /** 从页面栈打开时，页面自己画返回；一级导航没有这一层。 */
  readonly onCloseStack?: () => void;
  /** 页面默认自动播放数据；关闭后仍可由标题栏的「自动播放」重新开始。 */
  readonly autoTour?: boolean;
}

/**
 * 世界页本体。所有地图交互与侧栏都从这里的状态派生。
 */
export function WorldPage({
  data,
  colorScheme,
  t,
  locale,
  storage,
  initialFocus,
  askAi,
  onCloseStack,
  autoTour = true,
}: WorldPageProps) {
  const reducedMotion = useReducedMotion();
  const playOnOpen = initialFocus === undefined && autoTour && !reducedMotion;
  const [prefs, setPrefs] = useState<WorldPrefs>(() => {
    const saved = initialPrefsOf(storage, initialFocus);
    return playOnOpen ? scenePrefs(saved, WORLD_TOUR_SCENES[0]!) : saved;
  });
  const [metricHint, setMetricHint] = useState<{ readonly id: string; readonly name: string } | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [centerOn, setCenterOn] = useState<CenterRequest | null>(null);
  const [latestYearSeen, setLatestYearSeen] = useState<number | undefined>(undefined);
  const [sidePanel, setSidePanel] = useState<Panel | null>(null);
  const [tableHoverId, setTableHoverId] = useState<string | null>(null);
  const [activePicker, setActivePicker] = useState<'lens' | 'metric' | null>(null);
  const tableOpen = sidePanel === 'table';
  const [isFullscreen, setIsFullscreen] = useState(false);
  const centerSeq = useRef(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hudRef = useRef<HTMLDivElement | null>(null);
  const initialFocusCentered = useRef(false);
  const deckId = useId();
  const colors = useQuoteColors(colorScheme, globalThis.document?.documentElement);
  const [tourMode, setTourMode] = useState<WorldTourMode>(playOnOpen ? 'playing' : 'off');
  const tourTouch = useRef<number | undefined>(undefined);
  const [tour, setTour] = useState(() => startTour());
  const tourActive = tourMode !== 'off';
  const tourScene = tour.current;
  const tourMarket = tourActive && 'market' in tourScene ? tourScene : undefined;
  const [marketKind, setMarketKind] = useState<MarketKind>('indices');
  const [marketSpin, setMarketSpin] = useState(false);
  const [marketId, setMarketId] = useState<string | undefined>();
  const books = useMarkets(data, locale, tourActive || sidePanel === 'markets');
  const market = tourMarket ? books[tourMarket.market] : sidePanel === 'markets' ? books[marketKind] : undefined;
  const quote = market?.rows.find(row => row.id === (tourMarket?.quote ?? marketId))
    ?? market?.rows.find(row => row.country !== null);
  const [tourCardHover, setTourCardHover] = useState(false);
  // 指针扫过几十个国家时不要每个都发一条 12 指标的档案读；停稳 350ms 再取。
  const deferredHoveredId = useDebounced(hoveredId, 350);
  const deferredTableHoverId = useDebounced(tableHoverId, 350);

  useEffect(() => {
    saveWorldPrefs(prefs, storage);
  }, [prefs, storage]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const hud = hudRef.current;
    if (root === null || hud === null) return undefined;
    const write = () => {
      root.style.setProperty('--world-hud-height', `${hud.getBoundingClientRect().height}px`);
    };
    write();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(write);
    observer.observe(hud);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onChange = (): void => { setIsFullscreen(document.fullscreenElement === rootRef.current); };
    document.addEventListener('fullscreenchange', onChange);
    return () => { document.removeEventListener('fullscreenchange', onChange); };
  }, []);

  const countriesState = useDataset<CountriesPayload>(data, 'world:countries', {}, { timeoutMs: 25_000 });
  const shapesState = useDataset<NaturalEarthCountriesPayload>(data, 'world:boundaries', {}, { timeoutMs: 25_000 });
  const sourcesState = useDataset<SourcesPayload>(data, 'world:sources', {}, { timeoutMs: 25_000 });
  const pulseState = useDataset<IndicatorPayload>(data, 'world:indicator', PULSE_PARAMS, { timeoutMs: 25_000 });

  const countries = useMemo(() => countriesState.value?.countries ?? [], [countriesState.value]);
  const shapes = useMemo(() => shapesState.value?.countries ?? [], [shapesState.value]);
  const countryById = useMemo(() => new Map(countries.map((info) => [info.id, info])), [countries]);
  const shapeById = useMemo(() => new Map(shapes.map((shape) => [shape.id, shape])), [shapes]);
  const usableCountries = useMemo(() => countries.filter((info) => !info.aggregate), [countries]);
  const countriesReady = usableCountries.length > 0;
  const allowedIds = useMemo(() => new Set(usableCountries.map((info) => info.id)), [usableCountries]);

  const selectedId = useMemo(() => {
    if (prefs.selectedCountry === null) return null;
    if (countryById.has(prefs.selectedCountry)) {
      return countryById.get(prefs.selectedCountry)?.aggregate === true ? null : prefs.selectedCountry;
    }
    return resolveCountryInput(prefs.selectedCountry, usableCountries, shapeById) ?? null;
  }, [prefs.selectedCountry, countryById, usableCountries, shapeById]);
  const compareIds = useMemo(() => {
    const out: string[] = [];
    for (const value of prefs.compare) {
      const id = countryById.has(value)
        ? (countryById.get(value)?.aggregate === true ? undefined : value)
        : resolveCountryInput(value, usableCountries, shapeById);
      if (id !== undefined && !out.includes(id)) out.push(id);
      if (out.length >= 3) break;
    }
    return out;
  }, [prefs.compare, countryById, usableCountries, shapeById]);
  const selectedInfo = selectedId === null ? undefined : countryById.get(selectedId);
  const selectedShape = selectedId === null ? undefined : shapeById.get(selectedId);
  const selectedCurated = curatedMetricOf(prefs.indicator);

  const snapshotState = useDataset<SnapshotPayload>(
    data, 'world:snapshot', snapshotParams(prefs.indicator, prefs.year), { timeoutMs: 30_000 },
  );
  const currentSnapshot = snapshotState.value;
  const officialName = currentSnapshot?.indicator.name
    ?? (metricHint?.id === prefs.indicator ? metricHint.name : undefined);
  const effectiveMetric = useMemo<CuratedMetric>(() => effectiveMetricOf(
    prefs.indicator,
    officialName,
    currentSnapshot?.rows ?? [],
    prefs.lens,
  ), [prefs.indicator, officialName, currentSnapshot, prefs.lens]);
  const model = useMemo<SnapshotModel | null>(() => {
    if (currentSnapshot === undefined || !countriesReady) return null;
    return buildSnapshotModel(currentSnapshot.rows, effectiveMetric, allowedIds);
  }, [currentSnapshot, countriesReady, effectiveMetric, allowedIds]);
  // 国界本身有 ISO3，可先着色。国家目录到齐后才发布包含小型经济体、剔除聚合区的全球排名。
  const globeModel = useMemo(() => {
    if (model || !currentSnapshot || !shapes.length) return model;
    return buildSnapshotModel(currentSnapshot.rows, effectiveMetric, new Set(shapeById.keys()));
  }, [model, currentSnapshot, effectiveMetric, shapes, shapeById]);
  const catalogPending = currentSnapshot !== undefined && !countriesReady;
  const catalogFailed = catalogPending && countriesState.status !== 'loading';
  const panelState = catalogPending ? {
    ...countriesState, status: catalogFailed ? 'error' as const : 'loading' as const,
    error: catalogFailed ? { code: 'catalog', message: t('globe.catalogError') } : undefined,
  } : snapshotState;
  const panelSnapshot = model === null ? undefined : currentSnapshot;
  const lensId = selectedCurated?.lens ?? prefs.lens;
  const lensMetrics = useMemo(
    () => WORLD_LENSES.find((lens) => lens.id === lensId)?.metrics ?? [],
    [lensId],
  );

  const profileIds = useMemo(() => {
    const ids = [selectedId, deferredHoveredId, deferredTableHoverId, ...compareIds].filter((id): id is string => id !== null && id !== undefined);
    return [...new Set(ids)];
  }, [selectedId, deferredHoveredId, deferredTableHoverId, compareIds]);
  const profileStore = useCountryProfiles(data, profileIds, !market);
  const selectedProfile = profileStore.viewOf(selectedId);

  const wdiSource = sourcesState.value?.sources.find((one) => one.id === '2');
  const lastUpdated = currentSnapshot?.lastUpdated ?? wdiSource?.lastUpdated ?? null;

  useEffect(() => {
    const rows = snapshotState.value?.rows ?? [];
    if (rows.length === 0) return;
    const newest = Math.max(...rows.map((row) => Number(row.date)).filter(Number.isFinite));
    if (!Number.isFinite(newest) || newest <= 0) return;
    setLatestYearSeen((previous) => previous === undefined || newest > previous ? newest : previous);
  }, [snapshotState.value]);

  const patchPrefs = useCallback((patch: Partial<WorldPrefs>) => {
    setPrefs((previous) => ({ ...previous, ...patch }));
  }, []);
  const stopTour = useCallback(() => { setTourMode('off'); }, []);
  const dismissPanels = useCallback(() => {
    setSidePanel(null);
    setActivePicker(null);
    setTableHoverId(null);
  }, []);
  const openDeck = useCallback(() => {
    stopTour();
    setActivePicker(null);
    setTableHoverId(null);
    setSidePanel('data');
  }, [stopTour]);
  const openTable = useCallback(() => {
    stopTour();
    setActivePicker(null);
    setTableHoverId(null);
    setSidePanel('table');
  }, [stopTour]);
  const openMarkets = (kind: MarketKind, id?: string) => {
    stopTour();
    setActivePicker(null);
    setTableHoverId(null);
    setHoveredId(null);
    setMarketKind(kind);
    setMarketId(id);
    setSidePanel('markets');
  };
  const changePicker = useCallback((next: 'lens' | 'metric' | null) => {
    setActivePicker(next);
    if (next !== null) {
      setSidePanel(null);
      setTableHoverId(null);
    }
  }, []);

  useEffect(() => {
    if (sidePanel === null) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      dismissPanels();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('keydown', onKeyDown); };
  }, [sidePanel, dismissPanels]);

  const selectMetric = useCallback((id: string, name?: string) => {
    stopTour();
    const curated = curatedMetricOf(id);
    setPrefs((previous) => ({
      ...previous,
      indicator: id,
      ...(curated === undefined ? {} : { lens: curated.lens }),
    }));
    const hintName = name ?? curated?.name.en;
    setMetricHint(hintName === undefined ? null : { id, name: hintName });
    setHoveredId(null);
  }, [stopTour]);
  const selectLens = useCallback((id: WorldLensId) => {
    stopTour();
    const first = WORLD_LENSES.find((lens) => lens.id === id)?.metrics[0];
    if (first === undefined) return;
    setPrefs((previous) => ({ ...previous, lens: id, indicator: first.id }));
    setMetricHint(null);
    setHoveredId(null);
  }, [stopTour]);

  const centerCountry = useCallback((id: string) => {
    const info = countryById.get(id);
    const shape = shapeById.get(id);
    const point = focusPointOf(info, shape);
    if (point === undefined) return;
    centerSeq.current += 1;
    setCenterOn({ ...point, seq: centerSeq.current });
  }, [countryById, shapeById]);
  const previewTableRow = useCallback((id: string | null) => {
    setTableHoverId(id);
    if (id !== null) centerCountry(id);
  }, [centerCountry]);

  useEffect(() => {
    if (sidePanel === 'table') return;
    setTableHoverId(null);
  }, [sidePanel]);

  const selectCountry = useCallback((id: string | null, center = true) => {
    stopTour();
    if (id === null) {
      patchPrefs({ selectedCountry: null });
      setHoveredId(null);
      return;
    }
    const info = countryById.get(id);
    if (info === undefined || info.aggregate) return;
    patchPrefs({ selectedCountry: id });
    openDeck();
    if (center) {
      centerCountry(id);
    }
  }, [countryById, centerCountry, openDeck, patchPrefs, stopTour]);

  const toggleCompare = useCallback(() => {
    stopTour();
    if (selectedId === null) return;
    setPrefs((previous) => {
      if (compareIds.includes(selectedId)) {
        return { ...previous, compare: compareIds.filter((id) => id !== selectedId) };
      }
      if (compareIds.length >= 3) return previous;
      return { ...previous, compare: [...compareIds, selectedId] };
    });
  }, [compareIds, selectedId, stopTour]);
  const removeCompare = useCallback((id: string) => {
    stopTour();
    setPrefs((previous) => ({ ...previous, compare: compareIds.filter((one) => one !== id) }));
  }, [compareIds, stopTour]);
  const clearCompare = useCallback(() => {
    stopTour();
    setPrefs((previous) => ({ ...previous, compare: [] }));
  }, [stopTour]);

  useEffect(() => {
    if (initialFocusCentered.current || initialFocus?.country === undefined) return;
    if (!countriesReady || shapesState.value === undefined) return;
    initialFocusCentered.current = true;
    const id = resolveCountryInput(initialFocus.country, usableCountries, shapeById);
    if (id !== undefined) {
      centerCountry(id);
      openDeck();
    }
  }, [initialFocus, countriesReady, shapesState.value, usableCountries, shapeById, centerCountry, openDeck]);

  const tourReady = 'market' in tourScene
    ? Boolean(quote) || !books[tourScene.market].loading
    : prefs.indicator === tourScene.indicator && panelState.status !== 'loading';
  const tourHeld = tourCardHover;
  const nextScene = tour.upcoming[0];
  useEffect(() => {
    if (!tourReady || tourMode !== 'playing' || !nextScene || 'market' in nextScene) return;
    return warmDataset(data, 'world:snapshot', snapshotParams(nextScene.indicator), 400);
  }, [data, tourMode, tourReady, nextScene]);

  useEffect(() => {
    if (!tourActive || 'market' in tourScene) return;
    setPrefs(previous => scenePrefs(previous, tourScene));
    setMetricHint(null);
    setHoveredId(null);
    if (tourScene.country !== null) centerCountry(tourScene.country);
  }, [tourActive, tourScene, centerCountry]);

  const centerMarket = useCallback((country?: string | null, anchor?: MarketQuote['anchor']) => {
    if (anchor) setCenterOn({ lon: anchor.lon, lat: anchor.lat, seq: ++centerSeq.current });
    else if (country) centerCountry(country);
  }, [centerCountry]);
  useEffect(() => {
    centerMarket(quote?.country, quote?.anchor);
  }, [quote?.country, quote?.anchor, centerMarket]);

  const selectQuote = (row: MarketQuote) => {
    if (quote?.country === row.country) centerMarket(row.country, row.anchor);
    setMarketId(row.id);
  };

  useEffect(() => {
    if (!reducedMotion) return;
    setTourMode((mode) => mode === 'playing' ? 'paused' : mode);
  }, [reducedMotion]);

  useEffect(() => {
    if (!tourActive) setTourCardHover(false);
  }, [tourActive]);

  const randomCountry = useCallback(() => {
    const pool = usableCountries.filter((info) => info.id !== selectedId && (model === null || model.byId.has(info.id)));
    const fallback = usableCountries.filter((info) => info.id !== selectedId);
    const list = pool.length > 0 ? pool : fallback;
    if (list.length === 0) return;
    const pick = list[Math.floor(Math.random() * list.length)];
    if (pick !== undefined) selectCountry(pick.id, true);
  }, [usableCountries, selectedId, model, selectCountry]);

  const countryName = selectedInfo === undefined
    ? ''
    : countryNameOf(selectedInfo, selectedShape, locale);
  const countryNameOfId = useCallback((id: string): string => {
    const info = countryById.get(id);
    const shape = shapeById.get(id);
    return countryNameOf(info, shape, locale) || model?.byId.get(id)?.name || id;
  }, [countryById, shapeById, locale, model]);
  const selectedRow = selectedId === null
    ? undefined
    : currentSnapshot?.rows.find((row) => row.id === selectedId);
  const selectedRank = selectedId === null ? undefined : model?.ranks.get(selectedId);

  const aiPrompts = useMemo<readonly AiPrompt[]>(() => {
    if (selectedInfo === undefined) {
      return [{
        id: 'world',
        label: t('country.aiWorld'),
        prompt: worldPromptOf(locale, effectiveMetric, model, prefs.year),
      }];
    }
    const prompts: AiPrompt[] = [{
      id: 'country',
      label: t('country.aiCountry'),
      prompt: countryPromptOf({
        locale,
        countryName,
        metric: effectiveMetric,
        row: selectedRow,
        rank: selectedRank,
        total: model?.stats?.count,
        inferredFacts: promptFactsOf(selectedProfile, locale),
        income: localizedRef('income', selectedInfo.incomeLevel, locale, t),
        region: localizedRef('region', selectedInfo.region, locale, t),
        mode: prefs.mode,
        year: prefs.year,
      }),
    }];
    if (compareIds.length >= 2) {
      const names = compareIds.map((id) => {
        const info = countryById.get(id);
        const shape = shapeById.get(id);
        return countryNameOf(info, shape, locale) || id;
      });
      prompts.push({
        id: 'compare',
        label: t('country.aiCompare'),
        prompt: comparePromptOf(locale, names, effectiveMetric),
      });
    }
    return prompts;
  }, [
    selectedInfo, selectedRow, selectedRank, effectiveMetric, model, prefs.year, prefs.mode,
    selectedProfile, compareIds, countryById, shapeById, countryName, locale, t,
  ]);

  const toggleTour = useCallback(() => {
    if (tourMode === 'off') {
      dismissPanels();
      setTour(startTour());
      setHoveredId(null);
      setTourMode('playing');
      return;
    }
    setTourMode(tourMode === 'playing' ? 'paused' : 'playing');
  }, [dismissPanels, tourMode]);
  const tourMove = (delta: -1 | 1) => {
    const markets = Object.values(books).flatMap(book => book.rows.flatMap(row =>
      row.country && !row.stale && (row.anchor || shapeById.has(row.country))
        ? [{ id: `${book.kind}-${row.id}`, market: book.kind, quote: row.id, country: row.country }] : []));
    setTour(moveTour(tour, delta, markets));
  };
  const tourOpenData = () => {
    if (tourMarket) openMarkets(tourMarket.market, tourMarket.quote);
    else openDeck();
  };
  const toggleFullscreen = useCallback(() => {
    const root = rootRef.current;
    if (root === null) return;
    if (document.fullscreenElement === root) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (typeof root.requestFullscreen !== 'function') return;
    void root.requestFullscreen().catch(() => undefined);
  }, []);
  const canFullscreen = typeof document !== 'undefined'
    && typeof document.documentElement.requestFullscreen === 'function';
  const onModeChange = useCallback((mode: WorldMode) => { stopTour(); patchPrefs({ mode }); }, [patchPrefs, stopTour]);
  const onYearChange = useCallback((year: string | null) => { stopTour(); patchPrefs({ year }); }, [patchPrefs, stopTour]);
  const latestYear = latestYearSeen ?? 0;
  const tourProgressKey = `${tour.step}:${tourReady ? 'ready' : 'loading'}`;

  return (
    <div
      ref={rootRef}
      className="dsh-invest-world-root"
      data-testid="world-page"
      data-indicator={market ? quote?.id ?? '' : prefs.indicator}
      data-mode={market ? 'change' : prefs.mode}
      data-selected-country={market ? quote?.country ?? '' : selectedId ?? ''}
      data-market={market?.kind ?? ''}
      data-world-overview-error={(catalogPending ? countriesState : snapshotState).error?.code}
      data-world-pulse-error={pulseState.error?.code}
      data-panel-kind={sidePanel ?? ''}
      data-preview-country={tableHoverId ?? ''}
      data-color-scheme={colors.scheme}
      style={{
        '--world-up': colors.up,
        '--world-down': colors.down,
      } as CSSProperties}
      data-deck-open={sidePanel !== null}
      data-fullscreen={isFullscreen}
      data-tour-active={tourActive}
      data-tour-mode={tourMode}
    >
      {profileStore.probes}
      <div ref={hudRef} className="dsh-invest-world-hud">
        {onCloseStack === undefined ? null : (
          <div className="dsh-invest-world-stackbar">
            <button type="button" className="dsh-invest-world-stack-back" onClick={onCloseStack}>
              <ArrowLeft size={14} aria-hidden="true" />{t('country.return')}
            </button>
            <span className="dsh-invest-world-stack-crumb">{t('nav.title')}</span>
          </div>
        )}
        <h1 className="dsh-invest-world-sr-only">{t('nav.title')}</h1>
        <header className="dsh-invest-world-header">
          <div className="dsh-invest-world-header-tools">
            <div className="dsh-invest-world-header-input">
              <CountrySearch
                countries={usableCountries}
                shapes={shapeById}
                t={t}
                locale={locale}
                onSelect={(id) => { selectCountry(id, true); }}
                onInteract={stopTour}
              />
              <button
                type="button"
                className="dsh-invest-world-random"
                data-testid="world-random-country"
                disabled={usableCountries.length === 0}
                onClick={randomCountry}
                title={t('header.random')}
              >
                <Compass size={15} aria-hidden="true" />
                <span>{t('header.random')}</span>
              </button>
            </div>
            <div className="dsh-invest-world-header-actions">
              <button type="button" className="dsh-invest-world-hud-button" data-testid="world-markets-toggle"
                title={t('markets.toggle')} aria-label={t('markets.toggle')} aria-pressed={sidePanel === 'markets'}
                onClick={() => sidePanel === 'markets' ? dismissPanels() : openMarkets(market?.kind ?? marketKind, quote?.id)}>
                <ChartCandlestick size={16} aria-hidden="true" /><span>{t('header.markets')}</span>
              </button>
              <button
                type="button"
                className="dsh-invest-world-hud-button"
                data-testid="world-tour-head-toggle"
                aria-label={tourMode === 'playing' ? t('tour.pause') : tourMode === 'paused' ? t('tour.resume') : t('tour.start')}
                aria-pressed={tourMode === 'playing'}
                onClick={toggleTour}
                title={tourMode === 'playing' ? t('tour.pause') : tourMode === 'paused' ? t('tour.resume') : t('tour.start')}
              >
                {tourMode === 'playing' ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                <span>{t('tour.title')}</span>
              </button>
              <button
                type="button"
                className="dsh-invest-world-hud-button"
                data-testid="world-fullscreen-toggle"
                aria-label={isFullscreen ? t('header.exitFullscreen') : t('header.fullscreen')}
                aria-pressed={isFullscreen}
                onClick={toggleFullscreen}
                title={isFullscreen ? t('header.exitFullscreen') : t('header.fullscreen')}
                disabled={!canFullscreen}
              >
                {isFullscreen ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
                <span>{isFullscreen ? t('header.exitFullscreen') : t('header.fullscreen')}</span>
              </button>
            </div>
          </div>
        </header>
        {market ? (
          <div className="dsh-invest-world-toolbar">
            <div className="dsh-invest-world-toolbar-main" role="group" aria-label={t('markets.toggle')}>
              {(['indices', 'fx'] as const).map(kind => (
                <button type="button" key={kind} className="dsh-invest-world-hud-button dsh-invest-world-market-kind"
                  aria-pressed={market.kind === kind} data-testid={`world-kind-${kind}`}
                  onClick={() => openMarkets(kind, market.kind === kind ? quote?.id : undefined)}>
                  {t(`markets.${kind}`)}
                </button>
              ))}
              <span className="dsh-invest-world-market-unit">{t(market.kind === 'fx' ? 'markets.bp' : 'markets.pct')}</span>
            </div>
          </div>
        ) : (
          <WorldToolbar
            data={data}
            metric={effectiveMetric}
            indicatorId={prefs.indicator}
            isCustom={selectedCurated === undefined}
            lensId={lensId}
            lensMetrics={lensMetrics}
            year={prefs.year}
            latestYear={latestYear}
            mode={prefs.mode}
            t={t}
            locale={locale}
            onModeChange={onModeChange}
            onYearChange={onYearChange}
            onSelectMetric={selectMetric}
            onSelectLens={selectLens}
            onInteract={stopTour}
            activePicker={activePicker}
            onPickerChange={changePicker}
          />
        )}
      </div>

      <div className="dsh-invest-world-body">
        <GlobeStage
          market={market}
          quote={quote}
          shapesState={shapesState}
          snapshotState={snapshotState}
          snapshot={currentSnapshot}
          model={globeModel}
          catalogPending={catalogPending}
          catalogFailed={catalogFailed}
          retryCatalog={countriesState.retry}
          metric={effectiveMetric}
          mode={prefs.mode}
          colors={colors}
          selectedId={market ? quote?.country ?? null : selectedId}
          countryById={countryById}
          shapeById={shapeById}
          profileOf={profileStore.viewOf}
          centerOn={centerOn}
          autoRotate={market ? marketSpin : prefs.autoRotate && tableHoverId === null}
          reducedMotion={reducedMotion}
          showLabels={prefs.showLabels}
          t={t}
          locale={locale}
          onHoverCountry={setHoveredId}
          onSelectCountry={id => {
            const row = id && (quote?.country === id ? quote : market?.rows.find(item => item.country === id));
            if (row && market) openMarkets(market.kind, row.id);
            else selectCountry(id, false);
          }}
          onAutoRotateChange={market ? setMarketSpin : next => patchPrefs({ autoRotate: next })}
          onShowLabelsChange={(next) => { patchPrefs({ showLabels: next }); }}
          onInteract={tourMarket ? () => setTourMode('paused') : stopTour}
          sidePanelOpen={sidePanel !== null}
          tourActive={tourActive}
          deckId={deckId}
          onOpenData={openDeck}
          onOpenTable={openTable}
          previewCountryId={tableOpen ? tableHoverId : null}
        />
        {tourActive ? (
          <div
            className="dsh-invest-world-tour-wrap"
            onTouchStart={event => {
              tourTouch.current = event.touches.length === 1 ? event.touches[0]!.clientY : undefined;
            }}
            onTouchMove={event => {
              if (event.touches.length !== 1) tourTouch.current = undefined;
              if (tourTouch.current !== undefined && tourTouch.current - event.touches[0]!.clientY > 28) tourOpenData();
            }}
            onWheel={event => {
              if (!event.ctrlKey && event.deltaY > Math.max(12, Math.abs(event.deltaX))) tourOpenData();
            }}
            onPointerEnter={() => { setTourCardHover(true); }}
            onPointerLeave={() => { setTourCardHover(false); }}
          >
            <WorldTourCard
              key={tourScene.id}
              scene={tourScene}
              index={tour.step}
              canGoBack={tour.history.length > 0}
              market={market}
              quote={quote}
              playing={tourMode === 'playing'}
              held={tourHeld}
              ready={tourReady}
              onRetry={panelState.status === 'error' ? panelState.retry : undefined}
              metric={effectiveMetric}
              model={model}
              row={selectedRow}
              rank={selectedRank}
              countryName={selectedInfo === undefined ? undefined : countryName}
              profile={selectedProfile}
              locale={locale}
              t={t}
              progressKey={tourProgressKey}
              onProgressEnd={() => {
                if (tourMode === 'playing' && !tourHeld && tourReady) tourMove(1);
              }}
              nameOf={countryNameOfId}
              onPrev={() => { tourMove(-1); }}
              onNext={() => { tourMove(1); }}
              onTogglePlay={toggleTour}
              onOpenData={tourOpenData}
            />
          </div>
        ) : null}
        <WorldPanel
          id={deckId}
          panel={sidePanel}
          selectedId={market?.kind ?? selectedId}
          t={t}
          onChange={panel => {
            if (panel === 'markets') openMarkets(marketKind, marketId);
            else if (panel === 'table') openTable();
            else openDeck();
          }}
          onDismiss={dismissPanels}
        >
          {sidePanel === 'markets' && market ? (
            <WorldMarkets key={market.kind} book={market} active={quote?.id} onSelect={selectQuote} t={t} />
          ) : tableOpen ? (
            <WorldTable
              snapshot={panelSnapshot}
              model={model}
              metric={effectiveMetric}
              status={panelState.status}
              stale={panelState.stale}
              errorMessage={panelState.error?.message}
              countryById={countryById}
              shapeById={shapeById}
              activeId={tableHoverId}
              t={t}
              locale={locale}
              onPreviewCountry={previewTableRow}
              onSelectCountry={(id) => { selectCountry(id, true); }}
              onRetry={panelState.retry}
            />
          ) : (
            <>
              {compareIds.length > 0 ? (
                <ComparePanel
                  ids={compareIds}
                  countryById={countryById}
                  shapeById={shapeById}
                  metric={effectiveMetric}
                  snapshot={currentSnapshot}
                  profileOf={profileStore.viewOf}
                  t={t}
                  locale={locale}
                  onRemove={removeCompare}
                  onClear={clearCompare}
                  onSelectCountry={(id) => { selectCountry(id, true); }}
                />
              ) : null}
              {selectedInfo !== undefined ? (
                <CountryDossier
                  data={data}
                  info={selectedInfo}
                  shape={selectedShape}
                  metric={effectiveMetric}
                  snapshot={panelSnapshot}
                  model={model}
                  profile={selectedProfile}
                  snapshotStatus={panelState.status}
                  snapshotError={panelState.error}
                  snapshotRetry={panelState.retry}
                  inCompare={compareIds.includes(selectedInfo.id)}
                  compareFull={compareIds.length >= 3}
                  t={t}
                  locale={locale}
                  lastUpdated={lastUpdated}
                  aiPrompts={aiPrompts}
                  askAi={askAi}
                  onBack={() => { selectCountry(null); }}
                  onToggleCompare={toggleCompare}
                  onSelectMetric={(id) => { selectMetric(id); }}
                />
              ) : (
                <>
                  <WorldOverview
                    snapshot={panelSnapshot}
                    model={model}
                    metric={effectiveMetric}
                    mode={prefs.mode}
                    status={panelState.status}
                    stale={panelState.stale}
                    errorMessage={panelState.error?.message}
                    countries={usableCountries}
                    countryById={countryById}
                    shapeById={shapeById}
                    t={t}
                    locale={locale}
                    onSelectCountry={(id) => { selectCountry(id, true); }}
                    onRetry={panelState.retry}
                  />
                  <AiPrompts t={t} prompts={aiPrompts} askAi={askAi} />
                </>
              )}
              <WorldPulse
                state={pulseState}
                t={t}
                locale={locale}
                onSelectMetric={(id) => { selectMetric(id); }}
              />
              <footer className="dsh-invest-world-foot">
                <span>
                  {t('source.data')}: <a href="https://data.worldbank.org/" target="_blank" rel="noreferrer">World Bank WDI</a>
                  {wdiSource === undefined ? '' : ` · ${wdiSource.name}`}
                  {wdiSource?.lastUpdated === null || wdiSource?.lastUpdated === undefined ? '' : ` · ${wdiSource.lastUpdated}`}
                </span>
                <span>
                  {t('source.boundaries')}: <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a> · {t('source.license')}
                </span>
              </footer>
            </>
          )}
        </WorldPanel>
      </div>
    </div>
  );
}
