/**
 * 身份解析的静态门禁：**integration 包不许自己拆 `instrumentId`**。
 *
 * 来源是 2026-12-05 的身份串审计（`docs/superpowers/specs/2026-12-05-instrument-identity-parsing-survey.md`）：
 * `VENUE[:MARKET]:TICKER` 的语法只有 `dsh-invest/identity` 的
 * `parseInstrument` / `parseInstrumentRef` / `splitTickerMarket` / `marketOfKey`
 * 该读。provider 是唯一能 value-import 那个纯入口的地方（它不含运行时状态），
 * 所以这里的判据是「集成包里出现 `<instrumentId>.indexOf(':')` 之类就失败」。
 *
 * 为什么不带白名单：provider 自己的交易对写法（ccxt 的 `BTC/USDT:USDT`、币安连写
 * `BTCUSDT`、新浪 `sh600519`）用的变量名是 `symbol`/`ticker`/`text`，落不进这条
 * 判据；真被它抓到的一定是我们自己的标的串。
 *
 * 子插件（`packages/dsh-invest-*`）另有一段：它们只允许 `import type` 核心，
 * value-import `dsh-invest/identity` 会把核心打进自己的 bundle，所以剩三处回退
 * 解析先列入白名单（每条写明为什么）。等核心在投影里带上结构（`OrderIntent`、
 * 组合持仓）后逐条删掉 —— 白名单只许变短。
 *
 * @module tests/build/provider-identity-parsing
 */

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

/** 仓库根：本文件在 `packages/dsh-invest/tests/build/`。 */
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

/** `<instrumentId|instrument>.indexOf/split/lastIndexOf(` —— 只有拆 id 会这么写。 */
const PARSES_ID = /\b(?:instrumentId|instrument)\s*\.\s*(?:indexOf|split|lastIndexOf)\s*\(/;

/** 跳过构建产物与测试夹具。 */
const SKIP = /(?:^|\/)(?:lib|dist|node_modules|tests)(?:\/|$)/;

async function* sourceFiles(dir: string): AsyncGenerator<string> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (SKIP.test(path)) continue;
    if (entry.isDirectory()) {
      yield* sourceFiles(path);
      continue;
    }
    if (entry.isFile() && path.endsWith('.ts')) yield path;
  }
}

/**
 * 子插件里已知的回退解析：子插件不能 value-import 核心的解析器，等核心投影带结构。
 * 每条都必须写清楚为什么还在。
 */
const SUBPLUGIN_ALLOWLIST: ReadonlySet<string> = new Set([
  // 组合持仓只给 instrumentId + venue；等 PortfolioPosition 带 ticker 后删。
  'packages/dsh-invest-watchlist/src/client/positions.ts',
  // 自选动作的入参是 agent 文本（`venue:ticker`），这是读取时唯一的边界。
  'packages/dsh-invest-watchlist/src/host/actions.ts',
  // 动态分组的旧文档回退：行上有 provider/ticker 表，缺时才拆。
  'packages/dsh-invest-watchlist/src/host/dynamic.ts',
]);

async function offendersIn(dir: string, allowlist?: ReadonlySet<string>): Promise<string[]> {
  const offenders: string[] = [];
  for await (const file of sourceFiles(dir)) {
    const relative = file.slice(ROOT.length);
    if (allowlist?.has(relative) === true) continue;
    const source = await readFile(file, 'utf8');
    for (const [index, line] of source.split('\n').entries()) {
      if (PARSES_ID.test(line)) offenders.push(`${relative}:${index + 1}: ${line.trim()}`);
    }
  }
  return offenders;
}

test('integration 包不自己拆 instrument id', async () => {
  const offenders = await offendersIn(join(ROOT, 'integrations'));
  expect(offenders, offenders.join('\n')).toEqual([]);
});

test('子插件不再新增 instrument id 的拆法（已知回退在白名单里）', async () => {
  const offenders: string[] = [];
  for (const dir of await readdir(join(ROOT, 'packages'), { withFileTypes: true })) {
    // 核心包自己拥有解析器，不在本段判据内。
    if (!dir.isDirectory() || !dir.name.startsWith('dsh-invest-') || dir.name === 'dsh-invest') continue;
    offenders.push(...await offendersIn(join(ROOT, 'packages', dir.name, 'src'), SUBPLUGIN_ALLOWLIST));
  }
  expect(offenders, offenders.join('\n')).toEqual([]);
});
