/** F10 的行业、板块、基金和指数关系。只用当前简况与已知目录，不额外拉行情。 */
import type { ProfileLink } from 'dsh-invest';
import { staticTicker } from './static-catalog.ts';
import { eastmoneySymbolOf } from './symbol.ts';

export function boardLink(name: string, code?: string): ProfileLink | null {
  // ssbk 的 BOARD_CODE 会省掉 BK 以及前导零，如 438 → BK0438。
  const ticker = code === undefined
    ? staticTicker('eastmoney.board', name)
    : /^(?:BK)?\d{1,4}$/i.test(code) ? 'BK' + code.replace(/^BK/i, '').padStart(4, '0') : undefined;
  if (!ticker || ticker === 'BK0000' || !name || name === '—') return null;
  return { text: name, name, venue: 'eastmoney.board', ticker, template: 'market:board' };
}

export function industryLinks(value: string | undefined, boards: readonly (ProfileLink | null)[]): ProfileLink[] {
  // 分类路径和板块并非同一棵树。优先全名，带层级尾标的板块只认对应层级。
  const links: ProfileLink[] = [];
  value?.split('-').forEach((part, index) => {
    const text = part.trim();
    if (!text) return;
    const level = ['Ⅰ', 'Ⅱ', 'Ⅲ'][index];
    const board = boards.find((one) => one?.name === text)
      ?? boards.find((one) => level && one?.name === text + level)
      ?? boardLink(text);
    if (board) links.push({ ...board, text });
  });
  return links;
}

export function indexLink(code: string | undefined, name: string | undefined): ProfileLink | undefined {
  const ticker = code ?? (name && staticTicker('eastmoney.index', name.replace(/指数$/, '')))
    ?? (name && staticTicker('eastmoney.index', name));
  if (!ticker) return undefined;
  // 与行情页的 A 股指数入口一致，显式区分沪深，避免 000001 误入个股。
  const base = { text: name ?? ticker, name: name ?? ticker, template: 'index' };
  if (/^399\d{3}$/.test(ticker)) return { ...base, venue: 'tencent.index', ticker: 'sz' + ticker };
  if (/^000\d{3}$/.test(ticker)) return { ...base, venue: 'tencent.index', ticker: 'sh' + ticker };
  if (/^BK\d{4}$/i.test(ticker)) return boardLink(base.name, ticker) ?? undefined;
  if (staticTicker('eastmoney.index.world', base.name) === ticker) {
    return { ...base, venue: 'eastmoney.index.world', ticker, template: 'market:index' };
  }
  return undefined;
}

// 十大流通股东经常只给“托管人-基金全称”。没有代码时限于核对过的场内基金全称。
const listedFunds = new Map([
  ['华泰柏瑞沪深300交易型开放式指数证券投资基金', '510300'],
  ['中证500交易型开放式指数证券投资基金', '510500'],
]);

export function holderLink(holder: string, code?: string): ProfileLink | null {
  const name = holder.split(/[-－]/).at(-1)?.trim();
  if (!name) return null;
  const ticker = code ?? listedFunds.get(name);
  if (!ticker) return null;
  const venue = ticker.startsWith('5') ? 'eastmoney.sh.etf' : 'eastmoney.sz.etf';
  if (!eastmoneySymbolOf(venue, ticker)) return null;
  return { text: name, name, venue, ticker, template: 'market:etf' };
}
