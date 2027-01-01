import { mkdir, writeFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
import { appUrl } from '../../support/env.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';
import { CARD_SCENES } from '../../../packages/dsh-invest-market/src/client/card-scenes.ts';
import { CATEGORY_META } from '../../../packages/dsh-invest-market/src/client/category-meta.ts';

const segments: Record<string, string[]> = {
  'a-share': 'sectors stocks review breaks down ladder skyrocket monitor signals hotReason hotPast tradingDays lhb ipo'.split(' '),
  hk: ['hkFilings', 'hkOffers'],
  etf: 'otc managers performance drawdowns navLatest navHistory navVolatility fundIndicators positionsGroup industries stockDates bondDates holders topHolders reports fundIncome fundBalance payouts fundNews distribution quota quotaList'.split(' '),
  futures: 'main basis catalog futContracts continuous secondary commodities plates positionList brokers'.split(' '),
  options: ['contracts', 'chain'],
};

type Params = Record<string, unknown>;
type Result = { status: string; rows?: number; missing?: number; date?: string };
type Read = Result & { scene: string; params: Params; source?: string };
type Candidate = { source: string; lastError?: { code: string; evidence?: string } | null };
type Scene = { id: string; candidates: Candidate[] };
const ids = new Set(CATEGORY_META.flatMap(tab => tab.datasets));

function summary(value: unknown): Result {
  if (!value || typeof value !== 'object') return { status: 'empty' };
  const data = value as Params;
  const list = [data.rows, data.quotes, data.points, data.series, data.items, data.readings, data.days].find(Array.isArray);
  const rows = Array.isArray(data.gainers) && Array.isArray(data.losers)
    ? data.gainers.length + data.losers.length : list?.length;
  const missing = Array.isArray(data.unavailable) ? data.unavailable.length : undefined;
  const day = data.date ?? data.tradeDate;
  const date = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined;
  return { status: rows === 0 || !Object.keys(data).length ? 'empty' : 'ok', rows, missing, date };
}

// 旁听真实浏览器收发，保留订阅参数、帧来源和数量，不存行情正文、请求头或错误原文。
function observe(page: Page) {
  const reads: Read[] = [];
  page.on('websocket', socket => {
    if (!socket.url().includes('/dsh-invest/mux')) return;
    const requests = new Map<string, Read>();
    socket.on('framesent', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const f = JSON.parse(payload);
      if (f.ch !== 'sub' || f.kind !== 'dataset' || !f.key.scene || !ids.has(f.key.dataset)) return;
      const read = { scene: f.key.dataset, params: f.key.params ?? {}, status: 'pending' };
      requests.set(f.id, read);
      reads.push(read);
    });
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const f = JSON.parse(payload);
      const read = requests.get(f.id);
      if (!read) return;
      if (f.ch === 'frame') {
        Object.assign(read, summary(f.payload), { source: f.source });
        if (f.stale) read.status = 'stale';
      } else if (f.ch === 'err' && read.status !== 'ok') read.status = f.code;
    });
  });
  return reads;
}

