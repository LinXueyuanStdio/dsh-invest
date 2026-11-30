/**
 * 运行详情的浏览器侧:读 `/dsh-invest/runtime`,再把字节/时间格式化成界面文本。
 *
 * 形状再证一次:宿主与「我的」可能跨版本,拿到不认识的响应时宁可显示可重试的
 * 失败,也不要把 `undefined` 当数字画出来。
 *
 * @module dsh-invest-me/client/runtime
 */

import { withSessionHeader } from 'dsh-invest/client';
import type { RuntimeSnapshot } from 'dsh-invest/client/service';
import type { Translate } from './i18n.ts';

/** 一次运行详情读取。 */
export async function readRuntimeInfo(signal?: AbortSignal): Promise<RuntimeSnapshot> {
  const response = await fetch('/dsh-invest/runtime', {
    method: 'GET',
    headers: withSessionHeader({ accept: 'application/json' }),
    ...(signal === undefined ? {} : { signal }),
  });
  if (!response.ok) throw new Error(`runtime-http-${String(response.status)}`);
  const body: unknown = await response.json();
  if (!isRuntimeSnapshot(body)) throw new Error('runtime-shape');
  return body;
}

/** 记录形状。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 判定 `/runtime` 响应形状。
 * @param value - 任意 JSON。
 * @returns 是否为 {@link RuntimeSnapshot}。
 */
export function isRuntimeSnapshot(value: unknown): value is RuntimeSnapshot {
  if (!isRecord(value) || value['ok'] !== true) return false;
  const processInfo = value['process'];
  const plugin = value['plugin'];
  if (!isRecord(processInfo) || !isRecord(plugin)) return false;
  if (typeof processInfo['pid'] !== 'number' || typeof processInfo['node'] !== 'string') return false;
  if (typeof processInfo['startedAt'] !== 'string') return false;
  if (typeof plugin['version'] !== 'string') return false;
  return isRecord(plugin['code']) && isRecord(plugin['data']) && isRecord(plugin['counts']);
}

/** 字节数 → `8.8 MB`。 */
export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rounded = Math.round(value * 10) / 10;
  return `${rounded.toFixed(Number.isInteger(rounded) ? 0 : 1)} ${units[unit] ?? 'B'}`;
}

/** 0–100 → `0.4%`;极小非零值不显示成 `0.0%`。 */
export function formatPercent(percent: number): string {
  if (!Number.isFinite(percent) || percent < 0) return '—';
  if (percent > 0 && percent < 0.1) return '<0.1%';
  return `${percent.toFixed(1)}%`;
}

/** ISO 时刻 → 本地日期时间;坏值给 `—`。 */
export function formatDateTime(iso: string, locale?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'zh-CN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/** 运行时长 → `2 天 3 小时` / `3 小时 5 分` / `5 分`。 */
export function formatDuration(ms: number, t: Translate): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return t('page.about.durationDays', { days, hours });
  if (hours > 0) return t('page.about.durationHours', { hours, minutes });
  if (totalMinutes > 0) return t('page.about.durationMinutes', { minutes });
  return t('page.about.durationSeconds', { seconds: Math.max(0, Math.floor(ms / 1000)) });
}
