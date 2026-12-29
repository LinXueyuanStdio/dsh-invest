import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { clickThroughGates, dismissStartupGates } from '../support/gates.ts';
import { suppressOnboarding } from '../support/onboarding.ts';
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
  await agent.invoke('executor.create', paperOptions(executorSessionId));
  const apiKey = await host.provision(executorSessionId);
  driver.secrets.add(apiKey);
  const { run } = jointQuantClient(host, executorSessionId, strategySessionId, apiKey);
  const result = await run();
  const orders = result.filter(row => row.intentId);
  const rounds = result.filter(row => row.bar);
  const snapshot = await host.action('executor.snapshot', { executorSessionId, detail: 'full' });
  assert.equal(rounds.length, 7);
  assert(orders.length > 0);
  assert.equal(snapshot.accounts[0].mode, 'paper');
  assert.equal(snapshot.strategies.length, 1);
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
  const receipts = shell.locator('[data-strategy-receipt]');
  await expect(receipts).toHaveCount(orders.length);
  for (const { actionId, order } of orders) {
    assert.equal(order.status, 'filled');
    assert.equal(snapshot.inbox.find(row => row.actionId === actionId)?.strategySessionId, strategySessionId);
    await expect(shell.locator(`[data-strategy-receipt="${actionId}"]`)).toHaveAttribute('data-outcome', 'accepted');
  }
  async function capture(name) {
    await page.mouse.move(10, 10);
    assert(!(await shell.innerText()).includes(apiKey));
    await shell.screenshot({ path: join(host.dshHome, name + '.png'), animations: 'disabled' });
  }
  await capture('strategy');
  await shell.locator('[data-strategy-info] summary').click();
  await expect(shell.locator('[data-strategy-info]')).toContainText(strategy.version);
  await receipts.first().locator('summary').click();
  await capture('strategy-detail');
  await page.screenshot({ path: join(host.dshHome, 'full.png') });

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
