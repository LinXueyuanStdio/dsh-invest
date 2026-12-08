# 02 · 仓库与包边界

> 目标形态：**一个 core 包 + 一族平级插件 + 一组执行器库包 + 发布形态（bundle / CLI）**，
> 全部住在同一个 pnpm workspace 里。
> 这份文档定的是**边界**：谁可以 import 谁、每个包对宿主声明什么、门禁在哪一层跑。
> 边界定错的代价是"两份核心同时在跑"，那是最难查的一类故障。

<a id="d-08"></a>
## 1 · 一个硬约束（先写在最前面）

> **npm 包名 `dsh-invest` 不变。**

它同时是：客户端模块加载器的 id（`window.__ModuleLoader__.load({ id })`，
Desktop 会校验它等于 `package.json.name`）、host 路由前缀（`/dsh-invest/*`）、
`cordis.patch.yml` 里的 profile 实例 id、locale 命名空间。
搬到 `packages/dsh-invest` 只是目录变化，**这四个身份一个都不许动**，
否则已装用户的升级会静默失败。

## 2 · 目录形态

```
dsh-invest/                          仓库根：workspace 清单、锁文件、仓库级文档
├─ package.json                      private：脚本一律**转发**到各包；packageManager 钉住 pnpm 版本
├─ pnpm-workspace.yaml               workspace 成员（`packages/*`、`packages/*/*`、`integrations/*`、`apps/*`）
│                                    + pnpm 供应链策略（allowBuilds / minimumReleaseAge）
├─ pnpm-lock.yaml                    唯一的锁文件（pnpm workspaces）
├─ packages/
│  ├─ dsh-invest/                    ★ 核心（name 仍是 "dsh-invest"，双半 DSH 插件）
│  │  ├─ src/index.ts                host 半入口：注册面 / 取数 / 交易 / 回测 / 路由
│  │  ├─ src/client/index.ts         client 半入口：窗口管理器 + 插件宿主 + 外壳
│  │  ├─ src/shared/**               双半共享的纯类型与常量（无 IO、无宿主依赖）
│  │  ├─ src/host/**                 注册面 / 选源与取数 / 行情湖 / 交易 / 回测 / 路由
│  │  ├─ src/client/**               窗口管理器 / 页面栈 / 图表接缝 / 内建视图
│  │  ├─ cordis.patch.yml / locale/ / icon.svg
│  │  ├─ package.json                name: "dsh-invest"
│  │  └─ README*/CHANGELOG/LICENSE/THIRD-PARTY-NOTICES   ← 随包发布
│  ├─ dsh-invest-home/               ★ 应用子插件：首页（发现页 / 头像 / 搜索 / 消息）
│  ├─ dsh-invest-market/             应用子插件：行情页（全球 / 指数 / 分时 / 排行 / 热点 / 资讯）
│  ├─ dsh-invest-watchlist/          应用子插件：自选（右栏 tab + 工作台窗口）
│  ├─ dsh-invest-asset/              应用子插件：资产页（持仓 / 敞口 / 盈亏 / 对账）
│  ├─ dsh-invest-pine/               应用子插件：Pine 指标引擎（AGPL-3.0-only）
│  ├─ dsh-invest-executor-context/   应用子插件：执行会话的「交易动态 + 动作」页签
│  ├─ core/                          executor 内核库包（private）：dsh-invest-executor / -executor-clock / -executor-loop
│  ├─ session/                       executor 会话库包（private）：-executor-session / -session-format / -session-persistence / -session-persistence-jsonl / -session-persistence-sqlite / -session-projection / -session-title
│  ├─ client/                        executor 浏览器半库包（private）：-executor-session-ui / -executor-action-ui / -executor-ticket / -executor-ui / -ui-primitives
│  └─ api/                           executor host 读取面库包（private）：-executor-api / -executor-bridge
├─ integrations/                     ★ 数据源 / 券商接入插件：26 个 dsh-invest-provider-*（清单见 §2.5）
├─ apps/
│  ├─ dsh-invest-workbench/          bundle：cordis.patch.yml（33 个组件行）+ dependencies，无运行期代码
│  └─ dsh-invest-cli/                CLI：把动作注册表投影成命令（bin 只有 `dsh-invest`）
├─ AGENTS.md / COMPATIBILITY.md / CONTRIBUTING.md   仓库级文档，不进包
├─ docs/architecture/                本目录
└─ references/                       8 个参照项目的 symlink（只读）
```

**M0 已经落地的形态**：核心包的 `src/`、`tests/`、`scripts/`、`locale/`、
`cordis.patch.yml`、`tsconfig*.json`、`vitest.config.ts`、`package.json` 与
随包发布的几份文档**整体搬进** `packages/dsh-invest/`；根目录只剩
workspace 清单、锁文件、仓库级文档与转发脚本。

**包管理器是 pnpm**（版本 `pnpm@11.8.0` 由根 `package.json` 的 `packageManager` 钉住，
CI 的 `pnpm/action-setup` 从那里读；参照物是 [`references/DSH-better-sidebar`](../../references/DSH-better-sidebar)
的同一套做法）。M0 时这里是 npm workspaces，改动一次性覆盖四处：锁文件
（`package-lock.json` → `pnpm-lock.yaml`）、CI（`npm ci` → `pnpm install --frozen-lockfile`
+ `cache: pnpm`）、发布（`npm publish -w` → `pnpm -C packages/dsh-invest publish`）、
打包验证（`npm pack` → `pnpm pack`）。

下面几条**会在多包阶段咬人**的差别，现在写下来：

- **pnpm 用 isolated linker，不做 npm 那种全量 hoist**。每个包只能看见自己
  `package.json` 里声明过的依赖 —— 所以「本地能跑、用户机器上找不到模块」这类问题
  在开发机上就会先炸，而不是等到 `verify:plugin` 的依赖声明检查。
- **从根跑单个测试必须指名包**：`pnpm --filter dsh-invest exec vitest run <file>`。
  根目录看不见 vitest（全量 hoist 不存在的直接后果），直接 `npx vitest` 会去 registry
  现装一个 —— 跑的不是本仓库的测试。
- **包间依赖必须写 `workspace:` 协议**。写普通 semver 会让 pnpm 去 registry 找
  `dsh-invest`，找到的是**已发布的旧版核心** ⇒ 同进程两份核心（见 §3 铁律 1）。
- **安装脚本默认不执行**（供应链保护）。需要跑脚本的依赖要显式列进
  `pnpm-workspace.yaml` 的 `allowBuilds`（现在只有 esbuild 的 `postinstall`）。
- **pnpm 11 默认 `minimumReleaseAge` = 24h**：发布不足一天的版本拒绝安装，且
  **每次 install 都会用当前策略复核 lockfile**。`@rollup/*` 的平台二进制与主包同批
  发布，被 vitest → vite 拖进 lockfile 时会撞上这个窗口；项目**不设**
  `minimumReleaseAgeExclude`，要么等满 24h，要么在策略生效的环境里重解析。
  **不要**用 `minimumReleaseAge: 0` 把整条保护关掉（见 `pnpm-workspace.yaml` 里的注释）。

⚠️ **构建工具链仍然没有上提**：`esbuild-config.mjs` / `build.mjs` / `verify.mjs` /
`verify-plugin.mjs` / `watch.mjs` 住在核心包里（`packages/dsh-invest/scripts/`），
每个插件包自带一份自己的 `scripts/`（其中 13 个插件包直接 `import` 核心的
`esbuild-config.mjs` 取 external / banner，其余各写一份）。根只做**排序与转发**——
即使已经有 6 个应用子插件与 26 个 provider，`check:all` 仍是一条按依赖序排好的长命令，
不是一套参数化的多包构建器。


M0 的那次搬动是：`src/**`、`tests/**`、`locale/**`、`cordis.patch.yml` **整体 `git mv`** 进
`packages/dsh-invest/`，不留兼容层——0.1.0 只有一个用户在装（见 07 的版本策略）。

## 2.5 · 插件族的目录形态（2026-11 现状）

核心之外，**每一个内置能力都是一个独立包**。理由只有一条，但它是硬的：

> **同一进程内的文件夹可以偷偷 import 核心内部，于是"公开服务面够不够用"这个问题
> 永远得不到回答。** 独立包由构建期纯度门保证（host 半只许 `import type` 核心），
> 所以"内置件能不能只靠公开面写出来"每天都被验证一次。
> 参照物：`DSH-better-sidebar` 把它的终端 tab 做成**它自己的一个包**，而不是核心里的一个文件夹。

```
packages/
├─ dsh-invest/                     ★ 核心（双半）：注册面 + 取数 + 交易/回测 + 窗口管理器 + 外壳
├─ dsh-invest-home/                首页（发现页 / 头像 / 搜索 / 消息）
├─ dsh-invest-market/              行情页（全球 / 指数 / 脉搏 / 分时 / 排行 / 热点 / 资讯）
├─ dsh-invest-watchlist/           自选（右栏 tab + 工作台 watchlist:table 窗口）
├─ dsh-invest-asset/               资产页（账户/策略持仓、敞口、盈亏与对账）
├─ dsh-invest-pine/                Pine 指标引擎（AGPL-3.0-only，注册进 investIndicatorEngines）
├─ dsh-invest-executor-context/    执行会话的「交易动态 + 动作」页签（只注册页签）
├─ core/                           executor / executor-clock / executor-loop
├─ session/                        executor-session / -session-format / -session-persistence
│                                  / -session-persistence-jsonl / -session-persistence-sqlite
│                                  / -session-projection / -session-title
├─ client/                         executor-session-ui / -action-ui / -ticket / -ui / -ui-primitives
└─ api/                            executor-api / executor-bridge

integrations/
└─ dsh-invest-provider-*（26 个，清单见下表）

apps/
├─ dsh-invest-workbench/           bundle（33 个组件行，无运行期代码）
└─ dsh-invest-cli/                 CLI（bin 只有 `dsh-invest`）
```

### 六种形态，别混

| 形态 | 是不是 DSH 插件 | 成员 | 证据 |
|---|---|---|---|
| **核心** | 是（双半） | `dsh-invest` | `package.json` 的 `dsh.bundle` + `dsh.client` |
| **应用子插件** | 是（双半；host 半通常很薄） | 6 个：`dsh-invest-{home,market,watchlist,asset,pine,executor-context}` | 同一套 `dsh.bundle`；`peerDependencies` 指核心 |
| **数据源 / 券商插件** | 是 | 26 个 `integrations/dsh-invest-provider-*` | 同一套 `dsh.bundle`；host 半注册 venue / dataset / scene |
| **执行器内核库包** | **否**（private，无 `dsh` 元数据） | `packages/{core,session,client,api}/` 共 16 个 | `exports` 指 `src/index.ts`；核心 `src/index.ts` 直接 import |
| **bundle** | 否（发布形态） | `apps/dsh-invest-workbench` | `cordis.patch.yml` 33 行 = 1 核心 + 6 应用子插件 + 26 provider |
| **CLI** | 否 | `apps/dsh-invest-cli` | `bin: { "dsh-invest": "./bin/dsh-invest.js" }`，`bin/` 是构建产物 |

**数据源也是插件** —— 这一条是 [`06`](./06-plugin-contract.md) 那个"留位"判据的试纸：
一个新数据源如果只能靠改核心才能接进来，那核心就缺一个位置（是缺陷，不是非功能）。

### 26 个数据源插件（`integrations/`）

| provider（省掉 `dsh-invest-provider-` 前缀） | 接什么 |
|---|---|
| `tencent-finance` | 腾讯 A 股 / 指数公开 K 线、A 股目录、日线湖驱动、详情盘口 |
| `eastmoney` | 东财场内 ETF 目录 + 前复权 K 线、A 股新闻 / F10、发现页卡片 |
| `sse` | 上交所场内 ETF（目录 + 日线；周/月由日线聚合） |
| `szse` | 深交所场内 ETF（目录 + 日线；周/月由日线聚合） |
| `fmp` | FMP 美股 EOD（需 API Key；目录两级降级） |
| `binance` | Binance 现货/永续：行情、交易执行器、交易所适配器、湖驱动、图表 provider |
| `ccxt` | CCXT 全交易所（curated 6 + 运行时发现长尾；venue id 一律 `ccxt.<上游 id>`） |
| `polymarket` | Polymarket 预测市场（事件合约；目录 / 概率 K 线 / 快照 / 简况，只读） |
| `ths` | 同花顺人气热榜 + 北向 + 涨停揭秘（三个 dataset） |
| `sina` | 新浪全球行情快照（dataset）；指数成分回退、期权链、期货/贵金属 K 线 |
| `cnindex` | 中证/国证官方指数成分与估值（dataset） |
| `lixinger` | 理杏仁指数/个股/基金多面 dataset（Token 走 providerConfig） |
| `tushare` | TuShare 沪深京三份 venue + 估值/财务/资金面 dataset（需 Token） |
| `infoway` | Infoway 全球九市场（美股/港股/A 股/日股/印股/韩股/台股/加密/外汇；需 API Key） |
| `cninfo` | 巨潮资讯公告（详情面板的 `announcements` section） |
| `coindesk` | CoinDesk 加密资讯 RSS（详情面） |
| `theblock` | The Block 加密资讯 RSS（详情面） |
| `coingecko` | CoinGecko 币种资料（只做 profile） |
| `longbridge` | 长桥港股/美股行情 + 账户 + 交易执行器 |
| `yahoo` | Yahoo 美股 / 港股 / A 股分钟与日线（免 Key，非官方接口） |
| `polygon` | 美股分钟与日线（需 `POLYGON_API_KEY`） |
| `twelvedata` | 美股分钟与日线（需 `TWELVEDATA_API_KEY`） |
| `alpaca` | 美股分钟与日线（需 `APCA_API_KEY_ID` / `APCA_API_SECRET_KEY`） |
| `tiingo` | 美股分钟与日线（需 `TIINGO_API_KEY`） |
| `futu` | 本机 FutuOpenD（港股/美股/A 股，WS 33333，免 Key） |
| `viben` | Viben 社区（首页关注 / 发现 / 推荐 / 热榜；匿名可读） |

目录名一律等于包名；venue id 是**公共身份**（见 21 的聚合器命名空间），上游写法只在 provider 内部。

### 插件与库包的共同约束

| 约束 | 内容 |
|---|---|
| **命名** | `dsh-invest-<slug>`，slug 用**短名**（`watchlist` 而不是 `watch-list`）。因为它同时是模块加载器 id、locale 命名空间；核心名 `dsh-invest` 不可变（[D-08](#d-08)） |
| **依赖方向** | 应用子插件 / 数据源插件 →(peer，仅类型)→ 核心。**禁止**插件之间横向值依赖（要协作就走核心的服务面 + 受限事件总线，[U-12](./06-plugin-contract.md#u-12)）。执行器内核库包不是插件：它们被核心**直接 import**，与核心同一次构建、同一个进程 |
| **package.json** | 插件对核心只放 **`peerDependencies`**（+ `devDependencies: workspace:*` 供构建），**绝不放 `dependencies`** —— 放进去包管理器会装出**第二份核心**，于是两份注册表、两套状态；症状是"插件注册成功了，但界面上什么都没有"。第三方运行时依赖（`lucide-react` / `ccxt` / `@luxalgo/vela`）照常放 `dependencies` |
| **发布** | 核心、6 个应用子插件、26 个数据源插件、workbench、CLI **都是可独立发布的 npm 包**（`publishConfig.access: public`，版本各自升）。Pine 是 AGPL-3.0-only，与 MIT 的其余包分开分发 |
| **每个插件包自带** | `package.json` / `cordis.patch.yml` / `locale/*.json` / `tests/` / `scripts/`；host 半 `src/index.ts` 必有，带 UI 的追加 `src/client/`，`icon.svg` 可选（多数有）。内核库包只有 `src/`、`tests/` 与 `exports` |

### 组合包：把已有包再装一遍（发布形态，不是插件）

`apps/dsh-invest-workbench` 是**唯一一个不含运行期代码的包**：它由 `cordis.patch.yml`
（**33 行**，每行一个 `insert`，每行的 `name` 都是**别的包**）与 `dependencies` 组成，装它就等于把
内核、6 个应用子插件与 26 个数据源逐个装上。DSH 管这个叫 **bundle**，形状照 `references/deepseek-harness` 的
`packages/bundle/web-app`（依赖上百个包、零行胶水）与 `packages/experimental/plugin-market-bundle`。

它不推翻上表：bundle 既不是插件、也不是库包，只是**发布形态**：
组件仍是各自独立的包（可单独安装、单独发版），workbench 只声明"这几个一起装"。
装它以后，插件页把这份 patch 的每一行显示成它的一个组件 —— 那是宿主 `BundleRowInfo` 的定义，
不是我们另画的界面。

三条代价写在该包 [`README`](../../apps/dsh-invest-workbench/README.md)：行与依赖必须**双向**
一致（漏一行 = 装了但没有那个市场，且**不报错**）、发布顺序必须**先组件后组合包**、这里
**不放任何 provider 实现**（放下就失去"单独装一个源"的能力）。

发布顺序不靠人记：`pnpm run release:order`（`scripts/release/`）按**安装时会解析的段**
（`dependencies` / `optionalDependencies`）做拓扑排序，`peerDependencies` 只在不与安装边矛盾时
参与 —— 判据抄自 `references/deepseek-harness` 的 `scripts/release/families.ts` 的 `publishOrder`
（`:165`，该 checkout 的 `@deepseek-ai/dsh-base` = 0.2.1-rc.3），它的注释逐字写着 *"npm never
installs a peer on the package's behalf — an unmet peer is a warning, not a resolution failure"*。
同一层还守住了 AGENTS.md 那条「包间依赖一律 `workspace:`」：写成普通 semver 会让 pnpm 去
registry 找已发布的旧版。整条链是 `order → pack → verify-installed → publish`
（`scripts/release.mjs`）：打包产出 `dist/npm/` 与 `publish-order.txt`，上传只认那个目录里的
字节，对 registry 分「没有就发 / 同 integrity 就跳过 / 不同就失败」三态决定 —— 所以重跑安全，
而"改了东西没升版本号"是一次红灯。

### 为什么组合视图与下单动作应该分开（未来的包）

**当前两者都在核心**：组合视图是 `/trading` 的账本投影，下单与订单账本在 `host/trading/`。
若将来拆包，边界按它们的**认识论地位**划（见 [12](./12-user-data.md)）：`portfolio` 是**视图**
（把 `fill` 与 `holding` 放在一起、把差异显式呈现出来），`order` 是**动作**（发单、订单账本、对账）。
一个不碰网络、一个要碰网络；一个可以在 T1 就发，一个必须等到 T3 且有执行会话与审批。
把两者塞进一个包，会导致"我只想看持仓"必须装上下单能力。

<a id="d-07"></a>
## 3 · 依赖方向（三条铁律）

```
        ┌──────────────────────────────────────────┐
        │              DSH 宿主（harness）          │
        │  slots / layout / locale / configForms    │
        │  storage / webServer / connection         │
        └──────────────────────────────────────────┘
                 ▲                          ▲
                 │ 只依赖宿主                │ 只依赖宿主
        ┌────────┴────────┐        ┌────────┴─────────┐
        │  dsh-invest     │◄───────│  dsh-invest-*    │
        │  核心           │ 运行时  │  应用 / 数据源插件 │
        │  ctx.invest     │ 服务面  │                  │
        └─────────────────┘        └──────────────────┘
                 ▲
                 │ import type（编译期，产物里没有）
```

1. **插件的 host 半永不 value-import 核心。** 只允许 `import type` 触发类型合并
   （`declare module '@deepseek-ai/cordis'`）。**唯一的值例外是
   `dsh-invest/identity`**（`marketKey` / `marketOfKey` / `parseInstrument` 等纯函数，
   入口文件没有任何运行时依赖），因为市场键只能有一处拼法；构建正则对这条子路径
   显式放行（`integrations/*/scripts/build.mjs` 的 `replaceAll('dsh-invest/identity', '')`）。
   理由不是洁癖：DSH 的客户端模块系统按包各自 `load`，host 半一旦 value-import，
   核心的实现会被打进插件产物，**两个副本各自持有一份状态**
   （两份注册表、两次 UI 注册）。每个插件的 `scripts/build.mjs` 用 `CORE_IMPORT`
   正则与核心浏览器半 marker 做构建期检查。
   ⚠️ **浏览器半不是同一条规则**：
   - 可以 value-import `dsh-invest/client` 已导出的公共件（`motion` / `PageHeader`）。
     构建里只把 **`dsh-invest/client`** 写成 `external`；它由宿主模块表按包 id
     `dsh-invest` 共享（`stripClientSuffix` 把 `/client` 折掉），运行时仍是同一份核心。
   - **`dsh-invest/identity` 必须打包进产物，不能 external。** 宿主客户端模块表只给每个包
     登记 `./client` 一个 id，没有 `dsh-invest/identity` 这一行；把它留成运行期
     `require` 会在浏览器里抛 `missed the module table`，整份插件（连同它注册的所有
     卡片）静默不激活。它无状态、无运行时依赖，打包一份副本是正确的。
   - ⚠️ esbuild 的包名 external 会连子路径一起外部化：浏览器构建里只写
     `'dsh-invest/client'`，**不要再写 `'dsh-invest'`**（eastmoney 的七张首页卡片曾因此
     全部显示「卡片组件未加载」）。`packages/dsh-invest/tests/build/config.spec.ts`
     扫描全部 client 构建的 external 行挡住这条回归；东财/腾讯的产物自检还要求客户端
     产物里零 `dsh-invest` 运行期 import。
2. **核心永不 import 插件。** 核心不知道 `home` / `watchlist` / 任何 provider 存在。
   它只知道「有人注册了一份 manifest / 一个窗口类型 / 一个一级页面」。
   这条保证插件可以被单独卸载。
3. **`src/shared/` 只放纯数据**（类型、常量、纯函数），不许出现 `node:*`、
   `react`、宿主服务。它被同一个包的两半内联——这是"两半不可能漂移"的机制，
   在 [05](./05-data.md) 里会被推到"契约类型双半共享"。

## 4 · 核心对宿主声明什么

照现有约定（[`AGENTS.md`](../../AGENTS.md) 的"服务注入判据"）：

| 位置 | 声明 | 理由 |
|---|---|---|
| host 半 | **无静态 `inject`**；动态 `ctx.inject(['webServer'])` | 没有 web 服务时核心仍可加载，只是不注册路由。`credentials` / `sessions` / `workspaceRegistry` / `agents` / `userQuestions` / `approval` / `skills` / `tools` / `storageDomain` 也都是动态注入 |
| client 半 | 静态 `inject: ['slots']` | `slots` 是外壳核心，任何部署都在；静态声明才让 `ctx.slots` 是合法属性访问 |
| client 半 | 动态 `ctx.inject([...])`：`sidebarRightTabs` / `locale` / `configForms` / `uiWorkspace` / `workspaces` / `pluginNavigation` / `sessions` / `connection` | 都可缺席；缺席即降级，绝不阻塞激活 |

⚠️ **除 `slots` 外一律不进静态 `inject`**：静态 inject 只有"必需"语义，
服务不到插件就永不激活（[01](./01-scope.md) 的 Q1 已经裁定为 B 方案）。

## 5 · 子插件对宿主声明什么

每个子插件是一个**完整的 DSH 双半插件**，因此它自己声明：

```jsonc
// packages/dsh-invest-watchlist/package.json
{
  "name": "dsh-invest-watchlist",
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      // 包级到达顺序（不是服务注入）：核心的浏览器半必须先到
      "inject": ["dsh-invest"]
    }
  }
}
```

- **`dsh.client.inject: ["dsh-invest"]`** 保证核心的 client bundle 先到达。
  注意这个字段的语义是**包名到达顺序**，与 cordis 服务注入无关——两者别混。
- **服务依赖靠动态 `ctx.inject(['invest'], cb)` + 形状再证**。
  这样"装了子插件但没装核心"或"核心版本太老"都只是**不注册**，不是崩溃。
- 子插件的 host 半通常**很薄**：它自己的路由（如果有）自己注册，
  需要数据就 `ctx.inject(['invest'], …)` 拿核心的数据服务面。

### 5.1 类型产物必须**不对称**（这条参照项目给了两个相反的答案）

| | dsh-context 0.70.0 | dsh-better-sidebar 0.25.0 | 我们 |
|---|---|---|---|
| host 半类型 | `lib/index.d.ts`，`exports["."].types` | `lib/types/index.d.ts` | ✅ 出 |
| client 半类型 | **刻意不出**（`tsdown.config.ts` `dts:false`；`exports["./client"]` 无 `types` 条件） | **出**，放 `lib/types/client/service.d.ts`，且 `exports["./client/service"].types` 指向它 | ✅ **出**：`lib/client/index.d.ts` + `lib/client/service.d.ts`，`exports["./client"]` / `["./client/service"]` 各自指过去 |

两边的理由都成立，所以这里不是"谁对"，而是**消费者的需要不同**：

- dsh-context 的 client 半没有外部消费者——它自己的模块是 CJS 闭包，
  外面套着 `__ModuleLoader__.load({...})` 的 banner/footer，`.d.cts` 会被这层包装弄坏。
  于是它干脆不发，"反正没人 import 我"。
- **我们的 client 半一定要被 import——契约侧只 import 类型**（[02 §3 铁律 1](./02-repo.md)）。
  子插件要写 `import type {} from 'dsh-invest/client/service'` 来触发
  `declare module '@deepseek-ai/cordis'` 的类型合并，拿不到类型它就只能在
  `(ctx as any).invest` 里瞎摸。（UI 公共件如 `motion` / `PageHeader` 是值导出，
  可以 `import`，见 §3 铁律 1 的例外。）

所以我们的做法照 **better-sidebar** 的**思路**，落点不同：类型由
`scripts/build-types.mjs` emit 到 `lib/**/*.d.ts`（`files` 收 `lib/**/*.d.ts`），
`exports` 的 `types` 指过去，实现仍是 `lib/client.js`——**没有单独的 `lib/types/` 目录**。
**目前也没有** better-sidebar 那条 `check:consumer-types` 门禁（用"只消费类型的浏览器工程"
去 typecheck 构建后的声明）；发出去的类型由各包的 `typecheck` 与 `verify` 间接覆盖，
缺一条直接的消费者视图 —— 这是已知缺口。

## 6 · 构建与门禁

> **2026-11 现状**：门禁链是根目录一条 `pnpm run check:all`；构建脚本**没有上提到根**，
> 而是每个包自带一份 `scripts/`（核心的工具链仍是核心里那套，理由见 §2 的警告）。
> 根 `package.json` 只做转发与排序。

| 门禁 | 在哪 | 做什么 |
|---|---|---|
| `build.mjs` | 每个插件包各一份 | 双入口构建 + 产物自检：banner `id` 必须等于**本包** `package.json.name`、`files` 里不许有 `*.map`、CSS 模板无游离反引号、重复选择器、主题令牌存在、类名被样式表覆盖、产物里没有运行期核心 import / 核心浏览器半 marker、稳定 id 在产物里、运行时零 CDN |
| `build-types.mjs` | 核心与部分应用子插件 | 出 `lib/**/*.d.ts`，`exports` 的 `types` 指过去（§5.1） |
| `verify.mjs` / `verify-plugin.mjs` / `verify-pack.mjs` | 核心与多数插件各自一份（文件名不统一；sse / szse 目前没有） | 替身宿主跑 `lib/**`；`pnpm pack` 校验清单自洽与依赖声明 |
| `watch.mjs` | 核心 | 单包监听两半，重建后只提示"该重启 dsh"或"刷新页面" |
| 根 `check:all` | 根 `package.json` | 按序串起：`build:all`（pine → 核心 → 26 个 provider → 6 个应用子插件 → cli）→ 核心 `check:all` → pine `check:all` → 各 provider / 应用子插件 `check:all` → workbench `check:all` → cli `check:all` → `check:skill` → `check:ui-primitives` → `release:order` → `release:test` |

**"子插件不许 value-import 核心"的守卫不在根上，而在每个插件的 `build.mjs` 里**
（`CORE_IMPORT` 正则 + 核心浏览器半 marker + 稳定 id 断言）。所以新增一个包时，
那份 `build.mjs` 要一起抄过去，否则那条铁律在这个包上就是**没检查**。

门禁链仍是根目录一条 `pnpm run check:all`，CI 用它。

## 7 · 已裁决（2026-11）

1. <a id="u-05"></a>**子插件是否各自发 npm** —— ✅ **各自发**。核心、6 个应用子插件、
   26 个数据源插件、workbench、CLI 都是独立 npm 包：各包 `package.json` 带
   `publishConfig.access: public`，`version` 各自升，发布顺序由 `release:order` 算。
   代价（当年建议 workspace-only 的理由）照付：`ctx.invest` 已经是公共 API，
   改它要走版本与 `features` 能力探测（[06 §4](./06-plugin-contract.md)）。
2. **npm 包名前缀** —— ✅ **维持无 scope 的 `dsh-invest-*`**。改名现在是破坏性变更：
   包名同时是模块加载器 id、profile 行 id 与 locale 命名空间（[D-08](#d-08)）。
