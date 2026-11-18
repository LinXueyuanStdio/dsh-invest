# 02 · 仓库与包边界

> 目标形态：**一个 core 包 + 若干子插件包**，全部住在同一个 pnpm workspace 里。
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
├─ package.json                      private：脚本一律**转发**到核心包；packageManager 钉住 pnpm 版本
├─ pnpm-workspace.yaml               workspace 成员 + pnpm 供应链策略（allowBuilds / minimumReleaseAgeExclude）
├─ pnpm-lock.yaml                    唯一的锁文件（pnpm workspaces）
├─ packages/
│  ├─ dsh-invest/                    ★ 核心（name 仍是 "dsh-invest"）
│  │  ├─ src/index.ts                host 半入口：数据基础架构
│  │  ├─ src/client/index.ts         client 半入口：窗口管理器 + 插件宿主
│  │  ├─ src/shared/**               双半共享的纯类型与常量（无 IO、无宿主依赖）
│  │  ├─ src/host/**                 provider 注册表 / 存储 / 路由 / 调度
│  │  ├─ src/client/**               窗口管理器 / 服务面 / 内建 widget
│  │  ├─ cordis.patch.yml
│  │  ├─ locale/{zh,en}.json
│  │  ├─ package.json                 name: "dsh-invest"
│  │  └─ README*/CHANGELOG/LICENSE/THIRD-PARTY-NOTICES   ← 随包发布
│  ├─ dsh-invest-canvas/             金融画布（图表/自选/行情板）
│  ├─ dsh-invest-board/              画板（标注/笔记/复盘图）
│  ├─ dsh-invest-dashboard/          可组合 dashboard
│  ├─ dsh-invest-backtest/           回测引擎
│  └─ dsh-invest-ai-trader/          AI 交易引擎
├─ AGENTS.md / COMPATIBILITY.md / CONTRIBUTING.md   仓库级文档，不进包
└─ docs/architecture/                本目录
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
  发布、被 vitest → vite 拖进 lockfile，因此被显式排除；**不要**用
  `minimumReleaseAge: 0` 把整条保护关掉（见 `pnpm-workspace.yaml` 里的注释）。

⚠️ **构建工具链暂不上提**：`esbuild-config.mjs` / `build.mjs` / `verify.mjs` /
`verify-plugin.mjs` / `watch.mjs` 现在**随包走**（在 `packages/dsh-invest/scripts/`）。
等第二个子插件落地时再抽到根目录并参数化——**现在抽只会得到一份没有第二个消费者的抽象**，
而参数化本身要动 1400 行已经验证过的脚本。


现有 `src/**`、`tests/**`、`locale/**`、`cordis.patch.yml` **整体 `git mv`** 进
`packages/dsh-invest/`，不留兼容层——0.1.0 只有一个用户在装（见 07 的版本策略）。

## 2.5 · 插件族的目录树（2026-10 定）

核心之外，**每一个内置能力都是一个独立包**。理由只有一条，但它是硬的：

> **同一进程内的文件夹可以偷偷 import 核心内部，于是"公开服务面够不够用"这个问题
> 永远得不到回答。** 独立包由构建期纯度门保证（只许 `import type` 核心），
> 所以"内置件能不能只靠公开面写出来"每天都被验证一次。
> 参照物：`DSH-better-sidebar` 把它的终端 tab 做成**它自己的一个包**，而不是核心里的一个文件夹。

```
packages/
├─ dsh-invest/                     ★ 核心(双半):数据基础架构 + 插件宿主 + 外壳(工作区 × tab × 内容)
│
├─ ── 发现 ───────────────────────────────────────────────────────────────
├─ dsh-invest-screener/            全市场筛选/排序(横截面数据的第一张脸)
├─ dsh-invest-news/                资讯与公告(含来源与可信度)
│
├─ ── 研究 ───────────────────────────────────────────────────────────────
├─ dsh-invest-watchlist/           ★ 自选表(你点名的重点;v1 必发)
├─ dsh-invest-chart/               K 线 / 多周期 / 指标
├─ dsh-invest-fundamentals/        财务与估值
├─ dsh-invest-calendar/            交易日历 / 财报日历
│
├─ ── 交易 ───────────────────────────────────────────────────────────────
├─ dsh-invest-portfolio/           ★ 组合页 / 绩效(消费核心的 `/trading/portfolios` 视图 + fill + holding,呈现对账残差)
├─ dsh-invest-order/               下单与订单账本(含"结果未知"状态)—— T3
├─ dsh-invest-backtest/            **二级**:回测引擎(策略 × 历史 × backtest 执行器 + 评估)
├─ dsh-invest-ai-trader/           **三级**:AI 交易引擎(建立在回测引擎之上)
│
├─ ── 横切(不属于任何单一阶段) ───────────────────────────────────────────
├─ dsh-invest-canvas/              金融画布 / 画板
├─ dsh-invest-dashboard/           dashboard(widget 拼装)
│
└─ ── 数据源插件(host 半注册 provider,不是页面) ─────────────────────────
   dsh-invest-provider-ths/        同花顺 Pipeline(D-02 的 B 类)
   dsh-invest-provider-tushare/    公开源示例(可选,用来证明"加一个源=加一个包")
```

