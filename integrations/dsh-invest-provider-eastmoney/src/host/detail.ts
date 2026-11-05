/**
 * 东财个股新闻 + F10 provider。
 *
 * 这一版先实现 `news`；`profile` 在下一个任务里补。所有东财请求共用一个
 * 串行队列：最小间隔 1s + 0–250ms 抖动。东财不是交易所，它是借用的公开端点，
 * 并发会把 IP 送进风控。
 *
 * @module dsh-invest-provider-eastmoney/host/detail
 */

import type {
  DetailPorts,
  DetailProvider,
  DetailQuery,
  DetailResult,
  NewsFeed,
  NewsItem,
  ProfileDocument,
  ProfileFact,
  ProfileSection,
} from 'dsh-invest';
import { DETAIL_LABEL } from '../shared/descriptor.ts';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36';
const NEWS_URL = 'https://search-api-web.eastmoney.com/search/jsonp';
const MIN_INTERVAL_MS = 1_000;
const CN_VENUES = new Set(['tencent', 'eastmoney', 'sse', 'szse']);

let chain: Promise<void> = Promise.resolve();
let lastAt = 0;

/** 测试用：清掉串行队列。 */
export function resetEastmoneyDetailQueue(): void {
  chain = Promise.resolve();
  lastAt = 0;
}

/** 等待。 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

/** 串行限流：所有东财详情请求共用。 */
async function throttled<T>(now: () => number, task: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = Math.max(0, MIN_INTERVAL_MS - (now() - lastAt));
    if (wait > 0) await sleep(wait + Math.floor(Math.random() * 250));
    lastAt = now();
    return task();
  });
  chain = run.then(() => undefined, () => undefined);
  return run;
}

/** 对象但不是数组。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 数组。 */
function arrayOf(value: unknown): readonly unknown[] | undefined {
  return Array.isArray(value) ? value : undefined;
}

/** 去 HTML 标签。 */
function plain(value: unknown): string {
  return typeof value === 'string'
    ? value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
    : '';
}

/** 6 位 A 股代码（剥掉 sh/sz 前缀）。 */
function codeOf(ticker: string): string | undefined {
  const text = ticker.trim().toLowerCase().replace(/^(sh|sz)/, '');
  if (!/^\d{6}$/.test(text)) return undefined;
  return text.startsWith('0') || text.startsWith('3') || text.startsWith('6') ? text : undefined;
}

/** 代码写法：SH/SZ + 6 位。 */
function marketCodeOf(code: string): string {
  return code.startsWith('6') ? `SH${code}` : `SZ${code}`;
}

