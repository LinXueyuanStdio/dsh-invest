# dsh-invest

**简体中文** | [English](./packages/dsh-invest/README.en.md)

> DSH 插件族：**一个核心 + 一族子插件**。
> 核心提供**数据基础架构**与**窗口管理器**；金融画布、画板、dashboard、
> 回测引擎、AI 交易引擎**都是建立在它之上的插件**。

```
packages/
├─ dsh-invest/          ★ 核心（npm 包名就是 dsh-invest）
│                         host 半 = 数据基础架构 · client 半 = 窗口管理器 + 插件宿主
└─ （子插件：dsh-invest-canvas / -board / -dashboard / -backtest / -ai-trader）
docs/architecture/      架构文档（先读这一份）
references/             8 个参照项目的 symlink（只读）
```

## 从这里开始

| 你想知道 | 读 |
|---|---|
| 整体架构、先看哪篇 | [`docs/architecture/README.md`](./docs/architecture/README.md) |
| **要拍板的决策清单** | [`docs/architecture/09-decisions.md`](./docs/architecture/09-decisions.md) |
| 「全覆盖」到底指什么 | [`docs/architecture/01-scope.md`](./docs/architecture/01-scope.md) |
| 核心插件怎么装、怎么开放服务面 | [`docs/architecture/03-core-plugin.md`](./docs/architecture/03-core-plugin.md) |
| 窗口管理器（含生态里的前车之鉴） | [`docs/architecture/04-window-manager.md`](./docs/architecture/04-window-manager.md) |
| 数据基础架构 | [`docs/architecture/05-data.md`](./docs/architecture/05-data.md) |
| 怎么写一个子插件 | [`docs/architecture/06-plugin-contract.md`](./docs/architecture/06-plugin-contract.md) |
| 信任模型与路线图 | [`docs/architecture/07-trust-and-roadmap.md`](./docs/architecture/07-trust-and-roadmap.md) |
| 工程约定与宿主接缝勘误 | [`docs/architecture/08-engineering.md`](./docs/architecture/08-engineering.md) |
| 改代码的约定（**动手前必读**） | [`AGENTS.md`](./AGENTS.md) |
| 新增一个市场要改什么 | [`docs/market/README.md`](./docs/market/README.md) |

## 开发

```bash
pnpm install            # workspace 根；成员在 pnpm-workspace.yaml，锁文件是 pnpm-lock.yaml
pnpm run check:all      # pine build → 核心 check:all → pine check:all（含 typecheck / verify / verify:plugin / test）
pnpm run dev:watch      # 监听核心包两半；每次重建都会说明「该重启 dsh」还是「刷新页面」
pnpm run dev:web        # 重启 dsh web（先杀旧实例），打印带 token 的 URL
pnpm run dev:register   # 把包目录 packages/dsh-invest 注册进 profile（**不是仓库根**）
```

> 仓库根是 private 的聚合清单，没有 `dsh` 元数据；把它当插件注册，宿主会
> `declares no dsh.bundle` 并跳过整个 bundle（界面无任何变化）。Desktop 的「插件」页
> 同理：要填 `packages/dsh-invest` 的绝对路径。

包管理器是 **pnpm**（版本由 `packageManager` 钉住，与参照项目
[`references/DSH-better-sidebar`](./references/DSH-better-sidebar) 一致）：依赖不 hoist
到根，每个包只看得见自己声明过的依赖，安装脚本默认不执行（要跑的要列进
[`pnpm-workspace.yaml`](./pnpm-workspace.yaml) 的 `allowBuilds`）。

根目录的脚本一律是**转发**到各包的；根 `check:all` 的顺序是 **pine 构建 → 核心
`check:all` → pine `check:all`**（核心的 `verify` 会跨包断言 pine 的产物）。核心的构建
工具链（`esbuild-config.mjs` / `build.mjs` / `verify.mjs` / `verify-plugin.mjs` /
`watch.mjs`）随核心包走；pine 的在 `packages/dsh-invest-pine/scripts/`，它复用核心的
`CLIENT_EXTERNAL` 与 banner/footer helper，配置独立成 `build-config.mjs`。

## 状态

**架构文档已完成**（[`docs/architecture/`](./docs/architecture/)，13 篇 + 索引），
**核心包已成形**：`packages/dsh-invest` 79 个源文件 / 14,114 行，46 个测试文件 / 1,078 个用例。

