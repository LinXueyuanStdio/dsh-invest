# 首页卡片 id 规范（提案）

Status: proposed（2026-11-28；先定规范，不改现有 id）

## 1. 为什么需要

卡片 id 现在同时承担四种身份：

1. 布局行 id（落 `home.sqlite`，跨版本保留）；
2. 卡片组件席位 id（`dsh-invest-home.cards`）；
3. 卡片详情组件席位 id（`dsh-invest-home.card-details`）；
4. `home-card` 页面参数 / `data-card-id` / e2e 选择器。

它**不是** dataset id，也不是 scene id。但现有命名把这三者混在一起：

- `tencent:global`：腾讯包提供 UI，数据来自 `sina:global`，场景是 `market:global`；
- `eastmoney:hot-stocks`：卡片 id 与 dataset id 完全相同；
- `dsh-invest-home:hot`：首页自己的卡，数据来自 `ths:hot-list`；
- `tencent:turnover`：卡片 id 与 dataset id 相同，且前缀 `tencent` 不是包名
  `dsh-invest-provider-tencent-finance` 的后缀。

## 2. 现状审计

当前实际注册的 18 张卡：

| 卡片 id | dataset | scene | 说明 |
|---|---|---|---|
| `eastmoney:today` | `eastmoney:headlines` | — | 卡 id ≠ dataset |
| `eastmoney:hot-stocks` | `eastmoney:hot-stocks` | — | 相等 |
| `eastmoney:hot-sectors` | `eastmoney:hot-sectors` | — | 相等 |
| `eastmoney:limit-up` | `eastmoney:limit-up` | — | 相等 |
| `tencent:turnover` | `tencent:turnover` | — | 相等 |
| `eastmoney:capital-flow` | `eastmoney:capital-flow` | — | 相等 |
| `tencent:global` | `sina:global` | `market:global` | 三者都不同 |
| `eastmoney:ma` | `eastmoney:ma` | — | 相等 |
| `eastmoney:calendar` | `eastmoney:calendar` | — | 相等 |
| `eastmoney:data-center` | 无 | — | 静态入口 |
| `dsh-invest-home:hot` | `ths:hot-list` | — | 卡 id ≠ dataset |
| `eastmoney:st-risk` | `eastmoney:st-risk` | — | 相等 |
| `eastmoney:lockup` | `eastmoney:lockup` | — | 相等 |
| `eastmoney:lhb` | `eastmoney:lhb` | — | 相等 |
| `eastmoney:monitor` | `eastmoney:monitor` | — | 相等 |
| `eastmoney:anomaly` | `eastmoney:anomaly` | — | 相等 |
| `eastmoney:ipo-calendar` | `eastmoney:ipo-calendar` | — | 相等 |
| `eastmoney:hot-rank` | `eastmoney:hot-rank` | — | 相等 |

统计：18 张里 14 张卡 id 与 dataset id 相等，3 张不同，1 张静态。

现有约束只有：

- `docs/home/arch.html` 写「`<plugin>:<local>`，两段都非空」；
- 测试用 `/^[a-z0-9][a-z0-9._-]*:[a-z0-9][a-z0-9._-]*$/` 校验 seed；
- 运行时只查重（同 id 第二次注册抛错），**不校验语法、不校验保留前缀**。

## 3. 问题

1. **前缀语义不明**：它有时是 UI 归属（`tencent:global`），有时是数据源
   （`eastmoney:hot-stocks`），有时是首页应用（`dsh-invest-home:hot`）。
2. **卡 id 与 dataset id 耦合**：多数卡直接复用 dataset id。dataset 换源或改名时，
   卡 id 应保持不变，但看起来像“dataset 的镜像”，容易被一起改掉。
3. **重命名会孤儿化布局行**：布局 DB 只存 id；换 id 后旧行还在，但新卡不认领。
4. **跨命名空间无隔离**：card / dataset / scene / ranking / page kind 都长成
   `<a>:<b>`，人和工具都容易混。
5. **没有保留命名空间**：任何插件都能注册 `dsh-invest-home:*` 或 `market:*`。

## 4. 提案

### 4.1 定义

> 卡片 id 是**布局槽位的稳定标识**，不是数据身份。
> 它标识“这张卡的 UI 与详情组件”，不标识它读哪份数据。

数据源由 `HomeCardDatasetRef` 的 `id` / `scene` 表达；卡 id 只负责布局、席位对齐和详情查找。

### 4.2 语法

```text
card-id  = namespace ":" local
namespace = [a-z][a-z0-9-]{0,31}
local     = [a-z][a-z0-9-]{0,47}
```

- 全小写 ASCII；只允许 `a-z0-9-`；不能以 `-` 开头或结尾；不能连续 `--`。
- 总长 ≤ 80。
- **不再允许 `.` / `_`**：现有卡片 id 都没有用到，dataset 才用它们。
- 现有不符合新语法的 id 一律 grandfathered；新 id 必须通过校验。

### 4.3 namespace：注册方，而不是数据源

- namespace 表示**注册卡片元数据 / UI 的插件**，默认取该插件公开的短 id。
- 对 provider：优先使用它在 dataset / venue 里已经在用的前缀
  （`tencent`、`eastmoney`、`sina`、`ths`），而不是完整包名；
  这样 `tencent:turnover` 与 `tencent:index-quotes` 仍在同一个前缀下。
- 对首页自有卡：固定 `dsh-invest-home`（历史包袱，保留）。
- 新 provider 若还没有自己的 dataset 前缀，就取包名去掉
  `dsh-invest-provider-` 的部分；一个包有多个前缀时，必须在包 README 里写明
  卡片用哪一个。
