# 宏观 provider 三件套设计（Fed / ECB / BIS）

**Status:** implemented（2026-11-28）
**Date:** 2026-11-28
**目标:** 三个**独立**包 `dsh-invest-provider-federal-reserve` / `-ecb` / `-bis`，各自注册 dataset；
插件页新增 `macro`（宏观）分组。全部 dataset-only、免 key。
**依据:** [ROADMAP](../../provider/ROADMAP.md) §4.3–§4.5、[Fincept 盘点](./2026-11-28-fincept-provider-survey.md) §4.1。

---

## 1 · 范围与非目标

**做**

- 三个包，按供应方命名与建包（不合并、不用 `macro` 之类的主题包名）。
- 每个包只注册 `dataset`：宏观序列没有市场/周期轴，`MARKET_FAMILIES` 里也没有 `macro`。
- 统一载荷形状（§2.1），让卡片与 agent 不必为三个源各写一套解析。

**不做**

- venue / history / K 线（`SeriesKind` 只有 `trade`，宏观曲线不是可交易序列）。
- 推送、实时刷新（上游都是日/月/季频）。
- 宏观日历（那是 `provider-forex-factory` 的活，见 ROADMAP §5）。
- 中国宏观（社融/PMI/中债/LPR）：源未定，见 ROADMAP §6。

---

## 2 · 共同契约

### 2.1 载荷

三个包共用一个形状（各自的 `src/shared/datasets.ts` 里各自声明，不跨包 import）：

```ts
interface SeriesPoint { readonly date: string; readonly value: number }  // 日频 YYYY-MM-DD；月频 YYYY-MM；季频 YYYY-Qn
interface Reading {
  readonly id: string;      // 上游系列 key，可追溯
  readonly label: string;   // 人可读（英文原文或固定短语）
  readonly unit: 'percent' | 'index';
  readonly points: readonly SeriesPoint[];  // 升序（旧 → 新）
}
interface MacroPayload { readonly readings: readonly Reading[] }
```

一次 read 可返回 1–n 条 `readings`（如美元/欧元区政策利率的三种利率）。

### 2.2 时间与单位

- 日频 `YYYY-MM-DD`；月频 `YYYY-MM`；季频 `YYYY-Qn`。**不把月/季假装成某一天。**
- 利率/收益率单位是**百分数数值**（3.31 表示 3.31%），不乘 100、不转小数。
- 指数类（REER、房价指数、信贷缺口）单位 `index`。

### 2.3 参数与错误

- 通用参数：`from` / `to`（格式随源）、`limit`（点数上限），以及各包自己的 selector。
- 坏参数 → `bad-args`（核心折 `bad-request`）。
- 上游 429 → `rate-limited`；5xx / 形状变化 → `upstream-error`；**空序列是合法的空 `points`**，不是错误。
- 每个 dataset 声明 `minIntervalMs` 与 `cacheTtlMs`：日频 1 小时，月/季频 6 小时。
- 出站一律 `port.fetchJson`，带 UA；HEADERS 与超时归核心。

### 2.4 包结构（照 `provider-cftc`）

```
src/index.ts            name / inject ['invest'] / apply → ctx.invest.provideDatasets
src/shared/datasets.ts  dataset id、上游常量、载荷类型
src/host/datasets.ts    paramsOf / url / parse / DatasetProvider[]
tests/                  index.spec.ts（注册与撤销）+ datasets.spec.ts（参数、URL、解析、错误）
```

`manifest.plugin` 不需要（没有 venue）；但每个 `DatasetProvider` 要 `plugin: name`（apply 里补）。

---

## 3 · 各包（端点均已实测，2026-11-28）

### 3.1 `provider-federal-reserve` —— 2 个 dataset

| dataset | 上游 | 参数 | 实测 |
|---|---|---|---|
| `fed:h15` | `federalreserve.gov/datadownload/Output.aspx?rel=H15&series=bf17364827e38702b42a58cf8eaa3f78&from=<MM/DD/YYYY>&to=<MM/DD/YYYY>&filetype=csv&label=include&layout=seriescolumn&type=package` | `maturity`（`1m`…`30y`，缺省 `10y`）、`from`、`to`、`limit` | 2026-01-01→2026-11-28：200 / 17.6 KB |
| `fed:sofr` | `markets.newyorkfed.org/api/rates/{secured,unsecured}/{sofr,effr}/search.json?startDate=&endDate=` | `rate`（`sofr` / `effr`）、`from`、`to`、`limit` | SOFR 3.92 / EFFR 3.88（2026-11-20） |

**H.15 解析要点**

- CSV 前 5 行是元数据，第 6 行才是表头（首列 `Time Period`）。
- 期限与列的对应**从第 1 行描述里解析**（`at 10-year constant maturity`），不要写死列序。
- 空值是 `ND` 或空串 → 跳过该点（不当 0）。
- `from` / `to` 必须是 **MM/DD/YYYY**；写成 ISO 会回 **0 字节**（实测）。
- 只回选中的那个期限的一列；默认窗口一年，避免整表（1 MB）。

**NY Fed 解析要点**

- 载荷 `{refRates:[{effectiveDate, percentRate, type, …}]}`，**倒序**返回 → 升序输出。
- 同一 `search.json` 里 `revisionIndicator` 非空的行是修正值，按上游原样保留。

### 3.2 `provider-ecb` —— 3 个 dataset

