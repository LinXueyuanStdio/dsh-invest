import type { QuoteBoardGroup } from './components/modules/quote-board.tsx';
import type { DictKey } from './i18n.ts';

function group(id: string, ids: readonly string[]): QuoteBoardGroup {
  return { id, titleKey: `futures.${id}` as DictKey, ids };
}

// 每组前三个是首屏品种。两种视角的排序独立，使用相同的快照 id。
export const FUTURES_GROUPS = {
  domestic: {
    exchange: [
      group('cffex', ['if', 'ic', 'ih', 'im', 't', 'tf', 'ts', 'tl']),
      group('shfe', ['ag', 'au', 'cu', 'al', 'zn', 'pb', 'ni', 'sn', 'ss', 'hc', 'ao', 'rb', 'bu', 'fu', 'ru', 'sp']),
      group('czce', ['fg', 'sa', 'sh', 'ta', 'ma', 'sr', 'cf', 'oi', 'rm', 'pk', 'ap', 'ur', 'pf', 'sm', 'sf']),
      group('dce', ['i', 'm', 'y', 'p', 'c', 'cs', 'a', 'b', 'j', 'jm', 'eg', 'pp', 'l', 'v', 'jd', 'lh', 'eb', 'pg']),
      group('gfex', ['lc', 'ps', 'gsi']),
      group('ine', ['sc', 'lu', 'nr', 'bc', 'ec']),
    ],
    sector: [
      group('precious', ['ag', 'au']),
      group('base', ['cu', 'al', 'zn', 'pb', 'ni', 'sn', 'ao', 'bc']),
      group('energy', ['sc', 'fg', 'sa', 'sh', 'ru', 'ta', 'ma', 'ur', 'pf', 'eg', 'pp', 'l', 'v', 'eb', 'pg', 'nr', 'lu', 'bu', 'fu', 'sp']),
      group('battery', ['lc', 'ps', 'gsi']),
      group('steel', ['i', 'rb', 'hc', 'j', 'jm', 'ss', 'sm', 'sf']),
      group('agri', ['m', 'y', 'p', 'c', 'cs', 'a', 'b', 'jd', 'lh', 'sr', 'cf', 'oi', 'rm', 'pk', 'ap']),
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
