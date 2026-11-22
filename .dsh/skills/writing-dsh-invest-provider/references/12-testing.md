# 12 · 测试与验证

三层，各回答一个问题，**别把断言放错层**：

| 层 | 命令 | 回答 |
|---|---|---|
| 一致性套件（纯数据） | `vitest run tests/conformance.spec.ts` | **manifest 合法吗** |
| 包内单测 | `vitest run` | **切面的行为对不对**（URL、解析、分页、分类器） |
| 真实页面 | `DSH_E2E_PATH=… pnpm run e2e` | **用户能不能看见它** |

## 1 · 第一份测试一定是一致性套件

```ts
import { describe, it } from 'vitest';
import { describeVenue, type ExistingVenue } from 'dsh-invest/testing';
import { acmeManifests } from '../src/shared/manifest.ts';

const existing: ExistingVenue[] = [];
for (const manifest of acmeManifests()) {
  // 用例是延后执行的：每次循环必须快照「此前已注册的」，否则所有 manifest 都会看到彼此。
  const known = [...existing];
  for (const check of describeVenue(manifest, { existing: known })) {
    it(`${manifest.id} · ${check.name}`, check.run);
  }
  existing.push({ id: manifest.id, markets: [] });
}
```

它跑 12 条纯数据检查（`packages/dsh-invest/src/testing.ts:107-311`）：注册期校验 V1–V7、
marketKey 可重现且不重复、双语 display、caps ⊆ markets、history 周期可翻 Vela、
stream 的 `connKey` 与 `unwatch`、detail 的 section 一一对应、lake ⊆ history、
execution 有 adapter、图标 sanitize、caps 可 JSON 序列化。**不建连接、不打网、不造定时器。**

`assertVenue(manifest)` 是同一套检查的一次性版本：跑完把所有失败列在一条消息里
（`packages/dsh-invest/src/testing.ts:325`），适合放进一个 `it`。

传 `existing` 才会查跨 manifest 撞 id。新包照抄这一段就够了 —— 12 个包已经是这么做的。

## 2 · 单测：假 EgressPort，不打网

切面是纯函数式的（入参 + `port`），所以测试只需要一个固定响应、记下 URL 的替身：

```ts
function stub(body: unknown, status = 200): { fetchJson: FetchJson; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    fetchJson: async (url) => { calls.push(url); return { status, body }; },
  };
}

const port = stub({ data: { ... } });
const page = await history.fetch({ series: /* SeriesKey */ }, port);
expect(port.calls[0]).toContain('/kline');
expect(page.bars.map((b) => b.eventTime)).toEqual([...]);
```

每条 provider 的 `tests/facets.spec.ts` 都是这个形状
（例：`integrations/dsh-invest-provider-tencent-finance/tests/facets.spec.ts:33-45`）。

**该测什么**（按价值排序）：

1. **一页契约**：给一个宽窗口 + `limit=3`，断言返回的是**最后 3 根**（不是前 3 根）。
2. **空页**：上游 `[]` → `{ bars: [] }`，不抛、不 `not-covered`。
3. **时间戳**：日线是 `00:00 UTC`；分钟带 DST 的那一天（美东 3 月第二个周日）。
4. **解析**：列序、单位、缺失 `volume` 留 `undefined`、`0` 不被当缺失。
5. **错误映射**：429 → `rate-limited`、404 → `not-covered`、5xx → `upstream-error`。
6. **注册**：`apply()` 在假 ctx 上注册一次、撤销一次，不抛（`tests/index.spec.ts`）。
7. **`replace`**（用了才测）：换 caps 生效，disposer 只撤自己的。

**不要测**：解析后的具体文案/日志、上游的真实响应（那是 e2e 或手工）。

## 3 · 断言纪律

- **断言行为，不断言日志文本**：返回值、状态、注册表内容、渲染结果。
  `console` 只用来静音预期噪声；要观察诊断就走代码已经注入的 `warn` 端口。
