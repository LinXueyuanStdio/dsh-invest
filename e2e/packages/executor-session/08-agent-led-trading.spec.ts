/**
 * 用户故事 14：一句话让 agent 自己把交易配起来。
 *
 * 两种跑法：
 *
 *   真实模型（有凭据时，与 watchlist 的 US-12 同一条门）：
 *     DSH_E2E_REAL_MODEL=1 DSH_E2E_REUSE_CREDENTIALS=1 \
 *     DSH_E2E_PATH=e2e/packages/executor-session/08-agent-led-trading.spec.ts pnpm executorSession e2e:executorSession
 *
 *   脚本化模型（无需凭据；只替换模型那一层，工具与订单门都是真的）：
 *     DSH_E2E_SCRIPTED_MODEL=1 \
 *     DSH_E2E_PATH=e2e/packages/executor-session/08-agent-led-trading.spec.ts pnpm executorSession e2e:executorSession
 *
 * 它和 US-2 是同一闭环的两条轨迹：US-2 是人点出来的，这里只有一句话。
 * 断言刻意分成两层 —— 界面证明「侧边栏真的开了」，文件证明「agent 真的做了」；
 * 对话措辞一律不断言，模型换个问法不该让用例变红。
 *
 * 「没配数据源 → 引导用户」这一支在这套 e2e 里**造不出来**：settings 在宿主进程里
 * 按工作区缓存（`host/settings/runtime.ts` 的 store），测试再写文件也读不到；
 * 而 `settings.configure_source` 只能改已存在的源，不能新增。所以这里只要求 agent 把
 * binance 启用（已启用时它是 no-op），不假装工作区是冷的。
 * 账户与策略不搬动：它们可能属于前面的故事，本用例用自己的 uuid 前缀认领自己那一份。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { workspaceDir } from '../../support/env.ts';
import { dismissStartupGates } from '../../support/gates.ts';
import { appUrl, unique } from '../../support/trading.ts';

/** 真实模型跑完整条链路的上限：多轮工具调用 + 若干次提问。 */
const FLOW_TIMEOUT_MS = 240_000;

/** 本次运行的工作区（runner 注入；文件断言都落在这里）。 */
const workspace = (): string => workspaceDir();

/** 工作区里的 .dsh/invest 目录。 */
function investDir(): string {
  return join(workspace(), '.dsh', 'invest');
}

/** 读一个 JSON 文件；不存在/坏文件返回 undefined。 */
function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return undefined;
  }
}

interface StrategyRow {
  id: string;
  slug: string;
  name: string;
  attachedSessionId?: string;
  riskRuleId?: string;
  riskRuleConfig?: { limits?: { symbolAllowlist?: { venue: string; ticker: string; market?: string }[]; maxOrderNotional?: number } };
}

interface PaperAccountSpec {
  accountId?: string;
  executorId?: string;
  initialCash?: number;
}

interface Checkpoint {
  executorSessionId?: string;
  status?: string;
  riskRuleId?: string;
  strategyId?: string;
  execution?: { kind?: string; accountId?: string; accounts?: readonly PaperAccountSpec[] };
}

/**
 * 在会话输入框里发一句话。
 *
 * 输入框是 Lexical 的 contenteditable：`fill` 不保证进编辑器状态，所以用
 * `insertText`（与输入法一致的 input 事件）+ Enter 发送。
 * @param page - Playwright 页面。
 * @param text - 要发的消息。
 */
async function sendMessage(page: Page, text: string): Promise<void> {
  const composer = page.locator('[data-input-scroll] [contenteditable="true"]').first();
  await expect(composer).toBeVisible({ timeout: 30_000 });
  await composer.click();
  await page.keyboard.insertText(text);
  await expect(composer).toContainText(text.slice(0, 8), { timeout: 10_000 });
  await composer.press('Enter');
}

/** 当前是否有 agent 的提问卡片（`ui-user-questions` 的附着卡片）。 */
function questionCard(page: Page): Locator {
  return page.locator('[data-question-key]').first();
}

