/**
 * 指标库索引与 Pine 源码的读取层。
 *
 * 支持 HTTPS 索引、`git+https` 仓库、本地 fixture（只在端到端开关打开时），
 * 以及相对 / HTTPS 外置 `.pine`。所有外置源码在导入时抓取并校验 sha256；
 * 运行时不再回读来源文件。
 *
 * @module dsh-invest/host/indicator/fetch
 */

import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { lookup } from 'node:dns/promises';
import {
  INDEX_LIMITS,
  OFFICIAL_SOURCE_SLUG,
  IndicatorIndexError,
  parseIndicatorIndex,
  sha256Hex,
  type ParsedIndex,
  type ParsedIndicator,
} from './schema.ts';

const execFileAsync = promisify(execFile);

/** 用户添加或官方同步时给来源的输入。 */
export interface SourceInput {
  /** JSON 地址或 `git+https://…` 仓库地址。 */
  readonly url: string;
  /** Git 索引路径；缺省 `index.json`。 */
  readonly path?: string;
  /** Git 引用；缺省远端默认分支。 */
  readonly ref?: string;
  /** 用户是否已确认信任该源。 */
  readonly trusted?: boolean;
  /** 官方源导入时允许保留 slug。 */
  readonly official?: boolean;
}

/** 一条已抓取 Pine 的索引条目。 */
export interface LoadedIndicator extends ParsedIndicator {
  readonly pine: string;
  readonly sourceHash: string;
  /** 外置源码的绝对 URL / 本地路径；inline 为空。 */
  readonly sourceUrl?: string;
}

/** 一份已抓取全部 Pine 的索引。 */
export interface LoadedIndex extends Omit<ParsedIndex, 'indicators'> {
  readonly indicators: readonly LoadedIndicator[];
  /** 索引实际读取地址（诊断 / 深链用）。 */
  readonly origin: string;
}

/** 索引所在的资源根；相对 `.pine` 按它解析。 */
type ResourceBase =
  | { readonly kind: 'file'; readonly dir: string }
  | { readonly kind: 'git'; readonly dir: string }
  | { readonly kind: 'url'; readonly url: string };

/** 一次索引读取结果。 */
interface IndexBytes {
  readonly text: string;
  readonly base: ResourceBase;
  readonly origin: string;
  readonly cleanup?: () => void;
}

/** e2e 本地来源开关。 */
function allowLocal(env: NodeJS.ProcessEnv): boolean {
  return env['DSH_E2E_ALLOW_LOOPBACK_SOURCES'] === '1';
}

/** IPv4 是否落在私网 / loopback / link-local / 保留段。 */
function privateIPv4(address: string): boolean {
  const parts = address.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a = 0, b = 0] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

/** IPv6 的 loopback / ULA / link-local / 映射 IPv4。 */
function privateIPv6(address: string): boolean {
  const text = address.toLowerCase();
  if (text === '::1' || text === '::') return true;
  if (text.startsWith('fc') || text.startsWith('fd') || text.startsWith('fe8') || text.startsWith('fe9') || text.startsWith('fea') || text.startsWith('feb')) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  return mapped !== null && privateIPv4(mapped[1] ?? '');
}

/** 一个 URL 是否允许读取。 */
async function assertAllowedUrl(url: URL, env: NodeJS.ProcessEnv): Promise<void> {
  const local = allowLocal(env);
  if (url.protocol === 'file:') {
    if (!local) throw new IndicatorIndexError('生产环境不允许本地指标库地址');
    return;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new IndicatorIndexError(`不支持的指标库协议:${url.protocol}`);
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol === 'http:') {
    const loopback = local && (host === '127.0.0.1' || host === 'localhost' || host === '::1');
    if (!loopback) throw new IndicatorIndexError('指标库只接受 HTTPS');
  }
  if (local) return;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new IndicatorIndexError('指标库地址不能指向本机或私网');
  }
  if (host.includes(':') ? privateIPv6(host) : (/^\d+(?:\.\d+){3}$/.test(host) && privateIPv4(host))) {
    throw new IndicatorIndexError('指标库地址不能指向本机或私网');
  }
  try {
    const addresses = await lookup(host, { all: true });
    for (const one of addresses) {
      if (one.family === 4 ? privateIPv4(one.address) : privateIPv6(one.address)) {
        throw new IndicatorIndexError('指标库地址解析到本机或私网');
      }
    }
  } catch (error) {
    if (error instanceof IndicatorIndexError) throw error;
    throw new IndicatorIndexError(`指标库地址解析失败:${error instanceof Error ? error.message : String(error)}`);
  }
}

