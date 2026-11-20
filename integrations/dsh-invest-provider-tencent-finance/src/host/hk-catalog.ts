/**
 * 港股标的目录。
 *
 * 腾讯没有公开的港股排行榜端点：`getBoardRankList` 的 `board_code` 只认 A 股
 * （`aStock`），任何 HK 取值都返回 `total: 0`；`rank/hk/*` 与旧的 `rankhk`
 * 接口也都已下线（2026-11 实测）。所以港股目录用一份**蓝筹种子列表**，而不是
 * 把 A 股排行榜当港股目录。
 *
 * 目录只决定「能搜到/能被湖安装哪些标的」，不影响行情：K 线端点本来就支持
 * `hk00700`，只要 ticker 进来就能取到真实日线。需要扩列表时往 {@link HK_SEED}
 * 里加一行即可。
 *
 * @module dsh-invest-provider-tencent-finance/host/hk-catalog
 */

import type { CatalogFacet, SymbolRow } from 'dsh-invest';

/** 港股蓝筹种子；`symbol` 是腾讯写法（`hk` + 5 位数字）。 */
export const HK_SEED: readonly { readonly symbol: string; readonly name: string }[] = [
  { symbol: 'hk00700', name: '腾讯控股' },
  { symbol: 'hk09988', name: '阿里巴巴-W' },
  { symbol: 'hk03690', name: '美团-W' },
  { symbol: 'hk01810', name: '小米集团-W' },
  { symbol: 'hk09618', name: '京东集团-SW' },
  { symbol: 'hk01024', name: '快手-W' },
  { symbol: 'hk09888', name: '百度集团-SW' },
  { symbol: 'hk09999', name: '网易-S' },
  { symbol: 'hk01211', name: '比亚迪股份' },
  { symbol: 'hk02015', name: '理想汽车-W' },
  { symbol: 'hk09868', name: '小鹏汽车-W' },
  { symbol: 'hk09866', name: '蔚来-SW' },
  { symbol: 'hk00388', name: '香港交易所' },
  { symbol: 'hk00005', name: '汇丰控股' },
  { symbol: 'hk00011', name: '恒生银行' },
  { symbol: 'hk02388', name: '中银香港' },
  { symbol: 'hk00941', name: '中国移动' },
  { symbol: 'hk00762', name: '中国联通' },
  { symbol: 'hk00728', name: '中国电信' },
  { symbol: 'hk00883', name: '中国海洋石油' },
  { symbol: 'hk00857', name: '中国石油股份' },
  { symbol: 'hk00386', name: '中国石油化工股份' },
  { symbol: 'hk01088', name: '中国神华' },
  { symbol: 'hk03988', name: '中国银行' },
  { symbol: 'hk00939', name: '建设银行' },
  { symbol: 'hk01398', name: '工商银行' },
  { symbol: 'hk03968', name: '招商银行' },
  { symbol: 'hk02318', name: '中国平安' },
  { symbol: 'hk02628', name: '中国人寿' },
  { symbol: 'hk01299', name: '友邦保险' },
  { symbol: 'hk00001', name: '长和' },
  { symbol: 'hk00002', name: '中电控股' },
  { symbol: 'hk00003', name: '香港中华煤气' },
  { symbol: 'hk00006', name: '电能实业' },
  { symbol: 'hk00016', name: '新鸿基地产' },
  { symbol: 'hk00017', name: '新世界发展' },
  { symbol: 'hk00027', name: '银河娱乐' },
  { symbol: 'hk01928', name: '金沙中国有限公司' },
  { symbol: 'hk00291', name: '华润啤酒' },
  { symbol: 'hk02319', name: '蒙牛乳业' },
  { symbol: 'hk00267', name: '中信股份' },
  { symbol: 'hk02020', name: '安踏体育' },
  { symbol: 'hk02331', name: '李宁' },
  { symbol: 'hk00968', name: '信义光能' },
  { symbol: 'hk00981', name: '中芯国际' },
  { symbol: 'hk01347', name: '华虹半导体' },
  { symbol: 'hk02382', name: '舜宇光学科技' },
  { symbol: 'hk03888', name: '金山软件' },
  { symbol: 'hk06060', name: '众安在线' },
];

/**
 * 港股目录切面：直接投影种子列表。
 * @returns `CatalogFacet`（名字取自种子，不需要额外请求）。
 */
export function tencentHkCatalogFacet(): CatalogFacet {
  return {
    caps: { names: true },
    async list(): Promise<readonly SymbolRow[]> {
      return HK_SEED.map(({ symbol, name }) => ({ ticker: symbol, description: name, type: 'stock' }));
    },
  };
}