/**
 * 本回合失败了吗（模型鉴权/上游错误）。
 *
 * 没有这一层时，一次「API key is invalid」会伪装成「agent 没打开面板」，白等两分钟
 * 才报一句和真相无关的话。
 * @param page - Playwright 页面。
 * @returns 失败文案；没有失败时 undefined。
 */
async function turnError(page: Page): Promise<string | undefined> {
  const banner = page.getByText(/This turn failed|本轮失败|本轮出现错误/i).first();
  if (!(await banner.isVisible().catch(() => false))) return undefined;
  const text = (await banner.locator('xpath=..').textContent().catch(() => '')) ?? '';
  return text.trim().slice(0, 300) || 'unknown error';
}

/**
 * 等右侧栏被打开，同时替 agent 回答它在打开前就问的问题。
 *
 * 「先问再开面板」是模型的合理顺序，所以这里不能只盯面板而把提问卡片晾着；
 * 那一等就是 120 秒，最后报一句「没打开面板」。
 * @param page - Playwright 页面。
 */
async function waitForPanel(page: Page): Promise<void> {
  /*
   * 交易工作区有**自己的 tab**（US-9）。agent 的 `autoOpenPath: "strategy"` 打开
   * 的是它，而不是把投资 tab 的路径切成 strategy —— 后者会让图表 tab 没有回程。
   */
  const panel = page.locator('.dsh-invest-trade-root').first();
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (await panel.isVisible().catch(() => false)) return;
    await answerOneQuestion(page);
    const error = await turnError(page);
    if (error !== undefined) throw new Error(`模型回合失败：${error}`);
    await page.waitForTimeout(1_000);
  }
  throw new Error('agent 没有在 120s 内打开投资面板（可能没调 list_actions）');
}

/**
 * 按问题挑一个答案。
 *
 * 关键词只覆盖这条故事会问到的五类（数据源 / 模式 / 资金 / 上限 / 标的 / 风控）；
 * 认不出来时给一句「全都要」的兜底，让模型自己拆。
 * @param question - 问题的标题文本。
 * @returns 该问题的参考答案。
 */
function answerFor(question: string): string {
  if (/数据源|行情|provider|data source|binance|hyperliquid/i.test(question)) return 'binance';
  if (/模式|mode|paper|testnet|live|模拟盘/i.test(question)) return 'paper';
  if (/资金|余额|本金|balance|金额/i.test(question)) return '10000';
  if (/上限|限额|limit|notional|单笔/i.test(question)) return '100';
  if (/标的|symbol|白名单|allowlist|交易什么/i.test(question)) return 'BTC/USDT';
  if (/风控|审批|approval|逐单|确认|自主|full/i.test(question)) return '直接下单，不要逐单审批（full-access）';
  return '用 binance 数据源、paper 模式、资金 10000、单笔上限 100、标的 BTC/USDT、直接下单不用逐单审批';
}

/**
 * 回答一张提问卡片：优先点匹配的选项，其次写自定义答案。
 *
 * 单选点中即前进（最后一题还会自动提交）；多选/自定义答案走输入框 + Enter。
 * @param page - Playwright 页面。
 * @returns 是否真的回答了一张卡片。
 */
async function answerOneQuestion(page: Page): Promise<boolean> {
  const card = questionCard(page);
  if (!(await card.isVisible().catch(() => false))) return false;
  const title = (await card.locator('h2').first().textContent().catch(() => '')) ?? '';
  const answer = answerFor(title);

  const options = card.locator('[role="radio"], [role="checkbox"]');
  const count = await options.count();
  for (let index = 0; index < count; index += 1) {
    const option = options.nth(index);
    const label = (await option.getAttribute('aria-label').catch(() => null)) ?? '';
    const lower = label.toLowerCase();
    const wanted = answer.toLowerCase();
    if (lower !== '' && (lower.includes(wanted) || wanted.includes(lower))) {
      await option.click({ timeout: 5_000 }).catch(() => {});
      return true;
    }
  }

  const input = card.getByPlaceholder(/输入你的答案|Enter your answer/i).first();
  if (await input.isVisible().catch(() => false)) {
    await input.fill(answer);
    await input.press('Enter');
    // 有的问题需要再点一次「提交 / 下一题」；点不到就算了，下一轮会看到卡片是否还在。
    await card.getByRole('button', { name: /^(提交|Submit|下一题|Next)$/ }).first()
      .click({ timeout: 2_000 }).catch(() => {});
    return true;
  }

  // 没有输入框、也没有匹配选项时，点第一个（推荐）选项，至少让流程往前走。
  if (count > 0) {
    await options.first().click({ timeout: 5_000 }).catch(() => {});
    return true;
  }
  return false;
}