/** 把响应体读成有上限的字节。 */
async function readCapped(response: Response, max: number, label: string): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > max) throw new IndicatorIndexError(`${label}超过大小上限`);
  if (response.body === null) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    const chunk = next.value;
    total += chunk.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw new IndicatorIndexError(`${label}超过大小上限`);
    }
    chunks.push(chunk);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** 抓一个 HTTPS 地址；手动跟随重定向，每一跳都过私网检查。 */
async function fetchHttps(url: URL, env: NodeJS.ProcessEnv, max: number, label: string): Promise<Uint8Array> {
  let current = url;
  for (let hop = 0; hop < 6; hop += 1) {
    await assertAllowedUrl(current, env);
    const response = await fetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
      headers: { accept: 'application/json, text/plain, */*' },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (location === null) throw new IndicatorIndexError(`${label}重定向没有 Location`);
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) throw new IndicatorIndexError(`${label}读取失败(HTTP ${response.status})`);
    return readCapped(response, max, label);
  }
  throw new IndicatorIndexError(`${label}重定向次数过多`);
}

/** 从 Git 仓库读一个文件到临时目录。 */
async function fetchGit(input: SourceInput, env: NodeJS.ProcessEnv): Promise<IndexBytes> {
  let remoteUrl: URL;
  try {
    remoteUrl = new URL(input.url.replace(/^git\+/, ''));
  } catch {
    throw new IndicatorIndexError('Git 指标库地址不是合法 URL');
  }
  await assertAllowedUrl(remoteUrl, env);
  const gitPath = input.path ?? remoteUrl.searchParams.get('path') ?? 'index.json';
  const gitRef = input.ref ?? remoteUrl.searchParams.get('ref') ?? undefined;
  remoteUrl.search = '';
  remoteUrl.hash = '';
  const remote = remoteUrl.toString();
  if (isAbsolute(gitPath) || gitPath.split('/').includes('..')) {
    throw new IndicatorIndexError('Git 索引路径必须是仓库内的相对路径');
  }
  const dir = mkdtempSync(resolve(tmpdir(), 'dsh-indicator-'));
  try {
    await execFileAsync('git', [
      'clone', '--depth', '1', '--quiet',
      ...(gitRef === undefined ? [] : ['--branch', gitRef]),
      remote, dir,
    ], { timeout: 15_000, maxBuffer: 1024 * 1024, windowsHide: true });
    const file = resolve(dir, gitPath);
    const realDir = realpathSync(dir);
    const realFile = realpathSync(file);
    const rel = relative(realDir, realFile);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new IndicatorIndexError('Git 索引路径逃出仓库');
    const bytes = readFileSync(realFile);
    if (bytes.byteLength > INDEX_LIMITS.indexBytes) throw new IndicatorIndexError('索引超过 8 MB');
    return {
      text: new TextDecoder().decode(bytes),
      base: { kind: 'git', dir },
      origin: `${input.url}${gitRef === undefined ? '' : `#${gitRef}`}`,
      cleanup: () => { rmSync(dir, { recursive: true, force: true }); },
    };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    if (error instanceof IndicatorIndexError) throw error;
    throw new IndicatorIndexError(`Git 指标库读取失败:${error instanceof Error ? error.message : String(error)}`);
  }
}