| 子系统 | 状态 |
|---|---|
| 契约层（标识模型 / 时间轴 / 读取结果 / 覆盖判定 / wire 类型） | ✅ |
| 存储（四张表 + `per-record` domain + 记录键编码 + 加载期往返自检 + 门面三态） | ✅ |
| 数据源（provider 契约 + 严格 CSV + `user-file`） | ✅ 已实现；**IO 端口与 `public-endpoint` 未做** |
| 服务层（选源 / as-of 缓存 / 单飞 / 回声校验） | ✅ |
| 窗口管理器（几何 / 每帧批处理 / 窗口层组件 / 已挂进 `shell.overlay`） | ✅ 已挂载；**会话作用域与布局落盘未做** |
| 插件宿主（`ctx.invest` 三张注册表 + 作用域窗口状态 + 联动位） | ✅ 已 provide |
| HTTP 面（只读路由 + 出站 schema） | 🟡 **只读路由已挂**（`/dsh-invest/health`、`/stages`）；**出站 wire schema 与承载方式未做**（后者卡在决策 U-07） |
| 子插件（canvas / board / dashboard / backtest / ai-trader） | ❌ 未开始（层级已在 [11](./docs/architecture/11-layering.md) 定清） |

界面目前**仍然不发任何请求**、不写用户数据、不碰凭据、不执行外部命令 —— 但**这一次不是
"刻意不做"**：数据基础架构已经在，缺的是**把它接进插件**（`apply` 目前不 import
`host/providers` 与 `host/service`）与**给 provider 一个 IO 端口**（HTTP 出站 + 本地文件读的围栏）。
存储那一半**已经接进 `apply`**（走宿主 `storageDomain` 的可选注入），`/health` 会回报三态；
未做的只是**出站 wire schema**与**承载方式**（后者卡在 [09 U-07](./docs/architecture/09-decisions.md)）。

验证：

```bash
pnpm run check:all   # pine build → 核心 check:all → pine check:all
# 核心 1,078 个用例 · 语句 100% · 行 100% · 分支 98.26% · 函数 98.18%
# pine   61 条测试(51 个字面 it + 参数化展开)· 语句 100% · 行 100% · 分支 99.29% · 函数 100%
```

## 许可证边界

这个仓库里有**两份**可发布的 npm 包,许可证**不同**,而且**分开分发**:

| 包 | 许可证 | 分发方式 |
|---|---|---|
| [`packages/dsh-invest`](./packages/dsh-invest)(核心) | MIT | 独立发布;全文见 [`LICENSE`](./packages/dsh-invest/LICENSE) |
| [`packages/dsh-invest-pine`](./packages/dsh-invest-pine)(Pine 引擎) | AGPL-3.0-only | **分开分发**;全文见 [`LICENSE`](./packages/dsh-invest-pine/LICENSE) |

- **MIT 包从不打包 AGPL 代码。** 核心 `dsh-invest` 的产物 = MIT 源码 + Apache-2.0 的
  `@luxalgo/vela` + 它打包进来的 MIT 依赖(22 个 MIT 包:18 个 `@zag-js/*` 交互原语,
  加上 `@floating-ui/*` 与 `proxy-compare` 这四个传递依赖)。也就是说
  **只有 MIT / Apache-2.0**,许可证边界没有因为这次补全第三方清单而改变;逐项声明、
  版权行与许可全文见
  [`packages/dsh-invest/THIRD-PARTY-NOTICES.md`](./packages/dsh-invest/THIRD-PARTY-NOTICES.md)。
  核心的 `dependencies` 里没有 `dsh-invest-pine`,也没有 `pinets`。
- **AGPL 只随 pine 走。** `dsh-invest-pine` 自己声明 `AGPL-3.0-only`,它的浏览器产物
  打包了同样 AGPL 的 `pinets` 与 `@luxalgo/vela-pinets`;它还随 `pinets` 带进三个 MIT
  依赖(`acorn` / `acorn-walk` / `astring`),以及 `@luxalgo/vela/plugin` 的
  Apache-2.0 NOTICE。逐项声明见
  [`packages/dsh-invest-pine/THIRD-PARTY-NOTICES.md`](./packages/dsh-invest-pine/THIRD-PARTY-NOTICES.md)。
- **两个包只通过服务面连接。** pine 通过宿主提供的 `investEngines` 服务注册引擎;
  核心既不知道、也不 import pine,pine 只 `import type` 核心的契约类型。不装 pine
  的 profile 里核心照常工作,只是清单里没有 `pine`。
