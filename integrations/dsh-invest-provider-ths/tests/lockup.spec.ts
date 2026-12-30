/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import type { EgressPort } from 'dsh-invest';
import { parseThsLockupPage, thsAmountOf, thsLockupProvider } from '../src/host/lockup.ts';
import { LOCKUP_DATASET } from '../src/shared/datasets.ts';

/** 真实页面的一角（2026-12-25 抓取的同构样板）。 */
const PAGE1 = `<table class="m-table J-ajax-table">
<thead><tr><th>序号</th><th>代码</th><th>简称</th><th>解禁日</th><th>解禁数</th><th>最新价</th><th>市值</th><th>占比</th><th>实际值</th></tr></thead>
<tbody>
<tr>
  <td>1</td>
  <td class="tc linkToGghq "><a href="http://stockpage.10jqka.com.cn/688653/" target="_blank" class="stockCode">688653</a></td>
  <td class="tc linkToGghq"><a href="http://stockpage.10jqka.com.cn/688653/" target="_blank" class="J_showCanvas">康希通信</a></td>
  <td class="tc cur">2026-12-25</td>
  <td class="tc ">1.08亿</td>
  <td class="tc c-fall">11.67</td>
  <td class="tc">12.58亿</td>
  <td class="tc">25.46</td>
  <td class="tc">是</td>
</tr>
<tr class="even">
  <td>2</td>
  <td class="tc linkToGghq "><a href="http://stockpage.10jqka.com.cn/600732/" target="_blank" class="stockCode">600732</a></td>
  <td class="tc linkToGghq"><a href="http://stockpage.10jqka.com.cn/600732/" target="_blank" class="J_showCanvas">爱旭股份</a></td>
  <td class="tc cur">2026-12-28</td>
  <td class="tc ">322.29万</td>
  <td class="tc c-rise">27.68</td>
  <td class="tc">8920.87万</td>
  <td class="tc">0.42</td>
  <td class="tc">否</td>
</tr>
</tbody></table>
<span class="page_info">1/2</span>`;

const PAGE2 = `<table class="m-table J-ajax-table"><tbody>
<tr>
  <td>51</td>
  <td class="tc linkToGghq "><a class="stockCode">301568</a></td>
  <td class="tc linkToGghq"><a>思泰克</a></td>
  <td class="tc cur">2027-01-05</td>
  <td class="tc ">6337.55万</td>
  <td class="tc">32.30</td>
  <td class="tc">20.47亿</td>
  <td class="tc">15.92</td>
  <td class="tc">否</td>
</tr>
</tbody></table>
<span class="page_info">2/2</span>`;