/**
 * 等 agent 把这条故事需要的三样东西都落盘。
 *
 * 期间只要出现提问就回答（模型问什么答什么），并在结束时报告「问过几次」，
 * 让真实模型的行为差异留在 annotation 里而不是变成红绿。
 * @returns 本次运行创建（或复用）的账户、策略与 Executor Session 目录。
 */
interface FillData {
  readonly instrument?: { readonly venue?: string; readonly ticker?: string };
  readonly side?: string;
  readonly qty?: number;
}

async function waitForOutcome(page: Page, token: string): Promise<{
  account: PaperAccountSpec;
  strategy: StrategyRow;
  executorSessionDir: string;
  checkpoint: Checkpoint;
  fill: FillData;
}> {
  const deadline = Date.now() + FLOW_TIMEOUT_MS;
  let answered = 0;
  while (Date.now() < deadline) {
    const error = await turnError(page);
    if (error !== undefined) throw new Error(`模型回合失败：${error}`);
    let guard = 0;
    while (guard < 20 && await answerOneQuestion(page)) { answered += 1; guard += 1; await page.waitForTimeout(300); }
    try {
      // 文件形状是 `{ accounts: [...] }` / `{ strategies: [...] }`（动作返回的才是 `{items}`）。
      const strategies = readJson<{ strategies: StrategyRow[] }>(join(investDir(), 'strategies.json'));
      const strategy = strategies?.strategies.find((item) => item.slug === token || item.name.includes(token));
      // 执行会话现在落在 `.dsh/invest/executor-sessions/<id>/session.sqlite`
      // （旧的 strategies/<slug>/sessions + JSONL/CSV 布局已经退役）。
      const root = join(investDir(), 'executor-sessions');
      if (strategy !== undefined && existsSync(root)) {
        for (const dir of readdirSync(root)) {
          const file = join(root, dir, 'session.sqlite');
          if (!existsSync(file)) continue;
          let db: DatabaseSync | undefined;
          try {
            db = new DatabaseSync(file, { readOnly: true });
            const row = db.prepare('select header from session limit 1').get() as { readonly header?: string } | undefined;
            if (row?.header === undefined) continue;
            const header = JSON.parse(row.header) as {
              readonly strategy?: { readonly strategyId?: string };
              readonly accounts?: readonly PaperAccountSpec[];
            };
            if (header.strategy?.strategyId !== strategy.id) continue;
            const account = header.accounts?.[0];
            if (account?.accountId === undefined) continue;
            const events = db.prepare("select body from event where type = 'fill/fill' order by seq").all() as readonly { readonly body?: string }[];
            const fill = events
              .map((entry) => {
                try { return (JSON.parse(entry.body ?? '{}') as { data?: FillData }).data; } catch { return undefined; }
              })
              .find((data): data is FillData => data?.instrument?.ticker === 'BTC/USDT');
            if (fill === undefined) continue;
            return {
              account,
              strategy,
              executorSessionDir: join(root, dir),
              checkpoint: { strategyId: header.strategy?.strategyId, execution: { kind: 'paper', accounts: header.accounts } },
              fill,
            };
          } catch {
            // 库正在被写/还不可读：下一轮再读。
          } finally {
            db?.close();
          }
        }
      }
    } catch {
      // 文件正在被写：下一轮再读。
    }
    await page.waitForTimeout(1_000);
  }
  throw new Error(`agent 没有在 ${FLOW_TIMEOUT_MS / 1000}s 内把策略/Executor Session/成交落盘（已回答 ${String(answered)} 个问题）`);
}