async function visitTabs(page: Page) {
  const reads = observe(page);
  await openMarket(page);
  const visits = [];
  let start = 0;
  async function settle(from = start) {
    // 允许首帧前的订阅批处理，以及过期快照后的后台刷新。
    await page.waitForTimeout(450);
    const now = Date.now();
    while (reads.slice(from).some(r => {
      const elapsed = Date.now() - now;
      if (r.status === 'stale') return elapsed < 10_000;
      return r.status === 'pending' && elapsed < (r.scene === 'market:a-share-heat' ? 100_000 : 48_000);
    })) {
      await page.waitForTimeout(400);
    }
  }
  for (const tab of CATEGORY_META) {
    const panel = await openMarketTab(page, tab.id);
    for (const part of ['', ...(segments[tab.id] ?? [])]) {
      if (part) await panel.locator('[data-segment="' + part + '"]').first().click();
      await settle();
      if (tab.id === 'global' && !part) {
        // 共享 scene 会在最后一张卡滚出视口时退订。逐张访问并等候首帧。
        for (const [id, scenes] of Object.entries(CARD_SCENES)) {
          if (!id.startsWith('global.') || scenes.every(scene => reads.slice(start).some(r => r.scene === scene))) continue;
          const card = panel.locator('[data-module-slot="' + id + '"]');
          const from = reads.length;
          await card.evaluate(el => el.scrollIntoView({ block: 'center' }));
          await settle(from);
          if (id === 'global.metalPositions') {
            const next = reads.length;
            await card.locator('.dsh-invest-market-filters button').nth(1).click();
            await settle(next);
          }
        }
      }
      // 盘后热力图首轮可能遇到 TCP 会话中断。只走一次页面重试，保留两次的帧记录。
      if (tab.id === 'a-share' && !part) {
        for (const kind of ['flows', 'mood', 'linkage', 'money', 'bonds']) {
          await panel.locator('[data-section="' + kind + '"]').scrollIntoViewIfNeeded();
        }
        await settle();
        const from = reads.length;
        for (const kind of ['flows', 'money']) {
          await panel.locator('[data-section="' + kind + '"] .dsh-invest-market-signal-options button').nth(1).click();
        }
        await settle(from);
        const money = panel.locator('[data-section="money"] .dsh-invest-market-signal-options');
        await money.first().locator('button').nth(2).click();
        await settle(from);
        await money.nth(1).locator('button').first().click();
        await settle(from);
        const heat = panel.locator('[data-module-slot="a-share.heat"]');
        const retry = heat.locator('[data-error-code="upstream-error"] button').first();
        if (await retry.isVisible()) {
          const from = reads.length;
          await retry.click();
          await settle(from);
        }
        if (reads.some(r => r.scene === 'market:a-share-heat' && r.status === 'ok')) {
          await expect(heat.locator('.dsh-invest-market-tree').first()).toBeVisible();
        }
      }
      if (!part && (tab.id === 'a-share' || tab.id === 'etf')) {
        const expand = panel.locator('[data-period-returns] button[aria-expanded=false]').first();
        if (await expand.count()) {
          const from = reads.length;
          await expand.click();
          await settle(from);
        }
      }
      if (part === 'otc') {
        const input = panel.locator('form input[type=search]').first();
        for (const text of ['沪深300', '000001']) {
          await input.fill(text);
          const from = reads.length;
          await input.press('Enter');
          await settle(from);
        }
      }
      const cards = await panel.locator('[data-module-slot]').evaluateAll(nodes => nodes.map(n => ({
        id: n.getAttribute('data-module-slot'),
        scenes: n.getAttribute('data-scenes')?.split(' ') ?? [],
        errors: [...n.querySelectorAll('[data-error-code]')].map(e => e.getAttribute('data-error-code')),
      })));
      visits.push({ tab: tab.id, part, cards, reads: reads.slice(start) });
      start = reads.length;
    }
    console.info(tab.id, reads.length, 'subscriptions so far');
  }
  return { visits, reads };
}

async function probe(page: Page, base: string, source: string, params: Params): Promise<Result> {
  try {
    const response = await page.request.get(base + 'datasets/' + encodeURIComponent(source), {
      params: { params: JSON.stringify(params) }, timeout: 100_000,
    });
    const body = await response.json();
    if (body.ok) return summary(body.data);
    const message = String(body.error?.message);
    const http = /HTTP (401|403|429|5\d\d)/i.exec(message);
    return { status: http ? 'http-' + http[1] : /超时|timeout/i.test(message)
      ? 'timeout' : body.error?.code ?? 'unknown-error' };
  } catch {
    return { status: 'transport-error' };
  }
}

// GET /datasets 不经过 scene 的 supports。使用对应市场和榜单的真实参数，避开不支持的组合。
function supported(source: string, params: Params) {
  if (['cnindex:index-valuation', 'tushare:index-valuation'].includes(source)) return params.market === 'cn';
  if (source === 'binance:top-tickers') return params.sort !== 'market_cap';
  return true;
}

async function checkCandidates(page: Page, base: string, sources: Map<string, string[]>, reads: Read[]) {
  const groups = new Map<string, Read[]>();
  for (const scene of ids) {
    const queries = reads.filter(r => r.scene === scene).map(r => r.params);
    for (const source of sources.get(scene) ?? []) {
      const provider = source.split(':')[0]!;
      const group = groups.get(provider) ?? [];
      groups.set(provider, group);
      // 板块卡默认只展示行业。同一只读入口也支持概念板块。
      const params = queries.map(p => source === 'sina:concept-boards' && scene === 'market:sector-flow'
        ? { ...p, boardType: 'concept' } : p);
      const unique = new Map(params.filter(p => supported(source, p)).map(p => [JSON.stringify(p), p]));
      if (!unique.size) group.push({ scene, source, params: {}, status: queries.length ? 'out-of-scope' : 'not-opened' });
      for (const p of unique.values()) group.push({ scene, source, params: p, status: 'pending' });
    }
  }
  const queue = [...groups.values()].sort((a, b) => b.length - a.length);
  // 同一供应商串行。多个场景共用的原始 dataset 只请求一次。
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (queue.length) {
      const group = queue.shift()!;
      const seen = new Map<string, Result>();
      for (const row of group) {
        if (row.status !== 'pending') continue;
        const key = row.source + JSON.stringify(row.params);
        const result = seen.get(key) ?? await probe(page, base, row.source!, row.params);
        seen.set(key, result);
        Object.assign(row, result);
      }
    }
  }));
  return [...groups.values()].flat();
}

