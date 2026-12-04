# 08 · 测试与验证

> 引用都是仓库根相对路径 + 行号，核实于 2026-11-27。

三层，各回答一个问题，**别把断言放错层**：

| 层 | 命令 | 回答 |
|---|---|---|
| 一致性套件（纯数据） | `pnpm --filter <包> exec vitest run tests/conformance.spec.ts` | **manifest 合法吗** |
| 包内单测 | `pnpm --filter <包> exec vitest run` | **切面的行为对不对**（URL、解析、分页、分类器、报价 missing） |
| 真实页面 | `DSH_E2E_PATH=e2e/integrations pnpm run e2e` | **用户能不能看见它** |

> `vitest` 有两套配置：核心包 `packages/dsh-invest/vitest.config.ts:35-54` 是 **host（node）+
> client（jsdom）两个 project**；provider 包只有一个 node project
> （`integrations/dsh-invest-provider-alpaca/vitest.config.ts:10-17`），并给 `testing` 值入口
> alias —— 从模板抄的新包再加 `identity`（见 [`../templates/README.md`](../templates/README.md)）。
> 从根跑单测要**指名包**（pnpm isolated linker 让根目录看不到 vitest）。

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

它跑 12 条纯数据检查（`packages/dsh-invest/src/testing.ts:107-323`）：注册期校验 V1–V7、
markets 可空（仅 detail 源）/ `marketKey` 可重现且不重复、市场 display 双语、每个切面的
`caps.markets` ⊆ 声明市场（含 `quote`）、history 周期可翻 Vela 且 `pageSize` 为正、stream 的
`connKey`/`unwatch`、detail 的 section 与实现**双向**一一对应、lake ⊆ history（或
`backfillOnly`）、execution caps 与 adapter 闭集、图标 sanitize、caps 可 JSON 序列化、
display/description 双语。**不建连接、不打网、不造定时器。**

`assertVenue(manifest)` 是同一套检查的一次性版本：跑完把所有失败列在一条消息里
（`packages/dsh-invest/src/testing.ts:325`），适合放进一个 `it`。

传 `existing` 才会查跨 manifest 撞 id。新包照抄这一段就够了 —— 仓库里 19 个包是这么做的。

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
（例：`integrations/dsh-invest-provider-tencent-finance/tests/facets.spec.ts:49-58`）。

**该测什么**（按价值排序）：

1. **一页契约**：给一个宽窗口 + `limit=3`，断言返回的是**最后 3 根**（不是前 3 根）。
2. **空页**：上游 `[]` → `{ bars: [] }`，不抛、不 `not-covered`。
3. **时间戳**：日线是 `00:00 UTC`；分钟带 DST 的那一天（美东 3 月第二个周日）。
4. **解析**：列序、单位、缺失 `volume` 留 `undefined`、`0` 不被当缺失。
5. **错误映射**：429 → `rate-limited`、404 → `not-covered`、5xx → `upstream-error`。
6. **批量报价**（用了才测）：未覆盖的 id 放 `missing`、不抛整批；空 ids 返回空批。
7. **注册**：`apply()` 在假 ctx 上注册一次、撤销一次，不抛（`tests/index.spec.ts`）。
8. **`replace`**（用了才测）：换 caps 生效，disposer 只撤自己的。

**不要测**：解析后的具体文案/日志、上游的真实响应（那是 e2e 或手工）。

## 3 · 断言纪律

- **断言行为，不断言日志文本**：返回值、状态、注册表内容、渲染结果。
  `console` 只用来静音预期噪声；要观察诊断就走代码已经注入的 `warn` 端口。
- 时间相关的用固定窗口（`Date.parse('2026-09-20T00:00:00Z')`），不要 `Date.now()`。
- 上游响应一律用夹具（`tests/fixtures/*.xml|json`），**测试里不出现真实 Key**。

## 4 · e2e：一条故事 = 搜到 → 点中 → 画出 K 线

