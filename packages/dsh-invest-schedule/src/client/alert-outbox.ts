/**
 * 价格预警的全局 outbox：把 mux `alerts` 的命中事件折成宿主右下角的 toast。
 *
 * 它不自己画浮层：core 的 `InvestToastHost` 已经挂在 `shell.overlay` 上，
 * 位置就是右下角，并且 store 是模块级全局的。这里只负责订阅、去重和文案。
 *
 * 启动点是 schedule 客户端插件的 `apply`（`ctx.inject(['invest'])`），所以只要
 * 页面加载了，即使没打开「我的 → 价格预警」，命中也会弹。
 *
 * @module dsh-invest-schedule/client/alert-outbox
 */

import { loadSources, showToast, type InvestSourceInfo, type ToastRequest } from 'dsh-invest/client';
import type { InvestAlertsApi } from 'dsh-invest/client/service';
import type { InvestAlertEvent } from 'dsh-invest';
import type { PriceAlertRule, PriceHit } from '../shared/price-alert.ts';
import { boundTranslate, localeIdOf, type LocaleSource } from './i18n.ts';
import { formatDateTime } from './format.ts';

/** 一条 hit 载荷（schedule 发布的形状）。 */
interface HitPayload {
  readonly title?: unknown;
  readonly rule?: unknown;
  readonly hit?: unknown;
}

/** 一个标的来源的结构化展示元数据。 */
export interface AlertSourceInfo {
  readonly label?: string;
  readonly assetClass?: string;
  readonly marketType?: string;
}

/** 构造参数。 */
export interface AlertOutboxOptions {
  readonly localeSource: LocaleSource;
  /** 测试注入；生产走 core 的 showToast。 */
  readonly notify?: (request: ToastRequest) => void;
  /** 测试注入；生产用 loadSources 的 venue 投影。 */
  readonly sourceOf?: (venue: string, locale: string) => AlertSourceInfo | undefined;
}

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function ruleOf(value: unknown): PriceAlertRule | undefined {
  const record = objectOf(value);
  if (record === undefined) return undefined;
  const venue = record['venue'];
  const ticker = record['ticker'];
  const level = record['level'];
  const direction = record['direction'];
  if (typeof venue !== 'string' || typeof ticker !== 'string'
    || typeof level !== 'number' || (direction !== 'above' && direction !== 'below')) return undefined;
  return record as unknown as PriceAlertRule;
}

function hitOf(value: unknown): PriceHit | undefined {
  const record = objectOf(value);
  if (record === undefined
    || typeof record['id'] !== 'string'
    || typeof record['price'] !== 'number'
    || typeof record['barAt'] !== 'string') return undefined;
  return record as unknown as PriceHit;
}

/**
 * 开始监听；返回断开器。
 * @param alerts - `ctx.invest.alerts`；没有 mux 端口时是 undefined。
 * @param options - 语言面与测试注入的通知出口。
 * @returns 幂等断开器。
 */
export function startAlertOutbox(alerts: InvestAlertsApi | undefined, options: AlertOutboxOptions): () => void {
  if (alerts === undefined) return () => {};
  const notify = options.notify ?? showToast;
  const seen = new Set<string>();
  let sources: readonly InvestSourceInfo[] = [];
  if (options.sourceOf === undefined) {
    void loadSources().then((loaded) => { sources = loaded?.sources ?? []; }).catch(() => { sources = []; });
  }
  const sourceOf = options.sourceOf ?? ((venue: string, locale: string): AlertSourceInfo | undefined => {
    const one = sources.find((source) => source.id === venue);
    if (one === undefined) return undefined;
    return {
      label: locale.toLowerCase().startsWith('zh') ? one.label.zh : one.label.en,
      ...(one.assetClass === undefined ? {} : { assetClass: one.assetClass }),
      ...(one.marketType === undefined ? {} : { marketType: one.marketType }),
    };
  });
  let stop: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const onAlert = (event: InvestAlertEvent): void => {
    if (event.type !== 'hit') return;
    const payload = event.payload as HitPayload | undefined;
    const hit = hitOf(payload?.hit);
    if (hit === undefined || seen.has(hit.id)) return;
    seen.add(hit.id);
    if (seen.size > 200) {
      const oldest = seen.values().next();
      if (oldest.done !== true) seen.delete(oldest.value);
    }
    const rule = ruleOf(payload?.rule);
    const face = options.localeSource.getSnapshot();
    const t = boundTranslate(face);
    const locale = localeIdOf(face);
    const title = typeof payload?.title === 'string' && payload.title !== ''
      ? payload.title
      : t('priceAlert.title');
    const source = rule === undefined ? undefined : sourceOf(rule.venue, locale);
    const translatedOrRaw = (key: string, raw: string): string => {
      const value = t(key);
      return value === key ? raw : value;
    };
    const meta = rule === undefined
      ? undefined
      : [
        rule.ticker,
        source?.label,
        source?.assetClass === undefined ? undefined : translatedOrRaw(`priceAlert.assetClass.${source.assetClass}`, source.assetClass),
        source?.marketType === undefined ? undefined : translatedOrRaw(`priceAlert.marketType.${source.marketType}`, source.marketType),
        t(`priceAlert.timeframe.${rule.timeframe}`),
      ].filter((value): value is string => typeof value === 'string' && value !== '').join(' · ');
    const description = rule === undefined || meta === undefined
      ? t('priceAlert.toast.priceOnly', { price: String(hit.price), time: formatDateTime(hit.barAt, locale) })
      : t('priceAlert.toast.body', {
        meta,
        direction: t(`priceAlert.direction.${rule.direction}`),
        level: String(rule.level),
        price: String(hit.price),
        time: formatDateTime(hit.barAt, locale),
      });
    notify({
      id: `price-alert:${hit.id}`,
      kind: 'info',
      title,
      description,
      duration: 8_000,
    });
  };

  /*
   * `ctx.invest.alerts.subscribe` 在 mux 端口还没装上时返回 undefined（connection
   * 服务可能比 invest 晚到）。outbox 没有轮询兜底，所以这里短暂重试，直到端口就位
   * 或客户端卸载。
   */
  const attach = (): void => {
    if (disposed) return;
    const handle = alerts.subscribe({}, { onAlert });
    if (handle !== undefined) {
      stop = handle;
      return;
    }
    retry = setTimeout(attach, 500);
    (retry as { unref?: () => void }).unref?.();
  };
  attach();

  return () => {
    if (disposed) return;
    disposed = true;
    if (retry !== undefined) clearTimeout(retry);
    retry = undefined;
    stop?.();
    stop = undefined;
    seen.clear();
  };
}