/** 东财日期 → epoch（上海）。 */
function timeOf(raw: unknown, fallback: number): number {
  if (typeof raw !== 'string') return fallback;
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(raw.trim());
  if (match === null) return fallback;
  const time = Date.parse(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] ?? '00'}+08:00`);
  return Number.isFinite(time) ? time : fallback;
}

/** 状态码 → 失败。 */
function failureOf(status: number): DetailResult<never> | undefined {
  if (status === 404) return { ok: false, code: 'not-covered', message: '东财没有这只标的的资讯。' };
  if (status === 429) return { ok: false, code: 'rate-limited', message: '东财限速，请稍后重试。', retryable: true };
  if (status < 200 || status >= 300) {
    return { ok: false, code: 'upstream-error', message: `东财新闻返回 HTTP ${status}。`, retryable: true };
  }
  return undefined;
}

/** 解析一页新闻。 */
export function parseEastmoneyNews(body: unknown, now: number): { feed: NewsFeed; hitsTotal: number } {
  const result = recordOf(recordOf(body)?.['result']);
  const rows = arrayOf(result?.['cmsArticleWebOld']) ?? [];
  const hitsTotal = typeof body === 'object' && body !== null && typeof (body as Record<string, unknown>)['hitsTotal'] === 'number'
    ? (body as Record<string, unknown>)['hitsTotal'] as number
    : rows.length;
  const items: NewsItem[] = [];
  for (const raw of rows) {
    const item = recordOf(raw);
    if (item === undefined) continue;
    const title = plain(item['title']);
    if (title === '') continue;
    const publishedAt = timeOf(item['date'], now);
    const url = typeof item['url'] === 'string' && /^https?:\/\//i.test(item['url']) ? item['url'] : undefined;
    const summary = plain(item['content']).slice(0, 200);
    items.push({
      id: typeof item['code'] === 'string' && item['code'] !== '' ? item['code'] : `${publishedAt}-${items.length}`,
      title,
      ...(summary === '' ? {} : { summary }),
      source: plain(item['mediaName']) || '东方财富',
      publishedAt,
      ...(url === undefined ? {} : { url }),
      kind: 'news',
    });
  }
  return { feed: { items }, hitsTotal };
}


const F10 = 'https://emweb.securities.eastmoney.com/PC_HSF10';
const F10_HEADERS = { 'user-agent': UA, referer: 'https://emweb.securities.eastmoney.com/' };

/** 数字读成有限数。 */
function num(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** 文本；空值一律 undefined，避免把 null 写成 0/空串。 */
function text(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

/** 金额：亿/万/元。 */
function money(value: unknown): string {
  const number = num(value);
  if (number === undefined) return '—';
  const abs = Math.abs(number);
  if (abs >= 1e8) return `${(number / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(number / 1e4).toFixed(2)}万`;
  return number.toFixed(2);
}

/** 百分比。 */
function pct(value: unknown): string {
  const number = num(value);
  return number === undefined ? '—' : `${number.toFixed(2)}%`;
}

/** 日期只留 YYYY-MM-DD。 */
function day(value: unknown): string {
  const raw = text(value);
  return raw === undefined ? '—' : raw.slice(0, 10);
}

/** 表格单元格。 */
function cell(value: unknown): string {
  return text(value) ?? '—';
}

/** 一组 fact；空值跳过。 */
function factsOf(entries: readonly (readonly [string, unknown])[]): ProfileFact[] {
  const out: ProfileFact[] = [];
  for (const [label, raw] of entries) {
    const value = text(raw);
    if (value !== undefined) out.push({ label, value });
  }
  return out;
}

/** 从数组里取对象。 */
function rowsOf(value: unknown): Record<string, unknown>[] {
  return (Array.isArray(value) ? value : [])
    .map((one) => recordOf(one))
    .filter((one): one is Record<string, unknown> => one !== undefined);
}

/** 东财 F10 请求；失败折成 undefined + warning。 */
async function readF10(
  path: string,
  ports: DetailPorts,
  locale: 'zh' | 'en',
  warnings: string[],
  label: string,
): Promise<Record<string, unknown> | undefined> {
  try {
    const { status, body } = await throttled(ports.now, () => ports.fetchJson(`${F10}/${path}`, { headers: F10_HEADERS }));
    if (status < 200 || status >= 300) {
      warnings.push(locale === 'en' ? `${label} failed (HTTP ${status}).` : `${label}读取失败（HTTP ${status}）。`);
      return undefined;
    }
    return recordOf(body);
  } catch (error) {
    warnings.push(locale === 'en'
      ? `${label} failed: ${error instanceof Error ? error.message : String(error)}`
      : `${label}读取失败：${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

/** 构造 15 段。 */
function profileSections(
  survey: Record<string, unknown>,
  operations: Record<string, unknown> | undefined,
  shareholders: Record<string, unknown> | undefined,
  business: Record<string, unknown> | undefined,
  bonus: Record<string, unknown> | undefined,
): ProfileSection[] {
  const jbzl = rowsOf(survey['jbzl'])[0] ?? {};
  const fxxg = rowsOf(survey['fxxg'])[0] ?? {};
  const sections: ProfileSection[] = [];

  sections.push({
    id: 'overview',
    title: '公司概况',
    kind: 'facts',
    facts: factsOf([
      ['公司全称', jbzl['ORG_NAME']],
      ['证券简称', jbzl['SECURITY_NAME_ABBR']],
      ['证券代码', jbzl['SECURITY_CODE']],
      ['上市市场', jbzl['TRADE_MARKET']],
      ['证券类型', jbzl['SECURITY_TYPE']],
      ['所属行业', jbzl['EM2016']],
      ['证监会行业', jbzl['INDUSTRYCSRC1']],
      ['注册地址', jbzl['REG_ADDRESS']],
      ['办公地址', jbzl['ADDRESS']],
      ['公司网址', jbzl['ORG_WEB']],
      ['电子邮箱', jbzl['ORG_EMAIL']],
      ['联系电话', jbzl['ORG_TEL']],
      ['董事长', jbzl['CHAIRMAN']],
      ['总经理', jbzl['PRESIDENT']],
      ['董秘', jbzl['SECRETARY']],
      ['法人代表', jbzl['LEGAL_PERSON']],
      ['员工人数', jbzl['EMP_NUM']],
      ['注册资本', jbzl['REG_CAPITAL'] === undefined ? undefined : `${money(jbzl['REG_CAPITAL'])}万元`],
    ]),
  });

  sections.push({
    id: 'ipo',
    title: '发行上市',
    kind: 'facts',
    facts: factsOf([
      ['成立日期', day(fxxg['FOUND_DATE'])],
      ['上市日期', day(fxxg['LISTING_DATE'])],
      ['发行价', fxxg['ISSUE_PRICE'] === undefined ? undefined : `${money(fxxg['ISSUE_PRICE'])}元`],
      ['发行数量', cell(fxxg['TOTAL_ISSUE_NUM'])],
      ['发行市盈率', fxxg['AFTER_ISSUE_PE'] === undefined ? undefined : `${num(fxxg['AFTER_ISSUE_PE'])?.toFixed(2)}倍`],
      ['实际募集资金', fxxg['NET_RAISE_FUNDS'] === undefined ? undefined : money(fxxg['NET_RAISE_FUNDS'])],
      ['首日开盘', fxxg['OPEN_PRICE'] === undefined ? undefined : `${money(fxxg['OPEN_PRICE'])}元`],
      ['首日收盘', fxxg['CLOSE_PRICE'] === undefined ? undefined : `${money(fxxg['CLOSE_PRICE'])}元`],
      ['首日最高', fxxg['HIGH_PRICE'] === undefined ? undefined : `${money(fxxg['HIGH_PRICE'])}元`],
      ['首日换手率', fxxg['TURNOVERRATE'] === undefined ? undefined : pct(fxxg['TURNOVERRATE'])],
    ]),
  });

  const sectors = rowsOf(operations?.['ssbk']).slice(0, 12);
  if (sectors.length > 0) {
    sections.push({
      id: 'sectors',
      title: '所属板块',
      kind: 'table',
      columns: ['板块', '排名'],
      rows: sectors.map((row) => [cell(row['BOARD_NAME']), cell(row['BOARD_RANK'])]),
    });
  }

  const themes = rowsOf(operations?.['hxtc']).slice(0, 8);
  if (themes.length > 0) {
    sections.push({
      id: 'themes',
      title: '核心题材',
      kind: 'facts',
      facts: themes.map((row) => ({ label: cell(row['KEYWORD']), value: cell(row['MAINPOINT_CONTENT']) })),
    });
  }

  const finance = rowsOf(operations?.['zyzb']).slice(0, 9);
  if (finance.length > 0) {
    sections.push({
      id: 'financials',
      title: '主要财务指标',
      kind: 'table',
      columns: ['报告期', '营业收入', '营收同比', '归母净利润', '净利同比', '扣非净利', 'EPS', 'ROE', '毛利率', '净利率', '资产负债率', '每股经营现金流'],
      rows: finance.map((row) => [
        cell(row['REPORT_DATE_NAME'] ?? row['REPORT_DATE']),
        money(row['TOTALOPERATEREVE']),
        pct(row['TOTALOPERATEREVETZ']),
        money(row['PARENTNETPROFIT']),
        pct(row['PARENTNETPROFITTZ']),
        money(row['KCFJCXSYJLR']),
        cell(row['EPSJB']),
        pct(row['ROEJQ']),
        pct(row['XSMLL']),
        pct(row['XSJLL']),
        pct(row['ZCFZL']),
        cell(row['MGJYXJJE']),
      ]),
    });
  }

  const forecast = rowsOf(operations?.['yctj_chart']).slice(0, 4);
  if (forecast.length > 0) {
    sections.push({
      id: 'forecast',
      title: '盈利预测',
      kind: 'table',
      columns: ['年度', 'EPS', 'PE', '净利润', '净利润同比'],
      rows: forecast.map((row) => [
        cell(row['YEAR']),
        cell(row['EPS']),
        cell(row['PE']),
        money(row['PARENT_NETPROFIT']),
        pct(row['PARENT_NETPROFIT_RATIO']),
      ]),
    });
  }

  const opinions = rowsOf(operations?.['ybzy']).slice(0, 8);
  if (opinions.length > 0) {
    sections.push({
      id: 'opinions',
      title: '机构观点',
      kind: 'table',
      columns: ['日期', '机构', '评级', '标题'],
      rows: opinions.map((row) => [
        day(row['publish_time']),
        cell(row['source']),
        cell(row['em_rating_name'] ?? row['s_rating_name'] ?? row['rating']),
        cell(row['title']),
      ]),
    });
  }

  const holderRows = rowsOf(shareholders?.['sdltgd']);
  const holderFacts = factsOf([
    ['股东户数', shareholders?.['gdrs'] === undefined ? undefined : cell(rowsOf(shareholders['gdrs'])[0]?.['HOLDER_TOTAL_NUM'])],
    ['户均持股', shareholders?.['gdrs'] === undefined ? undefined : cell(rowsOf(shareholders['gdrs'])[0]?.['AVG_FREE_SHARES'])],
    ['控股股东', shareholders?.['sjkzr'] === undefined ? undefined : cell(rowsOf(shareholders['sjkzr'])[0]?.['HOLDER_NAME'])],
  ]);
  if (holderRows.length > 0 || holderFacts.length > 0) {
    const parts: ProfileSection[] = [];
    if (holderFacts.length > 0) parts.push({ id: 'holders-facts', title: '股东结构', kind: 'facts', facts: holderFacts });
    if (holderRows.length > 0) {
      parts.push({
        id: 'holders',
        title: '十大流通股东',
        kind: 'table',
        columns: ['排名', '名称', '持股数', '占流通股比', '增减'],
        rows: holderRows.slice(0, 10).map((row) => [
          cell(row['HOLDER_RANK']),
          cell(row['HOLDER_NAME']),
          cell(row['HOLD_NUM']),
          pct(row['FREE_HOLDNUM_RATIO']),
          cell(row['HOLD_NUM_CHANGE']),
        ]),
      });
    }
    const merged: ProfileSection = {
      id: 'shareholders',
      title: '股东结构',
      kind: 'table',
      columns: ['项目', '值'],
      rows: [
        ...holderFacts.map((fact) => [fact.label, fact.value] as const),
        ...holderRows.slice(0, 10).map((row) => [
          `${cell(row['HOLDER_RANK'])} ${cell(row['HOLDER_NAME'])}`,
          `${cell(row['HOLD_NUM'])} / ${pct(row['FREE_HOLDNUM_RATIO'])}`,
        ] as const),
      ],
    };
    if (merged.kind === 'table') sections.push(merged);
  }

  const dividends = rowsOf(bonus?.['fhyx']).slice(0, 6);
  if (dividends.length > 0) {
    sections.push({
      id: 'dividends',
      title: '分红送转',
      kind: 'table',
      columns: ['公告日期', '分配方案', '进度', '股权登记日', '除权除息日'],
      rows: dividends.map((row) => [
        day(row['NOTICE_DATE']),
        cell(row['IMPL_PLAN_PROFILE']),
        cell(row['ASSIGN_PROGRESS']),
        day(row['EQUITY_RECORD_DATE']),
        day(row['EX_DIVIDEND_DATE']),
      ]),
    });
  }

  const businessRows = rowsOf(business?.['zygcfx']);
  if (businessRows.length > 0) {
    const latest = businessRows[0]?.['REPORT_DATE'];
    const rows = businessRows
      .filter((row) => row['REPORT_DATE'] === latest)
      .slice(0, 12);
    sections.push({
      id: 'business',
      title: '主营构成',
      kind: 'table',
      columns: ['类型', '项目', '收入', '占比', '毛利率'],
      rows: rows.map((row) => [
        cell(row['MAINOP_TYPE']),
        cell(row['ITEM_NAME']),
        money(row['MAIN_BUSINESS_INCOME']),
        pct(row['MBI_RATIO']),
        pct(row['GROSS_RPOFIT_RATIO']),
      ]),
    });
  }

  const review = rowsOf(business?.['jyps'])[0]?.['BUSINESS_REVIEW'];
  if (text(review) !== undefined) {
    sections.push({ id: 'review', title: '经营评述', kind: 'text', text: text(review)! });
  }

  const notices = rowsOf(operations?.['zxgg']).slice(0, 5);
  if (notices.length > 0) {
    sections.push({
      id: 'notices',
      title: '最新公告',
      kind: 'table',
      columns: ['日期', '标题'],
      rows: notices.map((row) => [day(row['notice_date']), cell(row['title'])]),
    });
  }

  const profile = text(jbzl['ORG_PROFILE']);
  if (profile !== undefined) {
    sections.push({ id: 'profile', title: '公司简介', kind: 'text', text: profile });
  }

  const scope = text(jbzl['BUSINESS_SCOPE']) ?? text(rowsOf(business?.['zyfw'])[0]?.['BUSINESS_SCOPE']);
  if (scope !== undefined) {
    sections.push({ id: 'scope', title: '经营范围', kind: 'text', text: scope });
  }

  const features = rowsOf(operations?.['tszb']).slice(0, 5);
  if (features.length > 0) {
    sections.push({
      id: 'features',
      title: '特色指标',
      kind: 'table',
      columns: ['指标', '值', '单位', '来源'],
      rows: features.map((row) => [cell(row['INDICATOR_NAME']), cell(row['VALUE']), cell(row['UNIT']), cell(row['SOURCE'])]),
    });
  }

  return sections;
}

/** 东财个股新闻 + F10 provider。 */
export function eastmoneyDetailProvider(): DetailProvider {
  return {
    id: 'eastmoney:stock',
    label: DETAIL_LABEL,
    priority: 100,
    accepts: ({ venue, ticker }) => CN_VENUES.has(venue.toLowerCase()) && codeOf(ticker) !== undefined,
    async profile(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<ProfileDocument>> {
      const code = codeOf(query.ticker);
      if (code === undefined) {
        return { ok: false, code: 'not-covered', message: '东财只提供沪深 A 股的简况。' };
      }
      const marketCode = marketCodeOf(code);
      const warnings: string[] = [];
      const survey = await readF10(`CompanySurvey/PageAjax?code=${marketCode}`, ports, query.locale, warnings, '公司概况');
      if (survey === undefined) {
        return { ok: false, code: 'upstream-error', message: '东财简况读取失败，请重试。', retryable: true };
      }
      const operations = await readF10(`OperationsRequired/PageAjax?code=${marketCode}`, ports, query.locale, warnings, '财务/公告');
      const shareholders = await readF10(`ShareholderResearch/PageAjax?code=${marketCode}`, ports, query.locale, warnings, '股东');
      const business = await readF10(`BusinessAnalysis/PageAjax?code=${marketCode}`, ports, query.locale, warnings, '主营');
      const bonus = await readF10(`BonusFinancing/PageAjax?code=${marketCode}`, ports, query.locale, warnings, '分红');
      const jbzl = rowsOf(survey['jbzl'])[0] ?? {};
      const title = text(jbzl['SECURITY_NAME_ABBR']) ?? code;
      const subtitle = [text(jbzl['SECURITY_CODE']), text(jbzl['EM2016'])].filter((one): one is string => one !== undefined).join(' · ');
      return {
        ok: true,
        asOf: ports.now(),
        data: {
          title,
          ...(subtitle === '' ? {} : { subtitle }),
          sections: profileSections(survey, operations, shareholders, business, bonus),
          ...(warnings.length === 0 ? {} : { warnings }),
        },
      };
    },
    async news(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<NewsFeed>> {
      const code = codeOf(query.ticker);
      if (code === undefined) {
        return { ok: false, code: 'not-covered', message: '东财只提供沪深 A 股的资讯。' };
      }
      const pageSize = Math.max(1, Math.min(20, Math.floor(query.limit ?? 20)));
      const pageIndex = Math.max(1, Number(query.cursor ?? '1') || 1);
      const inner = JSON.stringify({
        uid: '',
        keyword: code,
        type: ['cmsArticleWebOld'],
        client: 'web',
        clientType: 'web',
        clientVersion: 'curr',
        param: {
          cmsArticleWebOld: {
            searchScope: 'default',
            sort: 'default',
            pageIndex,
            pageSize,
            preTag: '',
            postTag: '',
          },
        },
      });
      const url = `${NEWS_URL}?cb=&param=${encodeURIComponent(inner)}`;
      try {
        const { status, body } = await throttled(ports.now, () => ports.fetchJson(url, {
          headers: { 'user-agent': UA, referer: 'https://so.eastmoney.com/' },
        }));
        const failed = failureOf(status);
        if (failed !== undefined) return failed;
        const parsed = parseEastmoneyNews(body, ports.now());
        const nextCursor = pageIndex * pageSize < parsed.hitsTotal
          ? String(pageIndex + 1)
          : undefined;
        const newest = parsed.feed.items.length === 0
          ? ports.now()
          : Math.max(...parsed.feed.items.map((item) => item.publishedAt));
        return {
          ok: true,
          data: { items: parsed.feed.items, ...(nextCursor === undefined ? {} : { nextCursor }) },
          asOf: newest,
        };
      } catch (error) {
        return {
          ok: false,
          code: 'upstream-error',
          message: error instanceof Error ? error.message : String(error),
          retryable: true,
        };
      }
    },
  };
}
