import type { DetailFacet } from 'dsh-invest';
import type { BaoClient } from './client.ts';
import { stockCode, type Exchange } from './market.ts';

export function detailOf(client: BaoClient, venue: string, exchange: Exchange): DetailFacet {
  return {
    caps: { sections: ['profile'], planes: ['stock:cn'] },
    accepts(ref) {
      return ref.venue === venue && (!ref.family || ref.family === 'stock')
        && (!ref.assetClass || ref.assetClass === 'equity') && (!ref.market || ref.market === 'stock')
        && stockCode(ref.symbol)?.startsWith(exchange + '.') === true;
    },
    async profile(query, ports) {
      const code = stockCode(query.ticker);
      const zh = query.locale === 'zh';
      const row = code?.startsWith(exchange + '.')
        ? (await client.market(ports, 'query_stock_basic', [code, ''])).find(r => r.code === code && r.type === '1')
        : undefined;
      if (!row || !code) return { ok: false, code: 'not-covered', message: zh ? '没有该股资料' : 'No listing data' };
      const facts = [{ label: zh ? '证券代码' : 'Symbol', value: code }];
      if (row.status === '1' || row.status === '0') {
        facts.push({ label: zh ? '上市状态' : 'Status', value: row.status === '1'
          ? (zh ? '在市' : 'Listed') : (zh ? '退市' : 'Delisted') });
      }
      if (row.ipoDate) facts.push({ label: zh ? '上市日期' : 'Listed on', value: row.ipoDate });
      if (row.outDate) facts.push({ label: zh ? '退市日期' : 'Delisted on', value: row.outDate });
      // 退市股常无现行行业分类。独立查询失败时仍保留可用的上市资料。
      const industry = row.status === '0' ? undefined : await client.market(ports, 'query_stock_industry', [code, ''])
        .then(rows => rows.find(r => r.code === code), () => undefined);
      if (industry?.industry) facts.push({ label: zh ? '行业' : 'Industry', value: industry.industry });
      if (industry?.industryClassification) {
        facts.push({ label: zh ? '分类标准' : 'Classification', value: industry.industryClassification });
      }
      return {
        ok: true, asOf: ports.now(),
        data: {
          title: row.code_name || code, subtitle: code + ' · BaoStock',
          sections: [{ id: 'baostock.listing', kind: 'facts', title: zh ? '上市资料' : 'Listing', facts }],
        },
      };
    },
  };
}