- **前缀不是数据源**：`tencent:global` 的数据来自新浪，这是允许的；
  数据源看 `dataset` / `scene`，不看卡 id。
- 前缀一旦发布不可变；如果卡的所有权转移到别的包，**保留旧 id**，
  由新 owner 注册同 id（或做布局迁移），不要静默换前缀。

### 4.4 local：语义名，不编码实现

- 用 kebab-case 的语义名：`global`、`hot-stocks`、`etf-holdings`、`data-center`。
- 不写：
  - dataset / scene id（`sina-global`、`market-global`）；
  - 参数（`hot-stocks-limit-20`）；
  - 版本（`v2`、`2026`）；
  - 语言 / 环境 / 部署（`zh`、`prod`、`test`）；
  - 实现细节（`card`、`widget`、`panel`）。
- 变体是不同卡，用不同 local：`hot-stocks` / `hot-stocks-hk`；
  不要用同一 id + 参数表达两张卡。
- 一卡一 id；卡 id 与详情组件 id 必须相同，不设第二套 detail id。

### 4.5 与 dataset / scene 的关系

- 卡 id、dataset id、scene id 是**三个命名空间**；允许字符串偶然相同，
  但相同不构成契约。
- 新卡**默认不要**复用 dataset id 作为卡 id，除非它确实是该 dataset 的 1:1
  视图，并且 owner 接受“dataset 改名 → 卡 id 也要迁移”的耦合。
- 现有 14 张相等的卡保留，不改名。
- 数据源变化时，**卡 id 不变**：`tencent:global` 从 `tencent:global`
  （旧 dataset 占位）迁到 `sina:global` 是正确示范。

### 4.6 生命周期

- 首次发布后卡 id 不可变；布局 DB、缓存、页面参数、e2e 都靠它。
- 改名 = 新 id + 显式迁移（布局行重写 / 别名），不做静默复用。
- 退役 id 不再复用；布局里的旧行照旧保留（现有行为）。
- 版本号属于 dataset / scene 的 `version`，不属于卡 id。

### 4.7 保留 namespace

| namespace | 归属 |
|---|---|
| `dsh-invest-home` | 首页自有卡（保留） |
| `dsh-invest` | 核心保留，不用于卡片 |
| `market` | 行情应用保留（页面 / dataset / 未来卡片） |
| `watchlist` / `asset` | 对应子插件 |
| provider 前缀 | 对应 provider（`eastmoney` / `tencent` / `sina` / `ths` / …） |
| `system` / `core` / `test` / `demo` / `example` / `tmp` | 保留，不允许注册 |

### 4.8 校验

运行时：

- `createHomeCardRegistry.register()` 和 seed 加载时校验语法；非法 id 抛
  `bad-card-id`，不进入布局。
- 保留 namespace 拒绝；是否校验“前缀 == 当前包”需要 owner 信息，可先只做
  文档约定 + 测试，不在运行期猜。
- seed 与注册同 id 仍然允许（seed 被注册覆盖），但同 id 两次注册继续抛错。

测试：

- seed 全部卡 id 用新正则；
- 已知 provider 的注册 id 用新正则；
- 非法示例（裸 id、大写、`_`、`.`、保留前缀）逐个断言拒绝；
- 现有 18 张卡的 id 列表作为快照测试，改名必须显式更新。

## 5. 迁移

1. 本期只加规范与校验，**不改任何现有 id**。
2. 新增卡片按新规则；`tencent:global` 作为“前缀是 owner、不是数据源”的
   文档示例保留。
3. 后续若要把 `dsh-invest-home:*` 改成 `home:*`，必须单独做布局迁移，
   不能只改注册表。
4. 如果未来统一 provider 前缀（例如 `tencent-finance`），同样需要迁移；
   在此之前，以现有 dataset 前缀为准。

## 6. 示例

| 场景 | 建议 id | 理由 |
|---|---|---|
| 腾讯包的全球卡（数据新浪） | `tencent:global` | owner 是腾讯；数据看 dataset |
| 东财热门股票 | `eastmoney:hot-stocks` | 允许；1:1 dataset 视图 |
| 首页自有热榜卡 | `dsh-invest-home:hot` | 首页 owner；dataset 是 `ths:hot-list` |
| 新 provider 的 ETF 持仓卡 | `<provider>:etf-holdings` | 语义 local；dataset 另行声明 |
| 同一 provider 的港股版本 | `<provider>:hot-stocks-hk` | 不同卡，不同 local |
| 反例 | `hot-stocks` | 缺 namespace |
| 反例 | `Eastmoney:HotStocks` | 大写 |
| 反例 | `eastmoney:hot_stocks` | 下划线 |
| 反例 | `eastmoney:hot-stocks-v2` | 版本不进 id |
| 反例 | `eastmoney:hot-stocks-limit-20` | 参数不进 id |

## 7. 待拍板

1. 新 provider 的 namespace 用 dataset 前缀（`tencent`）还是包后缀
   （`tencent-finance`）？本提案建议沿用 dataset 前缀，避免同一包两套名字。
2. 新卡是否**禁止**卡 id == dataset id？本提案建议“默认不相等，允许 1:1
   例外”，避免把现有 14 张卡判成违规。
3. 是否现在就把 `dsh-invest-home:*` 迁成 `home:*`？本提案建议不迁，
   成本高于收益。
4. 运行期是否校验“前缀属于当前包”？需要 registry 增加 owner 字段，
   本提案先只做语法 + 保留前缀。
