/**
 * 标签页宿主：一份 `chart.json` = 一个 tab = 一个 Vela workspace。
 *
 * 三件事只在这里发生：
 *  · **一次只活一张 Vela** —— 只渲染当前 slug 的 `ChartPage`（`key={slug}`）；
 *  · **切之前先落盘** —— `switchToChart` 先 flush 再改 active，超时仍然切但要说出来；
 *  · **关 tab 不删文件** —— `×` 只把它从 open 里拿掉，删除只走「我的全部布局」。
 *
 * @module dsh-invest/client/components/chart-tabs-page
 */

import { Settings as SettingsIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import type { ChartsList } from '../../shared/charts.ts';
import { describeError } from '../../shared/errors.ts';
import type { LocaleId } from '../../shared/locale.ts';
import type { Translate } from '../i18n.ts';
import { getShell } from '../shell.ts';
import { subscribeChartActivation, takePendingChartActivation } from '../invest/chart-activation.ts';
import { OPEN_CHART_SETTINGS_EVENT } from '../chart/extensions.ts';
import { ChartPage } from './chart-page.tsx';
import { tickerOf } from './chart-avatar.ts';
import { ChartsTabStrip } from './charts-tab-strip.tsx';
import { ChartsMenu } from './charts-menu.tsx';
import { ImportChartDialog } from './import-chart-dialog.tsx';
import { AllChartsDialog } from './all-charts-dialog.tsx';

/** 页面入参（与其它路径页面同形，slug 由页面自己持有）。 */
export interface ChartTabsPageProps {
  readonly t: Translate;
  readonly locale?: LocaleId;
}

/** 切 tab 的顺序契约。抽成纯函数是为了让「先 flush」能被一条普通用例钉住。 */
export interface SwitchDeps {
  flush?: () => Promise<void>;
  activate: (slug: string) => Promise<void>;
  onFlushTimeout: () => void;
  timeoutMs: number;
}

/**
 * 切换：等当前图的写入排空，再改 active。
 * @param deps - flush / activate / 超时回调。
 * @param slug - 目标图。
 */
export async function switchToChart(deps: SwitchDeps, slug: string): Promise<void> {
  let timedOut = false;
  const pending = deps.flush?.() ?? Promise.resolve();
  // flush 之后可能才 reject（超时先到）：挂个空 catch，别让它变成未处理拒绝。
  const guarded = pending.catch(() => { /* 失败由页面自己的提示回答 */ });
  await Promise.race([
    guarded,
    new Promise<void>((resolve) => {
      setTimeout(() => { timedOut = true; resolve(); }, deps.timeoutMs);
    }),
  ]);
  if (timedOut) deps.onFlushTimeout();
  await deps.activate(slug);
}

/** 默认的 flush 等待上限（与页面卸载路径一致）。 */
const FLUSH_TIMEOUT_MS = 1000;

/** 标签页宿主。 */
export function ChartTabsPage(props: ChartTabsPageProps): ReactElement {
  const { t } = props;
  const [list, setList] = useState<ChartsList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [allOpen, setAllOpen] = useState(false);
  const flushRef = useRef<(() => Promise<void>) | undefined>(undefined);
  /*
   * 导航条浮层发来的切图请求。浮层与图表页是两棵子树，请求可能在列表到达前
   * 就到了；先记下，等列表能解释 slug 之后再走与标签条相同的切换路径。
   */
  const pendingActivation = useRef<string | null>(null);
  const listRef = useRef<ChartsList | null>(null);
  const selectRef = useRef<(slug: string) => void>(() => { /* 挂载后才有效 */ });

  const reload = useCallback(async (): Promise<void> => {
    const shell = getShell();
    /* v8 ignore next -- 没有壳时页面自己也不渲染 */
    if (shell === undefined) return;
    try {
      setList(await shell.charts.list());
      setError(null);
    } catch (failure) {
      setError(describeError(failure));
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => {
    listRef.current = list;
  }, [list]);

  useEffect(() => subscribeChartActivation((slug) => {
    if (listRef.current === null) {
      pendingActivation.current = slug;
      return;
    }
    selectRef.current(slug);
  }), []);

  const open = list?.open ?? [];
  const active = list?.active !== null && list?.active !== undefined && open.includes(list.active)
    ? list.active
    : open[0] ?? null;

  /** 把 open/active 写回宿主；界面已经先动了，索引丢一次只影响下次打开。 */
  const persist = useCallback(async (nextActive: string | null, nextOpen: string[]): Promise<void> => {
    const shell = getShell();
    if (shell === undefined) return;
    setList((current) => (current === null ? current : { ...current, active: nextActive, open: nextOpen }));
    try {
      await shell.charts.setActive({ active: nextActive, open: nextOpen });
    } catch (failure) {
      setNotice(describeError(failure));
    }
  }, []);

  const activate = useCallback(async (slug: string): Promise<void> => {
    await persist(slug, open.includes(slug) ? open : [...open, slug]);
  }, [open, persist]);

  const onSelect = useCallback((slug: string): void => {
    if (slug === active) return;
    void switchToChart({
      ...(flushRef.current === undefined ? {} : { flush: flushRef.current }),
      activate,
      onFlushTimeout: () => setNotice(t('chartTabs.flushTimeout')),
      timeoutMs: FLUSH_TIMEOUT_MS,
    }, slug);
  }, [activate, active, t]);

  useEffect(() => {
    selectRef.current = (slug) => { onSelect(slug); };
  }, [onSelect]);

  /*
   * 列表刚到达时消费两类请求：页面挂载前记在模块里的，以及挂载后、列表还没
   * 到时暂存在本地的。只切列表里真的有的 slug，避免一个已经删掉的标签把页面
   * 带到空状态。
   */
  useEffect(() => {
    if (list === null) return;
    // 本地暂存与模块暂存只会有一边有值；两边都取走，别留给下一次列表变化。
    const queued = takePendingChartActivation();
    const slug = pendingActivation.current ?? queued;
    if (slug === null || slug === undefined) return;
    pendingActivation.current = null;
    if (list.charts.some((chart) => chart.slug === slug)) onSelect(slug);
  }, [list, onSelect]);

  const onClose = useCallback((slug: string): void => {
    const index = open.indexOf(slug);
    /* v8 ignore next -- 关 tab 只由标签条发起，slug 必然在 open 里 */
    if (index < 0) return;
    const nextOpen = open.filter((one) => one !== slug);
    const nextActive = slug === active
      ? nextOpen[Math.min(index, nextOpen.length - 1)] ?? null
      : active;
    void persist(nextActive, nextOpen);
  }, [active, open, persist]);

  /**
   * 复制任意一张图:读它的文档,再用同一个文档建一份新图。
   *
   * 名字取**基础名**(文档里的 name,没有就用标的 ticker)再加「副本」—— 不能拿标签上
   * 的展示名,那个可能已经带序号(`BTCUSDT 2`),拼出来会变成 `BTCUSDT 2 副本`。
   * 第二份副本开始由列表层的同名去重加序号(`X 副本 2`)。
   */
  const duplicateChart = useCallback(async (slug: string): Promise<void> => {
    const shell = getShell();
    /* v8 ignore next -- 没有壳时页面自己也不渲染 */
    if (shell === undefined) return;
    try {
      const current = await shell.documentsFor(slug).read();
      const base = current.document.name ?? tickerOf(current.document.symbol);
      await shell.charts.create({
        document: current.document,
        name: `${base} ${t('chartTabs.copySuffix')}`,
      });
      await reload();
      setNotice(null);
    } catch (failure) {
      setNotice(describeError(failure));
    }
  }, [reload, t]);

  const onDuplicate = useCallback(async (): Promise<void> => {
    /* v8 ignore next -- 没有当前图时菜单根本不会渲染 */
    if (active === null) return;
    await duplicateChart(active);
  }, [active, duplicateChart]);

  /**
   * 导出一份 `chart.json`：走文档客户端读**当前落盘版本**，而不是重新序列化界面状态
   * —— 导出的东西必须和磁盘上那份一致，否则「导出再导入」会悄悄丢字段。
   */
  const exportChart = useCallback(async (slug: string): Promise<void> => {
    const shell = getShell();
    /* v8 ignore next -- 没有壳时页面自己也不渲染 */
    if (shell === undefined) throw new Error('图表客户端不可用');
    const record = await shell.documentsFor(slug).read();
    const anchor = document.createElement('a');
    anchor.href = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(record.document, null, 2))}`;
    anchor.download = `${slug}.json`;
    anchor.click();
  }, []);

  const renameChart = useCallback(async (slug: string, name: string): Promise<void> => {
    const shell = getShell();
    if (shell === undefined) return;
    try {
      await shell.charts.rename(slug, name);
      setList((current) => (current === null ? current : {
        ...current,
        charts: current.charts.map((chart) => (chart.slug === slug ? { ...chart, name } : chart)),
      }));
      setNotice(null);
    } catch (failure) {
      setNotice(describeError(failure));
    }
  }, []);

  const onRename = useCallback(async (name: string): Promise<void> => {
    if (active === null) return;
    await renameChart(active, name);
  }, [active, renameChart]);

  /**
   * 删除一张图：**先 flush 再卸载**（否则它的收尾写入会撞一个 404），然后才 DELETE。
   * 删除在后端是搬进 `.trash`，所以这里不需要「不可恢复」的恐吓文案。
   */
  const deleteChart = useCallback(async (slug: string): Promise<void> => {
    const shell = getShell();
    if (shell === undefined) return;
    try {
      if (slug === active) await flushRef.current?.();
      const index = open.indexOf(slug);
      const nextOpen = open.filter((one) => one !== slug);
      const nextActive = slug === active
        ? nextOpen[Math.min(Math.max(index, 0), nextOpen.length - 1)] ?? null
        : active;
      setList((current) => (current === null ? current : { ...current, open: nextOpen, active: nextActive }));
      await shell.charts.remove(slug);
      await persist(nextActive, nextOpen);
      await reload();
      setNotice(null);
    } catch (failure) {
      setNotice(describeError(failure));
    }
  }, [active, open, persist, reload]);

  const onCreate = useCallback(async (): Promise<void> => {
    const shell = getShell();
    if (shell === undefined) return;
    try {
      await shell.charts.create();
      await reload();
      setNotice(null);
    } catch (failure) {
      setNotice(describeError(failure));
    }
  }, [reload]);

  if (error !== null) {
    return (
      <div className="dsh-invest-chart-tabs-page">
        <div className="dsh-invest-chart-tabs-error" role="status">
          <span>{t('chartTabs.listFailed')}</span>
          <button
            type="button"
            className="dsh-invest-chart-tabs-retry"
            onClick={() => { void reload(); }}
          >
            {t('chartTabs.retry')}
          </button>
        </div>
      </div>
    );
  }

  if (list === null) {
    return (
      <div className="dsh-invest-chart-tabs-page">
        <div className="dsh-invest-chart-tabs-loading" role="status">{t('chartTabs.loading')}</div>
      </div>
    );
  }

  const openCharts = open
    .map((slug) => list.charts.find((chart) => chart.slug === slug))
    .filter((chart): chart is NonNullable<typeof chart> => chart !== undefined);

  return (
    <div className="dsh-invest-chart-tabs-page">
      <div className="dsh-invest-chart-tabs-header">
        <ChartsTabStrip
          t={t}
          charts={openCharts}
          active={active}
          menuOpen={menuOpen}
          onSelect={onSelect}
          onClose={onClose}
          onCreate={() => { void onCreate(); }}
          onOpenMenu={() => setMenuOpen((value) => !value)}
        />
        <button
          type="button"
          className="dsh-invest-chart-settings"
          aria-label={t('chart.toolbar.settings')}
          title={t('chart.toolbar.settings')}
          onClick={() => { window.dispatchEvent(new CustomEvent(OPEN_CHART_SETTINGS_EVENT)); }}
        >
          <SettingsIcon size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
      {menuOpen ? (
        <ChartsMenu
          t={t}
          open={openCharts}
          active={active}
          activeName={list.charts.find((chart) => chart.slug === active)?.name ?? ''}
          onSelect={(slug) => { setMenuOpen(false); onSelect(slug); }}
          onCreate={() => { setMenuOpen(false); void onCreate(); }}
          onDuplicate={() => { setMenuOpen(false); void onDuplicate(); }}
          onRename={(name) => { setMenuOpen(false); void onRename(name); }}
          onExplore={() => { setMenuOpen(false); setNotice(t('chartTabs.exploreCloud')); }}
          capabilities={list.capabilities}
          onImport={() => { setMenuOpen(false); setImportOpen(true); }}
          onAll={() => { setMenuOpen(false); setNotice(null); setAllOpen(true); }}
          onClose={() => setMenuOpen(false)}
        />
      ) : null}
      {allOpen ? (
        <AllChartsDialog
          t={t}
          charts={list.charts}
          active={active}
          {...(props.locale === undefined ? {} : { locale: props.locale })}
          {...(list.capabilities === undefined ? {} : { capabilities: list.capabilities })}
          onOpen={(slug) => { setAllOpen(false); onSelect(slug); }}
          onCreate={() => { setAllOpen(false); void onCreate(); }}
          onDuplicate={(slug) => { void duplicateChart(slug); }}
          onRename={(slug, name) => { void renameChart(slug, name); }}
          onDelete={(slug) => { void deleteChart(slug); }}
          onExport={exportChart}
          error={notice}
          onClose={() => setAllOpen(false)}
        />
      ) : null}
      {importOpen ? (
        <ImportChartDialog
          t={t}
          onCancel={() => setImportOpen(false)}
          onImported={(slug) => { setImportOpen(false); void reload().then(() => activate(slug)); }}
        />
      ) : null}
      {notice === null ? null : (
        <div className="dsh-invest-chart-tabs-notice" role="status">{notice}</div>
      )}
      {active === null ? (
        <div className="dsh-invest-chart-tabs-empty" role="status">
          <span>{t('chartTabs.empty')}</span>
          <button
            type="button"
            className="dsh-invest-chart-tabs-empty-new"
            onClick={() => { void onCreate(); }}
          >
            {t('workspace.new')}
          </button>
        </div>
      ) : (
        <ChartPage
          key={active}
          slug={active}
          t={t}
          {...(props.locale === undefined ? {} : { locale: props.locale })}
          registerFlush={(fn) => { flushRef.current = fn; }}
        />
      )}
    </div>
  );
}
