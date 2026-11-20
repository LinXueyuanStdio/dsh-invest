/**
 * ETF 概况：类型 / 成立 / 最新净值，以及无 Token 时整段隐藏。
 *
 * @module dsh-invest-market/tests/client/modules/etf-profiles
 */

import { afterEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { EtfProfiles } from '../../../src/client/components/modules/etf-profiles.tsx';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { createDatasetCacheClient, type DatasetCache } from '../../../src/client/dataset-cache.ts';
import type { MarketTabProps } from '../../../src/client/types.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';
import { framesData } from '../helpers/data.ts';

let mounted: Mounted | undefined;
let cache: DatasetCache | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  cache?.dispose();
  cache = undefined;
});

const PROFILE = { ticker: '510300', name: '沪深300ETF', fundType: 'equity', exchange: 'sh', inceptionDate: '2012-05-28' };
const NAV = { ticker: '510300', rows: [{ date: '2026-11-20', netValue: 4.018 }] };

/** 挂概况区块。 */
function mountProfiles(withFrames = true): Mounted {
  cache = createDatasetCacheClient({ storage: null, flushMs: 60_000 });
  const fake = framesData(withFrames ? {
    'lixinger:fund-profile': PROFILE,
    'lixinger:fund-net-value': NAV,
  } : {});
  return mount(createElement(EtfProfiles, {
    data: fake.api as MarketTabProps['data'],
    cache,
    nonce: 0,
    localeSource: createLocaleSource(),
  }));
}

describe('EtfProfiles', () => {
  it('三只 ETF 各画类型 / 成立 / 最新净值', async () => {
    mounted = mountProfiles();
    await flush();
    expect(mounted.queryAll('.dsh-invest-market-profile')).toHaveLength(3);
    const first = mounted.queryAll('.dsh-invest-market-profile')[0]!;
    expect(first.textContent).toContain('CSI 300');
    expect(first.textContent).toContain('equity · Shanghai');
    expect(first.textContent).toContain('2012-05-28');
    expect(first.textContent).toContain('4.018');
  });

  it('拿不到数据（没 Token）时整段隐藏', async () => {
    mounted = mountProfiles(false);
    await flush();
    expect(mounted.query('.dsh-invest-market-profile')).toBeNull();
  });
});
