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

import { showToast, type ToastRequest } from 'dsh-invest/client';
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

/** 构造参数。 */
export interface AlertOutboxOptions {
  readonly localeSource: LocaleSource;
  /** 测试注入；生产走 core 的 showToast。 */
  readonly notify?: (request: ToastRequest) => void;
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
    const translatedOrRaw = (key: string, raw: string): string => {
      const value = t(key);
      return value === key ? raw : value;
    };
    const source = rule?.venueLabel === undefined
      ? undefined
      : locale.toLowerCase().startsWith('zh') ? rule.venueLabel.zh : rule.venueLabel.en;
    const market = rule?.marketType !== undefined
      ? translatedOrRaw(`priceAlert.marketType.${rule.marketType}`, rule.marketType)
      : rule?.assetClass === undefined
        ? undefined
        : translatedOrRaw(`priceAlert.assetClass.${rule.assetClass}`, rule.assetClass);
    const sourcePhrase = [source, market].filter((value): value is string => value !== undefined && value !== '').join(' ');
    const time = formatDateTime(hit.barAt, locale);
    const title = rule === undefined
      ? t('priceAlert.title')
      : t(`priceAlert.toast.headline.${rule.direction}`, {
        ticker: rule.ticker,
        level: String(rule.level),
      });
    const description = rule === undefined
      ? t('priceAlert.toast.priceOnly', { price: String(hit.price), time })
      : sourcePhrase === ''
        ? t('priceAlert.toast.body', {
          timeframe: t(`priceAlert.timeframeAdjective.${rule.timeframe}`),
          price: String(hit.price),
          time,
        })
        : t('priceAlert.toast.bodyWithSource', {
          source: sourcePhrase,
          timeframe: t(`priceAlert.timeframeAdjective.${rule.timeframe}`),
          price: String(hit.price),
          time,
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