```
e2e/integrations/dsh-invest-provider-<slug>/venues/<venue-id>/NN-<slug>.spec.ts
# 编号在同一目录内唯一即可；venue-id 用 provider 注册的 id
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

helper 会：开图表面板 → 探测 `/data/<venue>/symbols` 非空（`e2e/support/provider-story.ts:67-83,116-127`）→
新建一张图、打开标的选择器 → 输入 `query` → 点 `.vela-sp-row[data-ticker=...]`（`:158`）→
等真的发出 bars 请求（`:184-203`）→ 等图表状态行退出加载（`:212-216`）→ **断言一页日线 > 1 根**
（`:225-243`，探针走 `/router/history?...&limit=100`）。

那最后一条是硬要求：只断言 200 会放过「一页只回 1 根」—— 图能画、往左拖没历史，而 HTTP
一直是 200。只有确实只有一根的源才该写 `assertBarCount: false`。

故事字段：`ProviderStory`（`e2e/support/provider-story.ts:18-48`）—— `discover: 'first'` 给目录会变的
源（预测市场），`acceptBarsFrom` 给多个源共用代码的源（东财/上交所/深交所都能供 510050；
腾讯/东财/TuShare 都能供 600519）。

⚠️ **`query` 写用户会敲的那个字符串**（裸代码），**不要**写成 `venue:TICKER` 作用域：
那种写法能让 `.first()` 稳定落到你这一行，但它是搜索框的进阶语法，不是使用路径 ——
写进故事就等于把一个只有测试需要的东西当成产品设计。同码的消歧靠 `acceptBarsFrom`，
"本源取得到数" 由 helper 最后那段 `${story.acceptBarsFrom?.[0] ?? story.id}:${ticker}` 的日线
探测钉住（`e2e/support/provider-story.ts:226`）。

**怎么传故事**：

```bash
DSH_E2E_PATH=e2e/integrations/dsh-invest-provider-<slug> pnpm run e2e
DSH_E2E_PATH=e2e/integrations/dsh-invest-provider-<slug>/venues/<venue-id>/NN-<slug>.spec.ts pnpm run e2e
DSH_E2E_PATH=e2e/integrations/dsh-invest-provider-<slug>,e2e/packages/core/mux pnpm run e2e   # 逗号 = 多个路径
DSH_E2E_GREP='binance' pnpm run e2e:run              # 已构建过，按标题筛（--grep）
```

`pnpm e2e` = `build:all` + runner；`e2e:run` 不构建。
`e2e/` 按顶层包分成 `packages/`（核心与各应用包）与 `integrations/`（数据源），
`docs/ journey/ onboarding/ perf/` 留作跨包套件。整合包的故事按形态落位：
`venues/<venue-id>/`（搜到→点中→画出 K 线）、`data/`（直接打 router/data/datasets）、
`ui/`（插件页/设置/账户/下单/自选）。索引见 `e2e/integrations/README.md`。
CI 的套件 id 与目录名不总相同：详情是 `detail → e2e/packages/stock-detail`，
provider 是 `providers → e2e/integrations`；`ccxt` / `longbridge` 各自是独立套件
（`e2e/integrations/dsh-invest-provider-{ccxt,longbridge}`），用 `DSH_E2E_PROJECTS` 收窄。

**新增套件要两处起步**：建 `e2e/packages/<pkg-short>/` 或
`e2e/integrations/dsh-invest-provider-<slug>/`（`NN-*.spec.ts` + `helpers.ts` + `README.md`），
把目录登记进 `.github/workflows/e2e.yml` 的 `SUITES`。`plan` job 会扫描所有 spec，落在任何
已登记 `path` 之外就直接 `exit 1`。挂在 `e2e/integrations/` 下又要独立跑的，再加
`playwright.config.ts` 的 project 与 `SUITES` 里的 `DSH_E2E_PROJECTS`（ccxt/longbridge 就是
这么做的）。**只加故事文件、不把 provider 包 `plugin add` 进 `scripts/e2e.mjs` 的隔离 profile，
故事会在目录探测处 skip**（`e2e/support/provider-story.ts:122-127`）—— 绿得没有意义。

## 5 · 提交前

```bash
pnpm --filter dsh-invest-provider-<slug> run check:all   # build → typecheck → node --check → [verify] → verify:pack → test
pnpm run check:all                                       # 根链：build:all → 各包 check:all → check:skill → check:ui-primitives → release:order → release:test
```

provider 的 `check:all` 顺序在它自己的 `package.json`（host-only：
`integrations/dsh-invest-provider-cninfo/package.json:65`；有客户端半的包在 `check` 与
`verify:pack` 之间多一环 `verify`，`integrations/dsh-invest-provider-tencent-finance/package.json:73`）。
根 `check:all` 的末尾是**四环**，不是两环：`check:skill`、`check:ui-primitives`、`release:order`、
`release:test`（`package.json:20`）。release 的入口是 `scripts/release.mjs`（四步
`order|pack|verify-installed|publish`，`:1-20`）；`scripts/release/` 是它的实现与 `node --test`
用的测试（`package.json:19`）。

`pnpm --filter <包> run verify:pack` 只能证明**你的包是自洽的**，证明不了「别人装得上」——
要证明后者走 `release:pack` → `release:verify-installed` → `release:publish`
（`package.json:16-18`）。顺序错了的症状是用户 `pnpm add` **直接失败**，而报错在 registry
那一侧，和我们自己的代码无关。

## 6 · 四个常见假绿

| 看起来绿 | 实际 |
|---|---|
| `check:all` 通过 | 你的包里**没有** `verify-pack.mjs`（仓库里还有 3 个包是这样），打包断了也不会红 |
| 根 `check:all` 通过 | 新包**没加进** `build:all`/`check:all` 两条显式链时，它根本没跑 |
| e2e 绿 | 只断言了 200；或 `assertBarCount: false` 被当成「先关掉」；或故事在目录探测处 **skip** |
| 单测绿 | 只测了「空窗口返回空页」这类 happy path，没测「宽窗口取尾」 |

CI 的 push/PR **默认只跑 `watchlist`**（`.github/workflows/e2e.yml:98`）；`providers` 只在
`workflow_dispatch` 里用 `suites=providers`（或 `all`）触发，本地绿也不代表 CI 里跑过。

## 7 · 一条自检

改完 manifest 后跑 `describeVenue` 之前，先问自己三个问题：
**这张 caps 里哪一条是我编的？**（`pageSize` 真实上限？`adjust` 真支持？`methods` 真能跑？）
**哪个市场我其实没验证过？** **哪个字段我在注册后还想改？**（那就该在 facet 里读，而不是改 manifest）