**数据源也是插件** —— 这一条是 [`06`](./06-plugin-contract.md) 那个"留位"判据的试纸：
一个新数据源如果只能靠改核心才能接进来，那核心就缺一个位置（是缺陷，不是非功能）。

### 四类包的共同约束

| 约束 | 内容 |
|---|---|
| **命名** | `dsh-invest-<slug>`，slug 用**短名**（`watchlist` 而不是 `watch-list`）。因为它同时是模块加载器 id、locale 命名空间、路由前缀；核心名 `dsh-invest` 不可变（[D-08](#d-08)） |
| **依赖方向** | `子插件 →(peer,仅类型)→ 核心`；`ai-trader → backtest → 核心`。**禁止** `backtest → ai-trader`，**禁止**子插件之间互相值依赖（要协作就走核心的服务面 + 受限事件总线，[U-12](./06-plugin-contract.md#u-12)） |
| **package.json** | 核心放 **`peerDependencies`**（+ `devDependencies: workspace:*` 供类型），**绝不放 `dependencies`** —— 放进去包管理器会装出**第二份核心**，于是两份注册表、两套状态；症状是"插件注册成功了，但界面上什么都没有" |
| **v1 发布** | 只发布核心；内置插件 workspace-only（[U-05](#u-05)）。**代价**：用户装核心不会自动得到自选表——见 §7 的待裁决 |
| **每个包自带** | `package.json` / `cordis.patch.yml` / `locale/*.json` / `icon.svg` / `src/{index.ts,client/index.ts}` / `tests/` —— 与核心同构，因为它是同一类东西 |

### 组合包：把已有包再装一遍，不是第五类插件

`apps/dsh-invest-workbench` 是**唯一一个不含运行期代码的包**：它由 `cordis.patch.yml`
（每个组件一行 `insert`，每行的 `name` 都是**别的包**）与 `dependencies` 组成，装它就等于把
内核、首页、自选、资产、Pine 引擎与全部数据源逐个装上。DSH 管这个叫 **bundle**，形状照 `references/deepseek-harness` 的
`packages/bundle/web-app`（依赖上百个包、零行胶水）与 `packages/experimental/plugin-market-bundle`。

它不推翻上表，因为它不属于"核心 / 子插件 / 引擎 / 数据源"里的任何一类，而是**发布形态**：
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

### 为什么 `portfolio` 与 `order` 分开

它们的**认识论地位**不同（见 [12](./12-user-data.md)）：`portfolio` 是**视图**（把 `fill` 与
`holding` 放在一起、把差异显式呈现出来），`order` 是**动作**（发单、订单账本、对账）。
一个不碰网络、一个要碰网络；一个可以在 T1 就发，一个必须等到 T3 且有审计。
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
        │  核心           │ 运行时  │  子插件           │
        │  ctx.invest     │ 服务面  │                  │
        └─────────────────┘        └──────────────────┘
                 ▲
                 │ import type（编译期，产物里没有）
```

1. **子插件永不 value-import 核心。** 只允许 `import type {} from 'dsh-invest/client'`
   来触发类型合并（`declare module '@deepseek-ai/cordis'`）。
   理由不是洁癖：DSH 的客户端模块系统按包各自 `load`，一旦 value-import，
   核心的代码会被打进子插件的产物，**两个副本各自持有一份状态**
   （两份 store、两份注册表、两次 UI 注册）。better-sidebar 把这条做成了构建期纯净门
   （`docs/external-plugin-guide.md` §10），我们照做。
2. **核心永不 import 子插件。** 核心不知道 `canvas` 存在。它只知道
   「有人注册了一个 widget / 窗口类型」。这条保证子插件可以被单独卸载。
3. **`src/shared/` 只放纯数据**（类型、常量、纯函数），不许出现 `node:*`、
   `react`、宿主服务。它被同一个包的两半内联——这是"两半不可能漂移"的机制，
   在 [05](./05-data.md) 里会被推到"契约类型双半共享"。

## 4 · 核心对宿主声明什么

照现有约定（[`AGENTS.md`](../../AGENTS.md) 的"服务注入判据"）：

| 位置 | 声明 | 理由 |
|---|---|---|
| host 半 | `inject: ['webServer']`（动态） | 没有 web 服务时核心仍可加载，只是不注册路由 |
| client 半 | 静态 `inject: ['slots']` | `slots` 是外壳核心，任何部署都在；静态声明才让 `ctx.slots` 是合法属性访问 |
| client 半 | 动态 `ctx.inject(['locale' / 'configForms' / 'betterSidebar' / 'layout'])` | 都可缺席；缺席即降级，绝不阻塞激活 |

⚠️ **`betterSidebar` 与 `layout` 永远不进静态 `inject`**：静态 inject 只有"必需"语义，
服务不到插件就永不激活（[01](./01-scope.md) 的 Q1 已经裁定为 B 方案）。

## 5 · 子插件对宿主声明什么

每个子插件是一个**完整的 DSH 双半插件**，因此它自己声明：

```jsonc
// packages/dsh-invest-canvas/package.json
{
  "name": "dsh-invest-canvas",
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
| client 半类型 | **刻意不出**（`tsdown.config.ts` `dts:false`；`exports["./client"]` 无 `types` 条件） | **出**，放 `lib/types/client/service.d.ts`，且 `exports["./client/service"].types` 指向它 | ✅ **出** |

两边的理由都成立，所以这里不是"谁对"，而是**消费者的需要不同**：

- dsh-context 的 client 半没有外部消费者——它自己的模块是 CJS 闭包，
  外面套着 `__ModuleLoader__.load({...})` 的 banner/footer，`.d.cts` 会被这层包装弄坏。
  于是它干脆不发，"反正没人 import 我"。
- **我们的 client 半一定要被 import——只 import 类型**（[02 §3 铁律 1](./02-repo.md)）。
  子插件要写 `import type {} from 'dsh-invest/client/service'` 来触发
  `declare module '@deepseek-ai/cordis'` 的类型合并，拿不到类型它就只能在
  `(ctx as any).invest` 里瞎摸。

所以我们的做法照 **better-sidebar**：类型进独立的 `lib/types/**` 目录，
`exports` 里把 `types` 指过去，实现仍是 `lib/client.js`。
再配一条它同款的 `check:consumer-types` 门禁——**用"只消费类型的浏览器工程"
去 typecheck 构建后的 `lib/types`**（`skipLibCheck: false`），
否则我们发出去的类型自己都编不过，而且要到第三方用的时候才发现。

## 6 · 构建与门禁

> **M0 的现状**：门禁链已经是「根目录一条 `pnpm run check:all`」，
> 但脚本仍是**单包**的、住在核心包里。下表的参数化是**目标形态**，
> 与第二个子插件同时落地（理由见 §2 的警告）。

现有 `scripts/` 从"单包"升级为"多包参数化"：

| 脚本 | 现在 | 之后 |
|---|---|---|
| `esbuild-config.mjs` | 写死 `src/index.ts` / `src/client/index.ts` | 按包生成两个入口配置；`banner.id = 该包 package.json.name` |
| `build.mjs` | 单包双入口 + 四条静态自检 | 遍历 `packages/*`，逐包构建 + 逐包自检 |
| `verify.mjs` | 替身宿主跑 `lib/**` | 逐包跑；替身宿主补上 `shell.overlay` 与 `betterSidebar` 两种壳 |
| `verify-plugin.mjs` | `pnpm pack` 单包 | 逐包 `pnpm pack` + 校验各自的清单自洽 |
| `watch.mjs` | 单包监听 | 多包监听，重建后仍然只提示"该重启 dsh"或"刷新页面" |

**四条静态自检保留并扩展**（游离反引号 / 重复选择器 / 不存在的主题令牌 / 未覆盖类名）：
多包之后要新增第五条——**跨包 value-import 检查**（铁律 1 的构建期守卫）。

门禁链仍是根目录一条 `pnpm run check:all`，CI 用它。

## 7 · 待你裁决

1. <a id="u-05"></a>**子插件是否各自发 npm**。我建议 **v1 先 workspace-only**（只在仓库内开发、用
   `link:` 装进 profile），等 §3 的服务面稳定后再逐个发布。理由：现在发布等于把
   一个随时会改的 `ctx.invest` 契约钉死成公共 API。
2. **npm 包名前缀**。我用了无 scope 的 `dsh-invest-*`（与 `dsh-invest` 一致，
   npm 上 `dsh-invest-canvas` 这类名字还没被占）。若你想统一到 scope 下
   （例如 `@linxueyuan/dsh-invest-canvas`），现在改是零成本，之后再改是破坏性变更。
