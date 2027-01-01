import { expect, it } from 'vitest';
import { weeklyStock } from '../src/host/weekly-stock.ts';

const date = '2026-12-31';
const report = `<table><td>${date}</td><td>第(51)期</td></table>
<table><th>上周库存 本周库存 库存增减</th><td>铜 单位：吨</td>
<td>总计</td><td>19493 8519 24150 5689 4657 -2830 969487 972317 2830</td></table>
<table><th>上周库存 本周库存 库存增减</th><td>黄金 单位：千克 119856 119856 0</td></table>
<table><th>上周期货 本周期货 增减</th><td>白银 单位：千克 总计 1295044 1316651 21607 4204956 4183349 -21607</td></table>`;

it('取库存小计，区分千克仓单和吨，保留真实零变化', () => {
  expect(weeklyStock(report, date)).toEqual({ date, rows: [
    { product: 'cu', previous: 19493, current: 24150, change: 4657, warrants: false, unit: 't' },
    { product: 'au', previous: 119856, current: 119856, change: 0, warrants: true, unit: 'kg' },
    { product: 'ag', previous: 1295044, current: 1316651, change: 21607, warrants: true, unit: 'kg' },
  ] });
});

it('日期、单位、表头或增减勾稽不符时拒绝错误总数', () => {
  expect(() => weeklyStock(report, '2027-01-01')).toThrow();
  expect(() => weeklyStock(report.replace('4657', '4658').replace('黄金 单位：千克', '黄金 单位：吨')
    .replace('上周期货 本周期货', '本周期货 上周期货'), date)).toThrow();
  expect(weeklyStock(report.replace('4657', '4658'), date).rows.map(r => r.product)).toEqual(['au', 'ag']);
});
