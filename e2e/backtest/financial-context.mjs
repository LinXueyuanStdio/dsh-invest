// Replay the research path of session 2a79476d through the installed tool in an isolated DSH profile.
import assert from 'node:assert/strict';
import { agentDriver } from './agents.mjs';
import { paperHost, paperOptions } from './host.mjs';

const driver = await agentDriver();
let host;
try {
  host = await paperHost(undefined, driver.model, 'financial-feed.mjs');
  const { invoke } = await driver.create(host, 'research');
  async function read(action, args) {
    const text = await invoke(action, args);
    assert.match(text, /^完成\(/, action + ' ' + text.slice(0, 160));
    return JSON.parse(text.slice(3, -1));
  }
  const query = 'binance 上人形机器人股票的永续合约有哪些？我想去做空，给我找个高杠杆的';
  const discovery = await read('data.search', { query, limit: 6 });
  for (const name of ['data.search_instrument', 'data.view_instrument']) {
    const hit = discovery.items.find(item => item.actionName === name);
    assert.ok(hit, name);
    assert.match(await invoke(hit.next.name, hit.next.args), /underlying/i);
  }
  const market = 'linear-usdt';
  const venue = 'binance';
  const catalogs = await read('data.list_catalogs', { venue, limit: 1 });
  assert.equal(catalogs.catalogs[0].venue, venue);
  const list = await read('data.search_instrument', { venue, market, underlyingType: 'EQUITY' });
  const { instrument } = list.rows[0];
  assert.equal(instrument.ticker, 'TSLA/USDT:USDT');
  const { quotes } = await read('data.read_quotes', { instruments: [instrument], fields: ['amount', 'funding'] });
  assert.equal(quotes[0].price, 388.59);
  assert.equal(quotes[0].amount, 1234567);
  const next = quotes[0].missingFields.find(item => item.field === 'funding').next;
  assert.equal(next.name, 'data.view_instrument');
  assert.deepEqual(next.args.instrument, instrument);
  const { sections } = await read('data.view_instrument', {
    instrument, sections: ['specification', 'themes', 'margin', 'leverage', 'alternatives', 'outcomes'], notional: 5000, leverage: 25, side: 'sell',
  });
  assert.ok(sections.alternatives && sections.outcomes);
  assert.equal(sections.themes.code, 'not-covered');
  assert.equal(sections.specification.data.stepSize, 0.01);
  assert.equal(sections.leverage.data.selectedTier.maxLeverage, 25);
  assert.equal(sections.margin.data.initialMargin, 200);
  assert.equal(sections.margin.data.liquidationPrice.available, false);
  const { sections: { funding } } = await read(next.name, { ...next.args, limit: 2 });
  assert.equal(funding.data.reference.rate, 0);
  assert.equal(funding.data.settlements.items.length, 2);
  const full = await read('data.view_instrument', {
    instruments: [instrument, { venue, market, ticker: 'BTC/USDT:USDT' }],
    sections: ['specification', 'underlying', 'leverage', 'margin', 'funding', 'themes', 'datasets'],
    notional: 5000, leverage: 25, limit: 2,
  });
  assert.equal(full.format, 'json-parts');
  let page = full;
  while (page.next) {
    const { name, args } = page.next;
    assert.equal(name, 'read_result');
    page = await read(name, args);
    assert.equal(page.page, args.page);
  }
  assert.equal(page.page, full.totalPages);
  const scenes = await read('data.search_scene', { query: 'detail:news' });
  const { sceneId } = scenes.items.find(item => item.sceneId === 'detail:news');
  assert.ok((await read('data.view_scene', { sceneId })).candidates.length);
  const datasetId = 'binance:underlyings';
  assert.match(await invoke('data.view_dataset', { datasetId }), /underlyingType/);
  assert.match(await invoke('data.read_dataset', { datasetId }), /TSLA/);
  assert.match(await invoke('view_action', { actionName: 'data.subscribe' }), /executor.subscribe/);
  const { subscriptionId } = await read('data.subscribe', { datasetId });
  assert.ok(subscriptionId);
  assert.ok((await read('data.list_subscriptions', {})).subscriptions.some(s => s.subscriptionId === subscriptionId));
  assert.equal((await read('data.unsubscribe', { subscriptionId })).status, 'closed');
  const executorSessionId = 'es_context';
  const strategyId = 'strat_context';
  const created = await read('strategy.create', {
    strategyId, slug: 'context', name: '验收组合', riskRuleId: 'full-access', sourceIds: [venue],
    markdown: '仅在隔离模拟环境中验证组合读取，不下单。',
  });
  const assetActions = await read('data.search', { query: '策略归因 账户敞口 持仓', types: ['action'] });
  for (const name of ['strategy.list', 'strategy.status', 'executor.read_account', 'executor.list_positions']) {
    assert.ok(assetActions.items.some(item => item.actionName === name), name);
  }
  const strategies = await read('strategy.list', { query: '验收组合' });
  assert.equal(strategies.items[0].strategyId, strategyId);
  assert.equal(created.strategyId, strategyId);
  assert.equal(created.revision, strategies.revision);
  const stock = { venue: 'tencent', market: 'stock', ticker: '603667' };
  await invoke('executor.create', { executorSessionId, strategyId, riskMode: 'full-access',
    accounts: [{ accountId: 'paper-a', executorId: 'paper:tencent:stock', pluginId: 'tencent', kind: 'stock',
      venue: stock.venue, mode: 'paper', accountRef: 'paper:cash-a', initialCash: 1000, instruments: [stock] }] });
  const { sections: attribution } = await read('strategy.status', {
    strategyId: strategies.items[0].strategyId, sections: ['positions', 'exposure', 'performance'],
  });
  assert.deepEqual(attribution.positions, []);
  assert.equal(attribution.exposure.gross, 0);
  assert.equal(attribution.performance.totalPnl, 0);
  const accounts = await read('executor.list_accounts', {});
  const { accountId, reads } = accounts.items.find(item => item.executorSessionId === executorSessionId);
  assert.equal(accountId, 'paper-a');
  const account = await read('executor.read_account', {
    executorSessionId, accountId, sections: ['summary', 'exposure', 'performance', 'reconciliation'],
  });
  assert.equal(account.sections.summary.accountId, accountId);
  assert.equal(account.sections.exposure.gross, 0);
  assert.deepEqual(account.sections.reconciliation, []);
  assert.equal(reads.ledger, false);
  for (const action of ['list_positions', 'list_orders', 'list_fills']) {
    const result = await read('executor.' + action, { executorSessionId, accountId });
    assert.equal(result.accountId, accountId);
  }
  // A cash paper executor supports an opening position without sending an order.
  const target = { executorSessionId, accountId };
  const seed = await invoke('executor.seed_positions', { executorSessionId,
    accounts: [{ accountId: target.accountId, cash: 500, positions: [{ instrument: stock, qty: 100, avgPrice: 5, markPrice: 6 }] }] });
  assert.match(seed, /^完成\(/);
  const positions = await read('executor.list_positions', target);
  assert.equal(positions.positionsComplete, true);
  assert.equal(Number(positions.items[0].qty), 100);
  assert.deepEqual(positions.items[0].instrument, stock);
  const assets = await read('executor.read_account', { ...target, sections: ['summary', 'exposure'] });
  assert.equal(assets.sections.exposure.gross, 600);
  const status = await read('strategy.status', { strategyId, sections: ['positions', 'exposure', 'performance'] });
  assert.equal(status.sections.positions[0].qty, 100);
  assert.equal(status.sections.positions[0].markSource, 'snapshot');
  assert.deepEqual(status.sections.positions[0].instrument, stock);
  const history = await read('strategy.nav', { strategyId });
  assert.ok(history.points.length > 0);
  assert.equal(status.sections.exposure.gross, 600);
  assert.equal(status.sections.performance.totalPnl, 100);
  const ledgerAgent = await driver.create(host, 'ledger');
  const ledgerSession = 'es_ledger';
  await ledgerAgent.invoke('executor.create', paperOptions(ledgerSession));
  const second = await read('executor.list_accounts', { executorSessionId: ledgerSession });
  assert.equal(second.items[0].reads.ledger, true);
  const ledger = await read('executor.list_ledger_entries', { executorSessionId: ledgerSession, accountId: second.items[0].accountId });
  assert.equal(ledger.executorSessionId, ledgerSession);
  driver.verify();
  console.log('Financial context OK', { calls: driver.receipts.length });
} finally {
  await host?.close();
  await driver.model.close();
}
