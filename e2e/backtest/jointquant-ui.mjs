import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { clickThroughGates, dismissStartupGates } from '../support/gates.ts';
import { suppressOnboarding } from '../support/onboarding.ts';
import { participant } from './participant.mjs';
import { agentDriver } from './agents.mjs';
import { jointQuantClient } from './jointquant-client.mjs';
import { paperHost, paperOptions } from './host.mjs';

const executorSessionId = 'es_jointquant';
const strategySessionId = 'jq-paper';
const driver = await agentDriver();
let host;
let browser;
try {
  host = await paperHost(undefined, driver.model);
  const agent = await driver.create(host, '347');
  const strategyId = 'strat_paper_example';
  const document = '# 组合执行验证\n\n外部进程按 15 分钟行情生成交易指令。使用模拟账户，逐轮核对动作、持仓和成交。';
  await host.action('strategy.create', { id: strategyId, slug: 'paper-example', name: '组合执行验证',
    document, riskRuleId: 'full-access', sourceIds: ['binance'] });
  await agent.invoke('executor.create', { ...paperOptions(executorSessionId), strategyId });
  const apiKey = await host.provision(executorSessionId);
  driver.secrets.add(apiKey);
  const { run } = jointQuantClient(host, executorSessionId, strategySessionId, apiKey);
  const result = await run('report');
  const orders = result.filter(row => row.intentId);
  const rounds = result.filter(row => row.bar);
  const snapshot = await host.action('executor.read_snapshot', { executorSessionId, detail: 'full' });
  assert.equal(rounds.length, 7);
  assert(orders.length > 0);
  assert.equal(snapshot.accounts[0].mode, 'paper');
  assert.equal(snapshot.strategyId, strategyId);
  assert.equal(snapshot.strategies.length, 1);
  assert.deepEqual(snapshot.strategyReports.map(row => row.cycleId), rounds.map(row => row.bar).reverse());
  const [strategy] = snapshot.strategies;
  assert.equal(strategy.strategySessionId, strategySessionId);
  assert.equal(strategy.strategyId, '347_deep_ext_gate');
  const fillIds = orders.flatMap(row => row.fills.map(fill => fill.fillId)).sort();
  assert(fillIds.length > 0);
  assert.deepEqual(snapshot.fills.map(fill => fill.fillId).sort(), fillIds);

  // Open the same executor through the agent's binding, with no browser API mocks.
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1700, height: 1070 } });
  await suppressOnboarding(page);
  await host.openApp(page);
  await expect(page.locator('body')).toContainText(/探索|DeepSeek|Harness/, { timeout: 20_000 });
  await dismissStartupGates(page);
  await clickThroughGates(page, page.getByText(/^(未分组|Ungrouped)$/));
  await clickThroughGates(page, page.getByText('Done', { exact: true }).first());
  const chip = page.getByTestId('session-binding-chip');
  await expect(chip).toHaveAttribute('data-executor-session-id', executorSessionId, { timeout: 15000 });
  await chip.click();
  const shell = page.locator(`[data-executor-session-page][data-executor-session-id="${executorSessionId}"]`);
  const tab = shell.locator('[data-view-tab="strategy"]');
  await tab.click({ timeout: 15_000 });
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  const instance = shell.locator(`[data-strategy-instance="${strategySessionId}"]`);
  await expect(instance).toContainText(strategy.strategyId);
  await expect(shell.locator('[data-strategy-reports]')).toContainText(rounds.at(-1).bar);
  await expect(shell.locator('[data-auto-presets]')).toBeVisible();
  const receipts = shell.locator('[data-strategy-receipt]');
  await expect(receipts).toHaveCount(orders.length);
  for (const { actionId, order } of orders) {
    assert.equal(order.status, 'filled');
    assert.equal(snapshot.inbox.find(row => row.actionId === actionId)?.strategySessionId, strategySessionId);
    const receipt = shell.locator(`[data-strategy-receipt="${actionId}"]`);
    await expect(receipt).toHaveAttribute('data-outcome', 'accepted');
    await expect(receipt.locator('summary')).toContainText(order.instrument.ticker);
    await expect(receipt.locator('summary')).toContainText(order.qty);
  }
  async function capture(name) {
    await page.mouse.move(10, 10);
    assert(!(await shell.innerText()).includes(apiKey));
    await shell.screenshot({ path: join(host.dshHome, name + '.png'), animations: 'disabled' });
  }
  await capture('strategy');
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 1120, height: 1100 });
  const pane = shell.locator('[data-strategies]');
  await expect.poll(() => pane.evaluate(element => element.clientWidth)).toBeLessThan(560);
  assert(await pane.evaluate(element => element.scrollWidth <= element.clientWidth));
  await capture('strategy-narrow');
  await page.setViewportSize(viewport);
  await expect.poll(() => pane.evaluate(element => element.clientWidth)).toBeGreaterThan(560);
  await shell.locator('[data-strategy-info] summary').click();
  await expect(shell.locator('[data-strategy-info] [data-strategy-value] code').last()).toHaveAttribute('title', strategy.version);
  await receipts.first().locator('summary').click();
  await capture('strategy-detail');
  await page.screenshot({ path: join(host.dshHome, 'full.png') });
  const description = shell.locator('[data-session-document]');
  await description.locator('summary').click();
  await expect(description.locator('pre')).toHaveText(document);
  await capture('strategy-document');
  await shell.locator('[data-strategy-reports] button').click();
  await expect(shell.locator('[data-report-level]')).toHaveCount(rounds.length);
  await capture('strategy-reports');
  await shell.locator('[data-strategy-reports] button').click();
  await description.locator('summary').click();

  // A second client links while the page is open. No refresh, no bar clock and no orders.
  const observer = participant(host, executorSessionId, apiKey, 'ws', 'allocation-watch');
  try {
    await observer.connect();
    const other = shell.locator('[data-strategy-instance="allocation-watch"]');
    await other.click({ timeout: 15_000 });
    await expect(receipts).toHaveCount(0);
    const report = { kind: 'status', summary: 'Portfolio monitor ready' };
    assert((await observer.call('report', { report })).ok);
    await expect(shell.locator('[data-strategy-reports]')).toContainText(report.summary, { timeout: 15_000 });
    await capture('strategy-multi');
    await instance.click();
    await expect(receipts).toHaveCount(orders.length);
    await expect(shell.locator('[data-strategy-reports]')).not.toContainText(report.summary);
    assert((await observer.call('unlink')).ok);
    await expect(other).toHaveCount(0, { timeout: 15_000 });
  } finally {
    await observer.close();
  }
  await shell.locator('[data-auto-presets] button').first().click();
  await expect(shell.locator('[data-automation] input[name="levels"]')).toBeVisible();
  await expect(shell.locator('[data-automation] input[name="levels"]')).toBeInViewport();
  await capture('automation-draft');
  await shell.locator('[data-view-tab="fills"]').click();
  const records = shell.locator('[data-record-row]');
  await expect(records).toHaveCount(fillIds.length);
  const rendered = await records.evaluateAll(rows => rows.map(row => row.getAttribute('data-record-id')));
  assert.deepEqual(rendered.sort(), fillIds);
  await capture('fills');
  driver.verify();
  console.log('JointQuant Paper UI OK', { rounds: rounds.length, orders: orders.length, fills: fillIds.length, screenshots: host.dshHome });
} finally {
  await browser?.close();
  await host?.close();
  await driver.model.close();
}
