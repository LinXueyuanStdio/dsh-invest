# Changelog

## Unreleased

- **新增 `worldbank:snapshot`**：单个指标在所有经济体上的横截面。省略 `year` 时用
  `mrnev=2` 取各国最近两个非空年度点（值、上期、变化、变化百分比一次给出）；显式
  年份则合并当年与上一年。供「世界」地图按指标着色与全球排名使用。
- **新增 World Bank Open Data API v2 的四个 dataset**（免 Key，同一个 provider 包）：
  - `worldbank:indicator`：按指标 + 国家 / 聚合地区取观测；`from` / `to` 的形状（或
    `frequency`）决定年 / 季 / 月（上游的 date 写法决定频率，不是指标）；`indicator`
    可给多个（`;` / `,` 分隔），指标数 × 国家数 ≤ 12；`limit` 每条序列保留最新 N 个点。
  - `worldbank:indicators`：一个数据库的指标目录（id / name / unit / topics）与 `query`
    子串过滤；上游没有服务端搜索，带 query 时整份 source 指标表拉下来筛，扫描上限
    2000 条（WDI 1498 条可全量；Education Statistics 8450 条 / Global Findex 3313 条
    超过上限 → `bad-args`，去掉 query 仍可翻页）。
  - `worldbank:countries`：296 条国家 / 聚合地区（region、incomeLevel、lendingType、
    首都、经纬度、aggregate），可按 query / region / income 过滤。
  - `worldbank:sources`：71 个数据库的 id / code / name / lastUpdated。
- 指标载荷 `{ readings: [{ country, indicator, points }] }`；`country.id` 取上游数据行的
  `countryiso3code`（行里的 `country.id` 是 ISO2），同一条序列按 (country, indicator)
  分组、points 升序；`value: null` 跳过；月度 / 季度日期归一成 `YYYY-MM` / `YYYY-Qn`。
- 上游的「Invalid value」是 HTTP 200 + `[{"message":[...]}]`（无效 source 回两个
  message 元素）→ 折 `bad-args`；429 → `rate-limited`；其它 HTTP / 形状变化 → `upstream-error`。
- `from` 缺省从 1960 起（不按 limit 往前推：QPSD / GEM 的数据有滞后，推出来的窗口可能
  整个落在数据之后）。
- **多维数据库也能读了**：4 维库（IDS / WDA / ICP / PEFA / GDL / DSI / FPN / FPA …）走
  `/v2/sources/{source}/{concept}/{value}/.../data`；`worldbank:indicator` 新增 `dimensions`
  参数（如 `{ "counterpartArea": "730" }`）指定第 4 个维度，reading 多一个 `dimensions`
  数组（concept / id / label）。平铺接口被 message 120 / 175 拒绝时自动查 concepts 并提示
  缺哪个维度；多维 XML `<wb:error id="160">` 折成 `not-covered`。
- 新增 `worldbank:dimensions`：一个数据库的维度清单，以及某个维度的取值表（`dimension`
  参数；`limit` / `offset` 翻页）。至此 71 个 source 全有读路径：56 个平铺（含 50 SNT
  次国家 Population，要按它的码表给具体国家）、14 个 4 维库走多维接口、1 个无数据（85 SNG）。
- `country` 参数的 `all` 保持小写（上游 `country/ALL` 回 400 HTML，`country/all` 才是全部
  国家）—— 17 个只有 `country/all` 才有数据的库靠它。
- 复核 70 个可读 source 时补的健壮性：非标准时间标签（`2011-21W` / `2030 Target` /
  `2001-2011`）原样保留、按开头年份落位；窗口按时间序号比较（季度库用缺省 frequency 也能
  读到）；缺 country / indicator id 的行用名称兜底；`country` 接受次国家码
  （`ALB_Central_AGG008` / `ID.AC` / `IND_...`）；非 Country 的地区维度（SNM 的
  Admin Region、CPS 的 States、IDD 的 Provinces）按 concepts 的维度名走高级接口。
  完整复核见 `docs/superpowers/specs/2026-12-24-worldbank-coverage-audit.md`。
- `worldbank:sources` 每行加 `conceptCount`（3 = 平铺接口，4 = 多维接口）。
- 宿主 `DatasetProvider` 新增可选 `readTimeoutMs`：worldbank 的 indicator / indicators /
  dimensions 分别放宽到 60 / 20 / 90 秒（多维库冷请求 6–24 秒、50 SNT 39 秒，8 秒缺省会把
  它们砍掉；CDN 热了以后是毫秒级）。

## 0.6.3 - 2026-12-14

- **xlsx 改由共享包提供**：SheetJS 0.20.3 移到 devDependencies，运行期改为依赖
  `dsh-invest-shared`（其中已编译进解析器）；发布清单里不再有 pnpm 11 会拒绝的
  URL 子依赖（`ERR_PNPM_EXOTIC_SUBDEP`）。

## 0.1.0

- 首个版本：注册一个 dataset `worldbank:commodities`（World Bank Pink Sheet 商品月度价）。
- 载荷 `{ readings: [{ id, label, unit, points: [{ date: 'YYYY-MM', value }] }] }`，
  `points` 升序，空匹配回空数组（不是错误）。
- 两个页签：`prices` = 名义美元价格（`unit: 'usd'`，缺省），`indices` = 2010=100 指数
  （`unit: 'index'`）；参数 `group` / `commodity` / `from` / `to` / `limit`。
- 上游是 multi-sheet xlsx：先 GET 月度价页面用正则找 `CMO-Historical-Data-Monthly.xlsx`
  的版本化链接，找不到回退常量；`port.fetchJson({ binary: true })` 拿字节后用 SheetJS 解析。
  表头/数据分界由第一个月份单元格定位，不写死行号。
- 一次 read 最多 12 条 readings、每次只下载一次 xlsx；`minIntervalMs` / `cacheTtlMs` 都是
  6 小时（月频）。
- `…` / `...` / 空单元格视为该月没有报价，跳过不补 0；`**` 脚注（预报序列）只去星号。
- 错误映射：参数错 → `bad-args`；429 → `rate-limited`；5xx / xlsx 解析失败 / 页签或表头
  形状变化 → `upstream-error`。