test.describe('US-14 一句话开仓', () => {
  const scripted = process.env.DSH_E2E_SCRIPTED_MODEL === '1';
  test.skip(!scripted && process.env.DSH_E2E_REAL_MODEL !== '1',
    '需要真实模型凭据（DSH_E2E_REAL_MODEL=1），或脚本化模型（DSH_E2E_SCRIPTED_MODEL=1）');
  test.setTimeout(300_000);

  test('agent 自己开面板、建策略、起 paper Executor Session 并下单', async ({ page }, testInfo) => {
    // 脚本化模型在 `e2e/fixtures/scripted-model.mjs` 里写死了这组 id；真实模型用 uuid 隔离。
    const token = scripted ? 'us14-scripted' : unique('us14');
    const strategyName = `${token}-strategy`;

    await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/探索|DeepSeek|Harness/, { timeout: 20_000 });
    await dismissStartupGates(page);

    // 新会话：按钮只有首页有；已经在会话里时它就是当前这一页。
    const newSession = page.getByRole('button', { name: /^(new session|新建会话|新会话)$/i }).first();
    if (await newSession.isVisible().catch(() => false)) {
      await newSession.click({ timeout: 8_000 }).catch(() => {});
      await page.waitForTimeout(1_500);
      await dismissStartupGates(page);
    }

    await sendMessage(page, [
      '帮我交易。请全部用 invest_action 自己完成，不要让我去点界面：',
      `1) 用 paper Executor Session 自带的模拟账户（起始资金 10000）；`,
      `2) 新建策略，name 用 ${strategyName}，slug 用 ${token}，交易逻辑写进 strategy.md：只做 BTC/USDT，突破时买入 0.001；风控规则用 full-access（不要逐单审批），riskRuleConfig.limits 设单笔上限 100、白名单 BTC/USDT；`,
      '3) 建一个 paper Executor Session 并启动；',
      '4) 用市价买入 0.001 BTC/USDT，参考价 60000；',
      '5) 数据源用 binance，用 settings.list_sources 确认插件源已注册。',
    ].join('\n'));

    // R1：右侧栏真的被 agent 打开了，而且停在投资/交易工作区。
    await waitForPanel(page);

    const outcome = await waitForOutcome(page, token);

    // R6：paper 账户随会话自带（起始资金 10000，paper:binance:spot 执行器）。
    expect(outcome.account).toMatchObject({ executorId: 'paper:binance:spot', initialCash: 10000 });

    expect(outcome.strategy.riskRuleId).toBe('full-access');
    expect(outcome.strategy.riskRuleConfig?.limits?.symbolAllowlist?.some((instrument) => instrument.ticker === 'BTC/USDT')).toBe(true);
    expect(outcome.strategy.riskRuleConfig?.limits?.maxOrderNotional).toBe(100);

    // R5：策略正文是 agent 写的，不是 host 的默认模板（默认模板里没有标的）。
    const documentPath = join(investDir(), 'strategies', outcome.strategy.slug, 'strategy.md');
    await expect.poll(
      () => (existsSync(documentPath) ? readFileSync(documentPath, 'utf8') : ''),
      { timeout: 20_000 },
    ).toMatch(/BTC\/?USDT/i);

    // R7/R8：paper Executor Session 的 SQLite 事件流里有一笔 BTC/USDT 成交。
    expect(outcome.fill.instrument).toMatchObject({ venue: 'binance', ticker: 'BTC/USDT' });
    expect(outcome.fill.side).toBe('buy');
    expect(outcome.fill.qty).toBeCloseTo(0.001, 6);

    // 这条 Executor Session 绑的是本会话创建的那条策略：决策权在 agent，不在别的页面。
    expect(outcome.checkpoint.strategyId).toBe(outcome.strategy.id);

    await page.screenshot({ path: testInfo.outputPath('us14-agent-trading.png'), fullPage: true });
  });
});
