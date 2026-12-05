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
 * 子插件（`packages/dsh-invest-*`）不在本门禁内：它们只允许 `import type` 核心，
 * value-import `dsh-invest/identity` 会把核心打进自己的 bundle。它们的结构由核心
 * 在 wire 入口补齐（`quoteRowOf`、watchlist 读时归一），剩余的回退解析记在审计
 * 报告的「仍待处理」里。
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

test('integration 包不自己拆 instrument id', async () => {
  const offenders: string[] = [];
  for await (const file of sourceFiles(join(ROOT, 'integrations'))) {
    const source = await readFile(file, 'utf8');
    for (const [index, line] of source.split('\n').entries()) {
      if (PARSES_ID.test(line)) offenders.push(`${file.slice(ROOT.length)}:${index + 1}: ${line.trim()}`);
    }
  }
  expect(offenders, offenders.join('\n')).toEqual([]);
});
