import type { DatasetProvider, EgressPort, QuoteFacet, QuoteRow, QuoteTarget } from 'dsh-invest';
import {
  isSinaBoard, SINA_BOARD_QUOTE_DATASET, SINA_CONCEPT_BOARDS_URL, SINA_SECTOR_BOARDS_URL, USER_AGENT,
  type SinaSectorRow,
} from '../shared/datasets.ts';
import { DatasetError, gbkText } from './datasets.ts';
import { parseSectorBoards } from './home-sources.ts';

function urlOf(board: string) {
  return board.startsWith('gn_') ? SINA_CONCEPT_BOARDS_URL : SINA_SECTOR_BOARDS_URL;
}

// Both endpoints publish a full cross-section. Even the last-ranked board must be addressable.
async function snapshot(port: EgressPort, url: string) {
  const response = await port.fetchJson(url, {
    binary: true, headers: { 'user-agent': USER_AGENT, referer: 'https://stock.finance.sina.com.cn/' },
  });
  if (response.status === 429) throw new DatasetError('rate-limited', '新浪板块报价被限速');
  if (response.status !== 200 || !response.bytes?.length) throw new DatasetError('upstream-error', '新浪板块报价读取失败');
  const { rows } = parseSectorBoards(gbkText(response.bytes), Infinity);
  return new Map(rows.map(row => [row.code, row]));
}

export function boardQuoteDataset(): DatasetProvider {
  return {
    id: SINA_BOARD_QUOTE_DATASET,
    title: { zh: '新浪板块报价', en: 'Sina board quote' },
    description: { zh: '板块均价、涨跌幅、成交额和领涨股', en: 'Average price, change, turnover and leading stock' },
    minIntervalMs: 60_000,
    cacheTtlMs: 60_000,
    params: { board: { type: 'string', description: '新浪行业或概念代码，区分大小写' } },
    classifyError: error => error instanceof DatasetError && error.code !== 'bad-args' ? error.code : undefined,
    async read({ params, port }) {
      const board = params['board'];
      if (!isSinaBoard(board)) throw new DatasetError('bad-args', '无效的新浪板块代码');
      const row = (await snapshot(port, urlOf(board))).get(board);
      if (!row) throw new DatasetError('not-covered', '新浪没有返回该板块');
      return row;
    },
  };
}

export function boardQuoteFacet(): QuoteFacet {
  return {
    caps: { fields: ['amount'] },
    async quote(targets, port) {
      const groups = new Set(targets.filter(t => isSinaBoard(t.ticker)).map(t => urlOf(t.ticker)));
      const quotes = new Map<string, SinaSectorRow>();
      const batches = await Promise.allSettled([...groups].map(url => snapshot(port, url)));
      for (const batch of batches) {
        if (batch.status === 'fulfilled') {
          for (const [code, row] of batch.value) quotes.set(code, row);
        }
      }
      if (!quotes.size && batches[0]?.status === 'rejected') throw batches[0].reason;
      const rows: QuoteRow[] = [];
      const missing: QuoteTarget[] = [];
      const asOf = Date.now();
      for (const target of targets) {
        const row = quotes.get(target.ticker);
        if (!row?.price) missing.push(target);
        else rows.push({ ...target, price: row.price, pct: row.changePct, timestamp: asOf,
          ...(row.amount == null ? {} : { amount: row.amount }) });
      }
      return { rows, asOf, missing };
    },
  };
}
