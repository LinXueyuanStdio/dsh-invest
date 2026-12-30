/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import type { EgressPort } from 'dsh-invest';
import { parseSinaLockupPage, sinaDatasets } from '../src/host/datasets.ts';
import { SINA_LOCKUP_DATASET } from '../src/shared/datasets.ts';

/** 一张与新浪 `dataTable` 同构的页面样板（页面真实是 GBK，本用例只解析已解码文本）。 */
const PAGE = `<div id="divContainer"><table class="list_table" id="dataTable">
<thead><tr class="head"><td>代码</td><td>名称</td><td>解禁日期</td><td>解禁数量(万股)</td><td>解禁股流通市值(亿元)</td><td>上市批次</td><td>公告日期</td></tr></thead>
<tr>
  <td><a href="http://biz.finance.sina.com.cn/suggest/lookup_n.php?country=stock&q=603135" target="_blank">603135</a></td>
  <td><a href="http://biz.finance.sina.com.cn/suggest/lookup_n.php?country=stock&q=603135" target="_blank">中重科技</a></td>
  <td>2027-01-08</td>
  <td>187.64</td>
  <td>0.1771</td>
  <td>5</td>
  <td>2026-01-29</td>
</tr>
<tr>
  <td><a href="http://biz.finance.sina.com.cn/suggest/lookup_n.php?country=stock&q=301292" target="_blank">301292</a></td>
  <td><a href="http://biz.finance.sina.com.cn/suggest/lookup_n.php?country=stock&q=301292" target="_blank">海科新源</a></td>
  <td>2027-01-08</td>
  <td>13,652.56</td>
  <td>49.9684</td>
  <td>5</td>
  <td>2023-07-06</td>
</tr>
</table></div>`;

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function port(handler: (url: string) => { status?: number; bytes?: Uint8Array }): {
  port: EgressPort;
  calls: string[];
} {
  const calls: string[] = [];
  return {
    calls,
    port: {
      async fetchJson(url: string) {
        calls.push(url);
        const { status = 200, bytes } = handler(url);
        return { status, bytes };
      },
    } as unknown as EgressPort,
  };
}

/** 生成一页 Sina 表格（有 n 行）。 */
function pageOf(count: number, start: number): string {
  const rows: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const day = String(((start + index) % 20) + 1).padStart(2, '0');
    rows.push(`<tr><td><a>600${String(index).padStart(3, '0')}</a></td><td><a>Stock</a></td>`
      + `<td>2027-01-${day}</td><td>100.5</td><td>0.25</td><td>3</td><td>2026-01-01</td></tr>`);
  }
  return `<table class="list_table" id="dataTable">${rows.join('')}</table>`;
}

const providerOf = (fetch: EgressPort['fetchJson'], now = () => Date.parse('2026-12-25T10:00:00+08:00')) => {
  const found = sinaDatasets({ fetch, now }).find((one) => one.id === SINA_LOCKUP_DATASET);
  if (found === undefined) throw new Error('缺少 sina:lockup');
  return found;
};

describe('sina:lockup', () => {
  it('提取单元格文本时不把嵌套实体再解码，也不读取注释和脚本', () => {
    const html = PAGE.replace('中重科技', '中重<!--注释--><script>1</script>&amp;gt;<b>科技</b>');
    expect(parseSinaLockupPage(html)[0]?.name).toBe('中重&gt;科技');
  });

  it('解析解禁页：万股折股、亿元折元，保留批次与公告日', () => {
    const rows = parseSinaLockupPage(PAGE);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      ticker: '603135', name: '中重科技', date: '2027-01-08',
      shares: 1876400, marketCap: 17710000, batch: 5, annDate: '2026-01-29',
    });
    expect(rows[1]).toMatchObject({ ticker: '301292', shares: 136525600, marketCap: 4996840000 });
  });

  it('按窗口读；每页 60 行，不满一页时停止翻页', async () => {
    const { port: egress, calls } = port(() => ({ bytes: bytesOf(PAGE) }));
    const provider = providerOf(egress.fetchJson);
    const payload = await provider.read({
      params: { days: 30 }, port: egress, signal: new AbortController().signal,
    }) as { from: string; to: string; count: number; rows: Array<{ ticker: string; batch?: number }> };
    expect(payload.from).toBe('2026-12-25');
    expect(payload.to).toBe('2027-01-24');
    expect(payload.count).toBe(2);
    expect(payload.rows[0]?.ticker).toBe('301292');
    expect(payload.rows[0]?.batch).toBe(5);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('bdate=2026-12-25');
    expect(calls[0]).toContain('edate=2027-01-24');
    expect(calls[0]).toContain('num=60');
  });

  it('指定解禁周时向上游传对应日期', async () => {
    const { port: egress, calls } = port(() => ({ bytes: bytesOf(PAGE) }));
    const provider = providerOf(egress.fetchJson);
    await expect(provider.read({ params: { from: '2027-01-05', days: 6, limit: 1000 },
      port: egress, signal: new AbortController().signal })).resolves.toMatchObject({ from: '2027-01-05', to: '2027-01-11' });
    expect(calls[0]).toContain('bdate=2027-01-05');
    expect(calls[0]).toContain('edate=2027-01-11');
  });

  it('第一页满 60 行会翻到下一页直到不满', async () => {
    let pages = 0;
    const { port: egress, calls } = port((url) => {
      pages += 1;
      const page = /[?&]p=(\d+)/.exec(url)?.[1] ?? '1';
      return { bytes: bytesOf(page === '1' ? pageOf(60, 0) : pageOf(2, 1)) };
    });
    const provider = providerOf(egress.fetchJson);
    const payload = await provider.read({
      params: { days: 30 }, port: egress, signal: new AbortController().signal,
    }) as { count: number };
    expect(pages).toBe(2);
    expect(calls).toHaveLength(2);
    expect(payload.count).toBe(62);
  });

  it('days / limit 越界是 bad-args', async () => {
    const { port: egress } = port(() => ({ bytes: bytesOf(PAGE) }));
    const provider = providerOf(egress.fetchJson);
    await expect(provider.read({ params: { days: 400 }, port: egress, signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: 'bad-args' });
    await expect(provider.read({ params: { limit: 1001 }, port: egress, signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: 'bad-args' });
  });
});