- 时间相关的用固定窗口（`Date.parse('2026-09-20T00:00:00Z')`），不要 `Date.now()`。
- 上游响应一律用夹具（`tests/fixtures/*.xml|json`），**测试里不出现真实 Key**。

## 4 · e2e：一条故事 = 搜到 → 点中 → 画出 K 线

```
e2e/providers/<slug>.spec.ts
```

```ts
runProviderStory(page, testInfo, {
  id: 'acme',
  name: 'Acme 美股',
  query: 'AAPL',
  ticker: 'AAPL',
  // skip: () => (process.env.ACME_API_KEY ? undefined : '缺 ACME_API_KEY'),
});
```

helper 会：开图表面板 → 探测 `/data/<venue>/symbols` 非空 → 在选择器里输入 `query` →
点 `data-ticker === ticker` 那一行 → 等顶栏标的变成它 → **断言一页日线 > 1 根**。

那最后一条是硬要求（`e2e/providers/helpers.ts:206-225`）：只断言 200 会放过
「一页只回 1 根」—— 图能画、往左拖没历史，而 HTTP 一直是 200。只有确实只有一根的源才
该写 `assertBarCount: false`。

故事字段：`ProviderStory`（`e2e/providers/helpers.ts:18-45`）—— `discover: 'first'`
给目录会变的源（预测市场）、`acceptBarsFrom` 给多个源共用代码的源（东财/上交所/深交所
都能供 510050；腾讯/东财/TuShare 都能供 600519）。

⚠️ **`query` 写用户会敲的那个字符串**（裸代码），**不要**写成 `venue:TICKER` 作用域：
那种写法能让 `.first()` 稳定落到你这一行，但它是搜索框的进阶语法，不是使用路径 ——
写进故事就等于把一个只有测试需要的东西当成产品设计。同码的消歧靠 `acceptBarsFrom`，
"本源取得到数" 由 helper 最后那段 `${acceptBarsFrom[0] ?? id}:${ticker}` 的日线探测钉住
（`e2e/providers/helpers.ts:218`）。

**新增套件要三处同时改**：建 `e2e/<kebab-name>/`（`NN-*.spec.ts` + `helpers.ts` + `README.md`）、
在 `scripts/e2e.mjs` 里加目录常量、把目录登记进 `.github/workflows/e2e.yml` 的 `SUITES`。
磁盘上有目录但 `SUITES` 里没有，CI 的 `plan` job 会直接 `exit 1`。

## 5 · 提交前

```bash
pnpm --filter dsh-invest-provider-<slug> run check:all   # build → typecheck → node --check → verify:pack → test
pnpm run check:all                                        # 根链（含 build:all、release:order、release:test）
```

根 `check:all` 的末尾两环读的是**包间依赖**：新包要不要先于别人发布，由
`pnpm run release:order` 算出来；顺序错了的症状是用户 `pnpm add` **直接失败**，而报错在
registry 那一侧，和我们自己的代码无关。

`pnpm run verify:pack` 只能证明**你的包是自洽的**，证明不了「别人装得上」——
要证明后者走 `pack` → `verify-installed` → `publish`（见 `CONTRIBUTING.md` 的发布段）。

## 6 · 三个常见假绿

| 看起来绿 | 实际 |
|---|---|
| `check:all` 通过 | 你的包里**没有** `verify-pack.mjs`（仓库里还有 3 个包是这样），打包断了也不会红 |
| e2e 绿 | 只断言了 200；或 `assertBarCount: false` 被当成「先关掉」 |
| 单测绿 | 只测了「空窗口返回空页」这类 happy path，没测「宽窗口取尾」 |

## 7 · 一条自检

改完 manifest 后跑 `describeVenue` 之前，先问自己三个问题：
**这张 caps 里哪一条是我编的？**（`pageSize` 真实上限？`adjust` 真支持？`methods` 真能跑？）
**哪个市场我其实没验证过？** **哪个字段我在注册后还想改？**（那就该在 facet 里读，而不是改 manifest）