/** 读取包内资源、Git 工作目录或测试文件。 */
function fetchFile(url: URL, label: string, max = INDEX_LIMITS.indexBytes): Uint8Array {
  const file = fileURLToPath(url);
  let size = 0;
  try {
    size = statSync(file).size;
  } catch (error) {
    throw new IndicatorIndexError(`${label}读取失败:${error instanceof Error ? error.message : String(error)}`);
  }
  if (size > max) throw new IndicatorIndexError(`${label}超过大小上限`);
  return readFileSync(file);
}

/** 读索引；Git 的临时目录在返回后仍需保留，供外置 Pine 读取。 */
async function readIndex(input: SourceInput, env: NodeJS.ProcessEnv): Promise<IndexBytes> {
  if (input.url.startsWith('git+https://')) return await fetchGit(input, env);
  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    throw new IndicatorIndexError('指标库地址不是合法 URL');
  }
  if (url.protocol === 'file:') {
    if (!allowLocal(env)) throw new IndicatorIndexError('生产环境不允许本地指标库地址');
    const bytes = fetchFile(url, '索引');
    return {
      text: new TextDecoder().decode(bytes),
      base: { kind: 'file', dir: dirname(fileURLToPath(url)) },
      origin: input.url,
    };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new IndicatorIndexError(`不支持的指标库协议:${url.protocol}`);
  }
  if (url.protocol === 'http:' && !(allowLocal(env) && (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '::1'))) {
    throw new IndicatorIndexError('指标库只接受 HTTPS');
  }
  const bytes = await fetchHttps(url, env, INDEX_LIMITS.indexBytes, '索引');
  return {
    text: new TextDecoder().decode(bytes),
    base: { kind: 'url', url: url.toString() },
    origin: input.url,
  };
}

/** 把一个相对 `.pine` 解析成可读取的绝对位置。 */
function resolveResource(base: ResourceBase, raw: string, env: NodeJS.ProcessEnv): { kind: 'url'; url: URL } | { kind: 'path'; path: string } {
  if (/^https?:\/\//i.test(raw)) {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && !(allowLocal(env) && url.protocol === 'http:')) {
      throw new IndicatorIndexError('外置 Pine 只接受 HTTPS');
    }
    return { kind: 'url', url };
  }
  if (raw.startsWith('file://')) {
    if (!allowLocal(env)) throw new IndicatorIndexError('生产环境不允许本地 Pine');
    return { kind: 'path', path: fileURLToPath(raw) };
  }
  if (base.kind === 'url') {
    const url = new URL(raw, base.url);
    if (url.protocol !== 'https:' && !(allowLocal(env) && url.protocol === 'http:')) {
      throw new IndicatorIndexError('外置 Pine 只接受 HTTPS');
    }
    return { kind: 'url', url };
  }
  const file = resolve(base.dir, raw);
  const rel = relative(base.dir, file);
  if (rel.startsWith('..') || isAbsolute(rel)) throw new IndicatorIndexError('外置 Pine 路径逃出指标库目录');
  return { kind: 'path', path: file };
}

/** 读一份外置 Pine 并校验 sha256。 */
async function readPine(
  base: ResourceBase,
  raw: string,
  expected: string,
  env: NodeJS.ProcessEnv,
): Promise<{ pine: string; hash: string; sourceUrl: string }> {
  const target = resolveResource(base, raw, env);
  let bytes: Uint8Array;
  if (target.kind === 'url') {
    bytes = await fetchHttps(target.url, env, INDEX_LIMITS.pineBytes, 'Pine 源码');
  } else {
    let file = target.path;
    if (base.kind === 'git') {
      const realDir = realpathSync(base.dir);
      const realFile = realpathSync(file);
      const rel = relative(realDir, realFile);
      if (rel.startsWith('..') || isAbsolute(rel)) throw new IndicatorIndexError('外置 Pine 路径逃出指标库目录');
      file = realFile;
    }
    bytes = fetchFile(pathToFileURL(file), 'Pine 源码', INDEX_LIMITS.pineBytes);
  }
  const hash = sha256Hex(bytes);
  if (hash !== expected.toLowerCase()) throw new IndicatorIndexError(`Pine sha256 不匹配:${raw}`);
  const sourceUrl = target.kind === 'url' ? target.url.toString() : target.path;
  return { pine: new TextDecoder().decode(bytes), hash, sourceUrl };
}