function cardReads(id: string, scenes: readonly string[], reads: Read[]) {
  const [tab, name] = id.split('.');
  return reads.filter(r => {
    if (!scenes.includes(r.scene)) return false;
    if (tab === 'global' && r.scene === 'market:index-valuation') return r.params.market === 'hk' || r.params.market === 'us';
    if (id === 'global.coins' && r.scene === 'market:crypto-top') return r.params.sort === 'volume';
    if (r.scene === 'market:index-valuation') {
      if (tab === 'a-share') return r.params.market === 'cn';
      const index: Record<string, string> = { 'hk.hsi': 'HSI', 'hk.hstech': 'HSTECH', 'us.spx': '.INX', 'us.ixic': '.IXIC' };
      return r.params.market === tab && r.params.index === index[id];
    }
    if (r.params.sort) return r.params.sort === (name === 'flow' ? 'amount' : name!.replace('-', '_'));
    return true;
  });
}

test('行情每个分类、卡片订阅和候选数据集均走真实上游', async ({ page }) => {
  test.skip(process.env.DSH_E2E_MARKET_LIVE !== '1', '需要 DSH_E2E_MARKET_LIVE=1');
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.name));
  const base = new URL(appUrl()).origin + '/dsh-invest/';
  await page.request.get(appUrl());
  // 首次选源之前取完整候选，含未配置、暂不可用的源。
  const ledger: Scene[] = (await (await page.request.get(base + 'scenes')).json()).data.scenes;
  const sources = new Map(ledger.map(s => [s.id, s.candidates.map(c => c.source)]));
  const { visits, reads } = await visitTabs(page);
  const cards = Object.entries(CARD_SCENES).map(([id, scenes]) => ({
    id, scenes, reads: cardReads(id, scenes, reads),
  }));
  const after: Scene[] = (await (await page.request.get(base + 'scenes')).json()).data.scenes;
  const failures = after.filter(s => ids.has(s.id)).flatMap(s => s.candidates.flatMap(c => c.lastError
    ? [{ scene: s.id, source: c.source, code: c.lastError.code, evidence: c.lastError.evidence }] : []));
  const datasets = await checkCandidates(page, base, sources, reads);
  // 资金流聚合器在 host 侧读取交易所截面，浏览器不会为每个输入另开订阅。
  const day = reads.find(r => r.scene === 'market:etf-flow' && r.date)?.date;
  const inputs: Read[] = [];
  if (day) {
    const paramsByScene = {
      'market:etf-shares-sh': { date: day },
      'market:etf-shares-sz': { date: 'latest' },
      'market:trading-calendar': { month: day.slice(0, 7) },
    };
    for (const [scene, params] of Object.entries(paramsByScene)) {
      for (const source of sources.get(scene) ?? []) {
        inputs.push({ scene, source, params, ...await probe(page, base, source, params) });
      }
    }
  }
  const dir = 'artifacts/market-live/';
  const file = process.env.HTTP_PROXY || process.env.http_proxy ? 'proxied.json' : 'direct.json';
  await mkdir(dir, { recursive: true });
  await writeFile(dir + file, JSON.stringify({ visits, cards, datasets, inputs, failures }, null, 2));
  console.info('Checked', visits.length, 'views,', cards.length, 'cards,', ids.size, 'scenes,',
    datasets.length, 'candidate queries. Report in', dir + file);
  expect(errors).toEqual([]);
  expect([...ids].filter(id => !sources.get(id)?.length)).toEqual([]);
  expect(reads.filter(r => r.source && !sources.get(r.scene)?.includes(r.source))).toEqual([]);
  const slots = visits.flatMap(v => v.cards);
  // 缺凭据时组件会在收到 unconfigured 后主动卸载。仍核对下面的订阅，不要求隐藏的卡片留在 DOM 中。
  expect(cards.filter(c => {
    const slot = slots.find(s => s.id === c.id);
    return slot ? slot.scenes.join() !== c.scenes.join() : c.reads.some(r => r.status !== 'unconfigured');
  }).map(c => c.id)).toEqual([]);
  expect(cards.flatMap(c => c.scenes.filter(s => !c.reads.some(r => r.scene === s)).map(s => c.id + '/' + s))).toEqual([]);
  expect([...datasets, ...inputs].filter(d => ['transport-error', 'bad-request', 'unknown-error', 'pending'].includes(d.status))).toEqual([]);
  expect(reads.filter(r => r.status === 'pending')).toEqual([]);
  expect(reads.some(r => r.status === 'ok')).toBe(true);
  if (day) expect(inputs.length).toBeGreaterThanOrEqual(4);
  if (process.env.DSH_E2E_MARKET_STRICT === '1') {
    expect(reads.filter(r => r.status !== 'ok')).toEqual([]);
    expect([...datasets, ...inputs].filter(d => d.status !== 'ok')).toEqual([]);
  }
});