| dataset | 上游（`?format=csvdata`） | 参数 | 实测 |
|---|---|---|---|
| `ecb:yield-curve` | `data-api.ecb.europa.eu/service/data/YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_{maturity}` | `maturity`（`2Y` / `5Y` / `10Y`，缺省 `10Y`）、`from`、`to`、`limit` | 10Y 2026-11-26 = 3.3053 |
| `ecb:policy-rate` | `…/data/FM/B.U2.EUR.4F.KR.{MRR_FR,DFR,MLFR}.LEV` | `rate`（`MRO` / `DFR` / `MLF`，缺省 `DFR`） | MRO 2.65（2026-09-16） |
| `ecb:hicp` | `…/data/ICP/M.U2.N.000000.4.ANR` | `area`（缺省 `U2`）、`from`、`to`、`limit` | 2025-11 = 2.1 |

**要点**

- `FM` 的 FREQ 是 **`B`（工作日）**；写成 `F` 会 **404**（实测）。
- `csvdata` 返回完整维表 + `TIME_PERIOD` / `OBS_VALUE`；只取需要的列，别把整行列出来。
- 月频 `TIME_PERIOD` 是 `YYYY-MM`；日频是 `YYYY-MM-DD`；按原样输出。

### 3.3 `provider-bis` —— 4 个 dataset

端点统一 `stats.bis.org/api/v1/data/{flow}/{key}/all?format=csv&lastNObservations=N`
（CSV 列 `TIME_PERIOD` / `OBS_VALUE`）。

| dataset | flow | key | 参数 | 实测 |
|---|---|---|---|---|
| `bis:policy-rate` | `WS_CBPOL` | `D.{area}` | `area`（缺省 `US`）、`limit` | US 3.875（2026-11-24） |
| `bis:credit-gap` | `WS_CREDIT_GAP` | `Q.{area}` | `area`、`limit` | US 150.9985（2026-Q1） |
| `bis:house-price` | `WS_SPP` | `Q.{area}` | `area`、`limit` | US 154.2147（2026-Q2） |
| `bis:reer` | `WS_EER` | `M.R.B.{area}` | `area`（缺省 `US`）、`limit` | US 108.89（2026-10） |

**要点**

- 旧 flow 名 `WS_CRD` / `WS_HP` / `WS_REER` 现在 **404**；以 2026-11-28 的 dataflow 清单为准。
- `area` 不是纯 ISO：`XM` = 欧元区；只做白名单校验（`^[A-Z]{2,3}$`）。
- `lastNObservations` 要显式给（默认取 `limit`），否则整段历史都回来。
- 季频 `TIME_PERIOD` 是 `YYYY-Qn`，原样输出。

---

## 4 · 分组（核心侧，主 agent 做）

新加 `macro` 组（`ProviderGroupId` + `PROVIDER_GROUPS` + 中英 `pluginGroup.*`），成员是三个统计源；
`futures` 组已随 `cftc` 存在。两者**不合并**。

---

## 5 · 验收

每个包：

1. `pnpm --filter <包> run check:all` 绿（build / typecheck / node --check / verify:pack / vitest）。
2. 真实读取一次，值可核对：H.15 10Y 与财政部当日一致；ECB DFR 与 ECB 官网一致；BIS 政策利率 US 有最近一期。
3. 形状变化/空数据/429 三种情况在测试里各有断言。

---

## 6 · 风险

- **上游改名**：本次已遇到 BIS 的 flow 改版；错误映射要能区分 `not-covered`（系列不存在）与 `upstream-error`（5xx/坏形状）。
- **日期格式陷阱**：H.15 只认 MM/DD/YYYY；ECB `FM` 只认 `B` 频率。都写进测试。
- **数值口径**：百分数就是 3.31，不乘 100；指数类标 `index`。

---

## 7 · 实施计划（子 agent 分工）

| 任务 | 谁 | 交付 |
|---|---|---|
| A · `provider-federal-reserve`（2 dataset） | 子 agent `fed` | 包内 check:all 绿 + 一次真实读取的值 |
| B · `provider-ecb`（3 dataset） | 子 agent `ecb` | 同上 |
| C · `provider-bis`（4 dataset） | 子 agent `bis` | 同上 |
| D · `macro` 分组 + catalog/i18n + root/workbench/README/ROADMAP + 总验收 | 主 agent | 三包都进 build/check 链、插件页有 `宏观` 组 |

子 agent 的边界：

- 只在 `integrations/dsh-invest-provider-<slug>/` 里改；
- 不跑 `pnpm install`、不动根 `package.json` / workbench / 核心 / 别的包；
- 骨架已由主 agent 从 `provider-cftc` 复制并改名，**实现与测试必须按本 spec 重写**（不要残留 cftc 的列名/文案）。

---

## 8 · 实施记录（2026-11-28）

三个包都已落地并通过 `check:all`：`federal-reserve` 29 用例、`ecb` 25 用例、`bis` 18 用例；
插件页的 `macro` 组、catalog、i18n、root 两条链、workbench 依赖与 patch 都已接上。

与 spec 的偏差（都是实测后的修正）：

1. **H.15 的查询串必须手拼**：`from` / `to` 里的 `/` 一旦被百分号编码就回 **0 字节**，
   而 `URLSearchParams` 一定会编码。包里改成手拼并加了「不含 `%2F`」的用例。
2. **BIS 的 `credit-gap` 一次回 3 条序列**（HP 趋势 / 实际比率 / 缺口），`house-price` 回 2 条
   （实际 / 名义）。载荷本来就允许 1–n 条 `readings`，所以没有改契约；`id` 用上游 series key。
3. **BIS 的 flow 名是新的**：`WS_CBPOL` / `WS_CREDIT_GAP` / `WS_SPP` / `WS_EER`；
   旧名 `WS_CRD` / `WS_HP` / `WS_REER` 已 404。
4. **ECB 的 `ICP` flow 已停用**（最新观测 2025-12），`ecb:hicp` 目前只能给历史；
   新 HICP flow 的 series key 不同，切换是跟进项（见 ROADMAP §10）。
