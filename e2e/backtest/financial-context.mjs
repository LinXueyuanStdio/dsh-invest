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
  for (const name of ['data.search_symbol', 'data.view_symbol']) {
    const hit = discovery.items.find(item => item.name === name);
    assert.ok(hit, name);
    assert.match(await invoke(hit.next.name, hit.next.args), /underlying/i);
  }
  const market = 'linear-usdt';
  const venue = 'binance';
  const list = await read('data.search_symbol', { venue, market, underlyingType: 'EQUITY' });
  const { symbol } = list.rows[0];
  assert.equal(symbol.ticker, 'TSLA/USDT:USDT');
  const { sections } = await read('data.view_symbol', {
    symbol, sections: ['specification', 'themes', 'margin', 'leverage'], notional: 5000, leverage: 25, side: 'sell',
  });
  assert.equal(sections.themes.code, 'not-covered');
  assert.equal(sections.specification.data.stepSize, 0.01);
  assert.equal(sections.leverage.data.selectedTier.maxLeverage, 25);
  assert.equal(sections.margin.data.initialMargin, 200);
  assert.equal(sections.margin.data.liquidationPrice.available, false);
  const { sections: { funding } } = await read('data.view_symbol', { symbol, sections: ['funding'], limit: 2 });
  assert.equal(funding.data.reference.rate, 0);
  assert.equal(funding.data.settlements.items.length, 2);
  const full = await read('data.view_symbol', {
    symbols: [symbol, { venue, market, ticker: 'BTC/USDT:USDT' }],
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
  assert.match(await invoke('view_action', { name: 'data.subscribe' }), /executor.subscribe/);
  const { subscriptionId } = await read('data.subscribe', { datasetId });
  assert.ok(subscriptionId);
  assert.ok((await read('data.list_subscriptions', {})).subscriptions.some(s => s.subscriptionId === subscriptionId));
  assert.equal((await read('data.unsubscribe', { subscriptionId })).status, 'closed');
  const executorSessionId = 'es_context';
  await invoke('executor.create', paperOptions(executorSessionId));
  const accounts = await read('executor.list_accounts', {});
  const { accountId } = accounts.items.find(item => item.executorSessionId === executorSessionId);
  assert.equal(accountId, 'paper-a');
  for (const action of ['read_account', 'list_positions', 'list_orders', 'list_fills', 'list_ledger_entries']) {
    const result = await read('executor.' + action, { executorSessionId, accountId });
    assert.equal(result.accountId, accountId);
  }
  driver.verify();
  console.log('Financial context OK', { calls: driver.receipts.length });
} finally {
  await host?.close();
  await driver.model.close();
}
