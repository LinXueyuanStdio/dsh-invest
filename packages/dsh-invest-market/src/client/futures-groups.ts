import type { QuoteBoardGroup } from './components/modules/quote-board.tsx';
import type { DictKey } from './i18n.ts';

function group(id: string, ids: readonly string[]): QuoteBoardGroup {
  return { id, titleKey: `futures.${id}` as DictKey, ids };
}

// 夜盘是跨板块的品种集合，不表示当前正在交易。
export const NIGHT = group('night', [
  'ma', 'ag', 'cu', 'au', 'sc', 'fu', 'lu', 'rb', 'hc', 'al', 'zn', 'pb', 'ni', 'sn', 'ru', 'i',
  'm', 'y', 'p', 'ta', 'fg', 'sa', 'bu', 'ss', 'sp', 'bc', 'nr', 'ao', 'ad', 'br', 'op', 'cm', 'a', 'b', 'c', 'cs',
  'j', 'jm', 'eg', 'pp', 'l', 'v', 'eb', 'pg', 'sr', 'cf', 'oi', 'rm',
]);
export const FEATURED = group('featured', ['au', 'ag', 'cu', 'sc', 'lc', 'lh']);

// 每组前三个是首屏品种。两种视角的排序独立，使用相同的快照 id。
export const FUTURES_GROUPS = {
  domestic: {
    exchange: [
      group('cffex', ['if', 'ic', 'ih', 'im', 't', 'tf', 'ts', 'tl']),
      group('shfe', ['ag', 'au', 'cu', 'al', 'zn', 'pb', 'ni', 'sn', 'ss', 'hc', 'ao', 'rb', 'bu', 'fu', 'ru', 'sp', 'ad', 'br', 'op', 'cm']),
      group('czce', ['fg', 'sa', 'sh', 'ta', 'ma', 'sr', 'cf', 'oi', 'rm', 'pk', 'ap', 'ur', 'pf', 'pr', 'sm', 'sf', 'cj', 'cy', 'pl', 'px', 'rs', 'so']),
      group('dce', ['i', 'm', 'y', 'p', 'c', 'cs', 'a', 'b', 'j', 'jm', 'eg', 'pp', 'l', 'v', 'jd', 'lh', 'eb', 'pg']),
      group('gfex', ['lc', 'ps', 'gsi', 'pt', 'pd', 'li']),
      group('ine', ['sc', 'lu', 'nr', 'bc', 'ec']),
    ],
    sector: [
      group('energy', ['fu', 'lu', 'sc', 'fg', 'sa', 'sh', 'ru', 'ta', 'ma', 'ur', 'pf', 'pr', 'eg', 'pp', 'l', 'v', 'eb', 'pg', 'nr', 'bu', 'sp', 'br', 'op', 'cm', 'pl', 'px']),
      group('steel', ['hc', 'i', 'rb', 'j', 'jm', 'ss', 'sm', 'sf']),
      group('precious', ['ag', 'au', 'pt', 'pd']),
      group('base', ['cu', 'al', 'zn', 'pb', 'ni', 'sn', 'ao', 'bc', 'ad']),
      group('battery', ['lc', 'ps', 'gsi', 'li']),
      group('agri', ['m', 'y', 'p', 'c', 'cs', 'a', 'b', 'jd', 'lh', 'sr', 'cf', 'oi', 'rm', 'pk', 'ap', 'cj', 'cy', 'rs', 'so']),
      group('index', ['if', 'ic', 'ih', 'im']),
      group('bond', ['t', 'tf', 'ts', 'tl']),
      group('shipping', ['ec']),
    ],
  },
  overseas: {
    exchange: [
      group('cme', ['es', 'nq']),
      group('nymex', ['cl', 'ho', 'ng', 'xpt', 'xpd']),
      group('comex', ['gc', 'si', 'hg']),
      group('cbot', ['corn', 'meal', 'soy', 'bo', 'wheat', 'ym']),
      group('iceEurope', ['oil', 'gasoil']),
      group('iceUs', ['ct', 'kc', 'cc']),
      group('lme', ['lal', 'lcu', 'lzn', 'lni', 'lpb', 'lsn']),
      group('sgx', ['a50']),
      group('hkex', ['hsiF']),
      group('other', ['nkF']),
    ],
    sector: [
      group('precious', ['gc', 'xpt', 'si', 'xpd']),
      group('energy', ['oil', 'cl', 'gasoil', 'ho', 'ng']),
      group('base', ['hg', 'lal', 'lcu', 'lzn', 'lni', 'lpb', 'lsn']),
      group('index', ['es', 'nq', 'ym', 'a50', 'hsiF', 'nkF']),
      group('agri', ['corn', 'meal', 'soy', 'bo', 'wheat', 'ct', 'kc', 'cc']),
    ],
  },
} as const;
