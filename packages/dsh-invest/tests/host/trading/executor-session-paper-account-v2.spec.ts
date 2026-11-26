import { expect, test } from 'vitest';
import type { ComposedAccountV2 } from 'dsh-invest-executor-session-format';
import {
  PAPER_DEFAULT_INITIAL_CASH,
  paperTradingAccountOfV2,
} from '../../../src/host/trading/executor-session-paper-account-v2.ts';

const ACCOUNT: ComposedAccountV2 = {
  executorId: 'paper:binance:usdm',
  pluginId: 'binance',
  kind: 'perp',
  mode: 'paper',
  venue: 'binance',
  accountId: 'paper:es_1:usdm',
  accountRef: 'paper:es_1:usdm',
  instruments: [],
};

test('takes the paper birth facts from the header account', () => {
  const account = paperTradingAccountOfV2({ ...ACCOUNT, initialCash: 2500, leverage: 3 });

  expect(account).toMatchObject({
    id: 'paper:es_1:usdm',
    label: 'binance/perp paper',
    executorId: 'paper:binance:usdm',
    mode: 'paper',
    defaultRiskRuleId: 'full-access',
    balance: 2500,
    leverage: 3,
  });
});

test('falls back to the paper default cash and leaves leverage unset', () => {
  const account = paperTradingAccountOfV2(ACCOUNT);

  expect(account.balance).toBe(PAPER_DEFAULT_INITIAL_CASH);
  expect(PAPER_DEFAULT_INITIAL_CASH).toBe(10_000);
  // 现货账户没有杠杆这回事；写一个默认倍数会让界面与下单都假装它是衍生品。
  expect('leverage' in account).toBe(false);
  expect(account.leverage).toBeUndefined();
});

test('keeps an explicit zero starting cash', () => {
  // 0 是「只观察」的纸面账户，不能被 ?? 当成缺省值换成 10_000。
  expect(paperTradingAccountOfV2({ ...ACCOUNT, initialCash: 0 }).balance).toBe(0);
});