/** 源码测试与发布包使用同一份资产，构建时将目录改成相对 lib/index.js 的路径。 */
declare const __INDICATOR_ASSETS__: string;
const bundledDir = new URL(
  typeof __INDICATOR_ASSETS__ === 'string' ? __INDICATOR_ASSETS__ : '../../../../assets/indicators/',
  import.meta.url,
);

function parseIndex(text: string, official = false): ParsedIndex {
  const parsed = parseIndicatorIndex(text, { allowOfficialSlug: official });
  if (official && parsed.slug !== OFFICIAL_SOURCE_SLUG) throw new IndicatorIndexError('官方指标库 slug 不匹配');
  return parsed;
}

/** 固定的包内索引，不接受请求路径，也不需要开启本地来源权限。 */
export function bundledManifest(): ParsedIndex {
  const bytes = fetchFile(new URL('index.json', bundledDir), '索引');
  return parseIndex(new TextDecoder().decode(bytes), true);
}

/** 只读索引就能比较版本与源码哈希。 */
export async function previewIndex(input: SourceInput, env: NodeJS.ProcessEnv): Promise<ParsedIndex> {
  const read = await readIndex(input, env);
  try {
    return parseIndex(read.text, input.official);
  } finally {
    read.cleanup?.();
  }
}

/** 只允许相对本包目录的源码，避免内置库意外依赖网络。 */
export function loadBundledIndex(parsed: ParsedIndex, origin: string): Promise<LoadedIndex> {
  for (const { source } of parsed.indicators) {
    if (source.type === 'file' && !new URL(source.url, bundledDir).href.startsWith(bundledDir.href)) {
      throw new IndicatorIndexError('内置 Pine 必须在官方指标库目录内');
    }
  }
  return loadPines(parsed, { kind: 'file', dir: fileURLToPath(bundledDir) }, origin, {});
}

/** 导入时读取全部 Pine，Git 临时目录保留到最后一份源码读完。 */
export async function loadIndex(
  input: SourceInput, env: NodeJS.ProcessEnv = process.env, cached?: ReadonlyMap<string, string>,
): Promise<LoadedIndex> {
  const read = await readIndex(input, env);
  try {
    return await loadPines(parseIndex(read.text, input.official), read.base, read.origin, env, cached);
  } finally {
    read.cleanup?.();
  }
}

async function loadPines(
  parsed: ParsedIndex, base: ResourceBase, origin: string, env: NodeJS.ProcessEnv,
  cached?: ReadonlyMap<string, string>,
): Promise<LoadedIndex> {
  const indicators: LoadedIndicator[] = new Array(parsed.indicators.length);
  let cursor = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      const indicator = parsed.indicators[index];
      if (indicator === undefined) return;
      if (indicator.source.type === 'inline') {
        indicators[index] = {
          ...indicator,
          pine: indicator.source.pine,
          sourceHash: sha256Hex(indicator.source.pine),
        };
        continue;
      }
      const { url, sha256 } = indicator.source;
      const local = cached?.get(sha256);
      if (local !== undefined && sha256Hex(local) === sha256) {
        indicators[index] = { ...indicator, pine: local, sourceHash: sha256, sourceUrl: new URL(url, origin).href };
        continue;
      }
      const pine = await readPine(base, url, sha256, env);
      indicators[index] = {
        ...indicator,
        pine: pine.pine,
        sourceHash: pine.hash,
        sourceUrl: pine.sourceUrl,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, parsed.indicators.length) }, () => worker()));
  return { ...parsed, indicators, origin };
}
