/**
 * 「检查更新」的宿主实现:读 GitHub 的 latest release,读不到就退到 tags。
 *
 * 为什么两条:仓库**没有发布过 release** 时 GitHub 回 404,而「没有 release」不等于
 * 「没有版本」—— `git tag` 仍然是用户能拿到的版本。只看 release 会让「检查更新」
 * 在没有走 GitHub Releases 的仓库上永远报错。
 *
 * 失败**不抛**:设置对话框要把失败画成一行字,而不是一次网络异常。`fetchJson` 的
 * 网络错误、非 2xx、响应形状不符都折成 `ok:false` + 一句可读的 `message`。
 *
 * @module dsh-invest/host/update
 */

import type { UpdateCheckResult } from '../../shared/about.ts';
import { UPDATE_REPO } from '../../shared/about.ts';
import { describeError } from '../../shared/errors.ts';
import type { FetchJson } from '../feed/index.ts';

/** GitHub API 的基址(测试可以覆盖,免得单测依赖网络)。 */
export const GITHUB_API = 'https://api.github.com';

/** 一次检查的依赖。 */
export interface UpdateCheckOptions {
  /** 当前版本(构建注入的那个)。 */
  readonly current: string;
  /** 上游读取面(与行情共用;代理设置因此自动生效)。 */
  readonly fetchJson: FetchJson;
  /** 仓库;缺省 `LinXueyuanStdio/dsh-invest`。 */
  readonly repo?: string;
  /** API 基址;缺省 {@link GITHUB_API}。 */
  readonly api?: string;
  /** 时钟(测试注入)。 */
  readonly now?: () => number;
}

/** 把任意值收成普通对象。 */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

/**
 * 版本号的可比较段(数字)。
 *
 * 只取**连续的数字前缀**:`v1.2.0-beta.1` → `[1, 2, 0]`(预发布段不参与比较)。
 * 语义上够用:我们要回答的是「有没有更新的版本」,而不是给 semver 排序。
 * @param version - 版本字符串(可以带 `v` 前缀)。
 * @returns 数字段;没有任何数字时为空数组。
 */
export function versionParts(version: string): number[] {
  const parts: number[] = [];
  for (const part of version.trim().replace(/^v/i, '').split(/[.+-]/)) {
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0) break;
    parts.push(value);
  }
  return parts;
}

/**
 * `latest` 是否比 `current` 新。
 * @param latest - 上游版本。
 * @param current - 当前版本。
 * @returns 严格更新时为 true;相等、更旧、或读不出版本时为 false。
 */
export function isNewer(latest: string, current: string): boolean {
  const left = versionParts(latest);
  const right = versionParts(current);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    if (a !== b) return a > b;
  }
  return false;
}

/** 一次上游读取的结论:标签 + 可读失败原因。 */
type TagResult =
  | { ok: true; tag: string; url: string }
  | { ok: false; message: string };

/** 从 release 响应里取标签;形状不符时 undefined。 */
function releaseOf(body: unknown, repo: string): { tag: string; url: string } | undefined {
  const record = asRecord(body);
  const tag = record?.['tag_name'];
  if (typeof tag !== 'string' || tag.trim() === '') return undefined;
  const page = record?.['html_url'];
  const url = typeof page === 'string' && page !== ''
    ? page
    : `https://github.com/${repo}/releases/tag/${encodeURIComponent(tag)}`;
  return { tag, url };
}

/** 从 tags 响应里取第一个标签;形状不符时 undefined。 */
function firstTagOf(body: unknown, repo: string): { tag: string; url: string } | undefined {
  if (!Array.isArray(body) || body.length === 0) return undefined;
  const name = asRecord(body[0])?.['name'];
  if (typeof name !== 'string' || name.trim() === '') return undefined;
  return { tag: name, url: `https://github.com/${repo}/releases/tag/${encodeURIComponent(name)}` };
}

/**
 * 读一次上游版本。先 release,再 tags。
 * @param options - 依赖面。
 * @returns 标签与发布页,或一句失败说明。
 */
async function latestTag(options: UpdateCheckOptions): Promise<TagResult> {
  const repo = options.repo ?? UPDATE_REPO;
  const api = options.api ?? GITHUB_API;
  const headers = {
    accept: 'application/vnd.github+json',
    // GitHub 对没有 User-Agent 的请求直接 403 —— 不接受缺省值。
    'user-agent': 'dsh-invest-update-check',
  };
  const release = await options.fetchJson(`${api}/repos/${repo}/releases/latest`, { headers });
  if (release.status >= 200 && release.status < 300) {
    const found = releaseOf(release.body, repo);
    if (found === undefined) return { ok: false, message: 'GitHub release 响应里没有版本标签。' };
    return { ok: true, tag: found.tag, url: found.url };
  }
  // 没有 release 是常态(仓库只打 tag):退到 tags 而不是把 404 当失败。
  const tags = await options.fetchJson(`${api}/repos/${repo}/tags`, { headers });
  if (tags.status < 200 || tags.status >= 300) {
    return {
      ok: false,
      message: `GitHub 返回 HTTP ${String(tags.status)}(releases 与 tags 都读不到)。`,
    };
  }
  const found = firstTagOf(tags.body, repo);
  if (found === undefined) return { ok: false, message: 'GitHub 上还没有任何版本标签。' };
  return { ok: true, tag: found.tag, url: found.url };
}

/**
 * 检查有没有新版本。**永不抛错**。
 * @param options - 见 {@link UpdateCheckOptions}。
 * @returns 检查结论;失败时 `ok:false` 并带一句可读说明。
 */
export async function checkUpdate(options: UpdateCheckOptions): Promise<UpdateCheckResult> {
  const now = options.now ?? (() => Date.now());
  try {
    const found = await latestTag(options);
    if (!found.ok) return { ok: false, current: options.current, message: found.message, checkedAt: now() };
    return {
      ok: true,
      current: options.current,
      latest: found.tag,
      url: found.url,
      upToDate: !isNewer(found.tag, options.current),
      checkedAt: now(),
    };
  } catch (error) {
    return {
      ok: false,
      current: options.current,
      message: `检查更新失败:${describeError(error)}`,
      checkedAt: now(),
    };
  }
}