/** 把一串 ASCII/中文 UTF-8 文本按 GBK 读回来是乱码，但本用例只走 ASCII 名字的路径。 */
function port(handler: (url: string) => { status?: number; bytes?: Uint8Array }): { port: EgressPort; calls: string[] } {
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

const bytesOf = (text: string) => new TextEncoder().encode(text);

it('读完第一页后取消时不再请求第二页', async () => {
  const controller = new AbortController();
  const egress = port(() => {
    controller.abort();
    return { bytes: bytesOf(PAGE1) };
  });
  await expect(thsLockupProvider().read({
    params: { from: '2026-12-25' }, port: egress.port, signal: controller.signal,
  })).rejects.toMatchObject({ name: 'AbortError' });
  expect(egress.calls).toHaveLength(1);
});

describe('ths lockup parse', () => {
  it('忽略脚本和样式，保留嵌套文本且只解码一次', () => {
    const html = PAGE1.replace('康希通信', '<b title="1 > 0">康希</b>&amp;lt;&nbsp;通信<script>0</script><style>b{}</style>');
    expect(parseThsLockupPage(html).rows[0]?.name).toBe('康希&lt; 通信');
  });

  it('折出「万 / 亿」单位：股数乘 1e4 / 1e8，占比是百分数', () => {
    expect(thsAmountOf('322.29万')).toBe(3222900);
    expect(thsAmountOf('1.08亿')).toBe(108000000);
    expect(thsAmountOf('13.55')).toBe(13.55);
    expect(thsAmountOf('-')).toBeUndefined();
  });

  it('解析表格行与实际值标记并给出总页数', () => {
    const page = parseThsLockupPage(PAGE1);
    expect(page.pages).toBe(2);
    expect(page.rows).toHaveLength(2);
    expect(page.rows[0]).toMatchObject({
      ticker: '688653', name: '康希通信', date: '2026-12-25',
      shares: 108000000, marketCap: 1258000000, ratioPct: 25.46, confirmed: true,
    });
    expect(page.rows[1]).toMatchObject({ confirmed: false, shares: 3222900, marketCap: 89208700 });
  });

  it('读窗口内的行，超过一页会翻页，窗口外与截断分别处理', async () => {
    const { port: egress, calls } = port((url) => ({
      bytes: bytesOf(/page\/2\//.test(url) ? PAGE2 : PAGE1),
    }));
    const provider = thsLockupProvider({
      fetch: egress.fetchJson,
      now: () => Date.parse('2026-12-25T10:00:00+08:00'),
    });
    expect(provider.id).toBe(LOCKUP_DATASET);
    const payload = await provider.read({
      params: { days: 30, limit: 2 }, port: egress, signal: new AbortController().signal,
    }) as { from: string; to: string; count: number; rows: Array<{ ticker: string }> };
    expect(payload.from).toBe('2026-12-25');
    expect(payload.to).toBe('2027-01-24');
    expect(payload.count).toBe(3);
    expect(payload.rows).toHaveLength(2);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain('/market/xsjj/');
    expect(calls[1]).toContain('/page/2/ajax/1/');
  });

  it('按选中周过滤前面页已到期的批次', async () => {
    const { port: egress } = port(url => ({ bytes: bytesOf(/page\/2\//.test(url) ? PAGE2 : PAGE1) }));
    const provider = thsLockupProvider({ fetch: egress.fetchJson });
    await expect(provider.read({ params: { from: '2027-01-01', days: 6, limit: 1000 },
      port: egress, signal: new AbortController().signal })).resolves.toMatchObject({
      from: '2027-01-01', to: '2027-01-07', rows: [{ date: '2027-01-05' }],
    });
  });

  it('days / limit 越界是 bad-args', async () => {
    const { port: egress } = port(() => ({ bytes: bytesOf(PAGE1) }));
    const provider = thsLockupProvider({ fetch: egress.fetchJson, now: () => Date.parse('2026-12-25T10:00:00+08:00') });
    await expect(provider.read({ params: { days: 0 }, port: egress, signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: 'bad-args' });
    await expect(provider.read({ params: { limit: 1001 }, port: egress, signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: 'bad-args' });
  });
});

it('解禁次页不可解析时不把第一页作为完整窗口返回，合法空窗口仍可读取', async () => {
  const read = async (from: string) => {
    const egress = port(url => ({ bytes: bytesOf(url.includes('/page/2/') ? '<html>blocked</html>' : PAGE1) }));
    return thsLockupProvider().read({ params: { from, days: 5 }, port: egress.port, signal: new AbortController().signal });
  };
  await expect(read('2026-12-25')).rejects.toMatchObject({ code: 'upstream-error' });
  await expect(read('2026-12-01')).resolves.toMatchObject({ count: 0, rows: [] });
});

it('解禁第二页触发 429 后共享冷却，重复读取不再出站', async () => {
  const egress = port(url => url.includes('/page/2/') ? { status: 429 } : { bytes: bytesOf(PAGE1) });
  const provider = thsLockupProvider();
  const ctx = { params: { from: '2026-12-25' }, port: egress.port, signal: new AbortController().signal };
  for (let i = 0; i < 2; i++) await expect(provider.read(ctx)).rejects.toMatchObject({ code: 'rate-limited' });
  expect(egress.calls).toHaveLength(2);
});

it('上游重发第一页时拒绝重复行', async () => {
  const egress = port(() => ({ bytes: bytesOf(PAGE1) }));
  await expect(thsLockupProvider().read({
    params: { from: '2026-12-25' }, port: egress.port, signal: new AbortController().signal,
  })).rejects.toMatchObject({ code: 'upstream-error' });
  expect(egress.calls).toHaveLength(2);
});

it('达到二十页上限仍未覆盖目标窗口时不返回截断数据', async () => {
  let now = 0;
  const provider = thsLockupProvider({ now: () => now });
  const egress = port(() => {
    now += 1_000;
    return { bytes: bytesOf(PAGE1.replace('1/2', String(now / 1_000) + '/21')) };
  });
  await expect(provider.read({
    params: { from: '2026-12-25' }, port: egress.port, signal: new AbortController().signal,
  })).rejects.toMatchObject({ code: 'upstream-error' });
  expect(egress.calls).toHaveLength(20);
});
