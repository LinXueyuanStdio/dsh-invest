# dsh-invest

**简体中文** | [English](./README.en.md)

[![CI](https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg)](https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/dsh-invest?label=npm&color=4d6bfe)](https://www.npmjs.com/package/dsh-invest)
[![License: MIT](https://img.shields.io/badge/license-MIT-4d6bfe.svg)](./LICENSE)

> DSH 插件：面向**投资全生命周期**的右侧栏工作台。
> **当前是 0.1.0 预览版** —— 静态界面 + 只读阶段模型，尚未接入真实投资数据。

[DSH（DeepSeek Harness）](https://github.com/deepseek-ai/deepseek-harness) 的双半插件：
node 半在 host 进程注册只读 HTTP 路由，浏览器半在官方右侧栏注册一个 `invest` tab。

## 这是什么

一笔投资从线索到复盘要走完四个阶段。本插件把这四个阶段做成右侧栏里的一页：

| # | 阶段 | 要回答的问题 | 产出物 |
|---|---|---|---|
| 1 | 发现 `discover` | 哪些标的值得进入观察范围？ | 观察池、线索来源、初筛规则 |
| 2 | 研究 `research` | 它的生意是什么，值多少钱？ | 基本面笔记、行业对比、估值区间 |
| 3 | 交易 `trade` | 买不买、买多少、什么价格买，买入之后什么时候认错？ | 买入理由与失效条件、目标仓位、分批计划、成交记录与持仓成本、跟踪清单、再平衡记录 |
| 4 | 复盘 `review` | 赚赔来自判断还是运气？下次改什么？ | 归因记录、错误清单、规则修订 |

每个阶段同时列出**产出物**与**常见错误**：缺了产出，流程会退化成仪式；忘了错误，
同类亏损会重复发生。阶段模型的单一真源是 [`src/shared/stages.ts`](src/shared/stages.ts)，
host 半与浏览器半 import 同一份，所以两侧不可能漂移。

「交易」一段刻意比其余三段厚：**决策、建仓、持有是同一个动作的三个时点**——
下判断、把判断变成仓位、看着仓位走。拆成三段会让人以为换了一个阶段就可以重新决定一次，
而「计划外的追高」正是从这种错觉里来的。合并后的 `trade` 必须在一段之内同时交代
买入理由、失效条件与跟踪清单，被合并两段的内容一条都没丢。

## 状态（0.1.0）

| 能力 | 状态 |
|---|---|
| 右侧栏 tab + 静态界面 | ✅ |
| 阶段模型（host 路由 + 界面共享） | ✅ |
| 行情 / 持仓 / 交易记录 | ❌ 未接入 |
| 持久化 / 凭据 / 外部命令 | ❌ 刻意不做（预览版不碰用户数据） |

这一版的首要目标是**确立 npm 包名 `dsh-invest`**，并把双半插件的装载链路
打通到可验证的程度。它不写用户数据、不碰凭据、不执行任何外部命令。

## 安装

```bash
# 从 npm 安装（npm 包名就是无 scope 的 dsh-invest）
dsh plugin --profile <profile> add dsh-invest

# 从本地目录安装（开发态；desktop profile 请用应用内的插件管理器，见下）
dsh plugin --profile <profile> add /path/to/dsh-invest
```

安装后重启 DSH 并硬刷新页面（host 半是 Node 模块，不随页面刷新重新加载）。
右侧栏会出现名为 `invest` 的 tab；未自动打开时从右侧栏的 tab 胶囊里选它。

> **DSH Desktop 用户注意**：`desktop` profile 由 Electron 应用独占管理，
> `dsh plugin --profile desktop …` 会被拒绝（`profile "desktop" is managed
> exclusively by the Electron application`）。请改用应用内的 **插件** 页：
> **添加插件** → 填包名 `dsh-invest` 或本地绝对路径 → **安装** → **立即启用**。

## HTTP 接缝（可选能力）

host 半在共享 webServer 上注册两条**只读**路由，**只允许 loopback**（非本机一律 403）：

```bash
curl http://127.0.0.1:<port>/dsh-invest/health   # 存活 + 构建时间戳 + 阶段数
curl http://127.0.0.1:<port>/dsh-invest/stages   # 完整阶段模型 JSON
```

界面**不依赖**这两条路由：路由没注册时右侧栏照常渲染（拿不到数据就不显示数据，
而不是白屏）。这条接缝是给后续接入真实数据留的位置。

## 开发

```bash
npm install
npm run build          # lib/index.js(host, esm) + lib/client.js(browser, ModuleLoader 包装)
npm run typecheck      # tsc --noEmit（esbuild 只打包、不做类型检查，这条补上）
npm run verify         # 用替身宿主逐条验证两半的运行时行为（发布前必跑）
npm run verify:plugin  # 包可用性（清单 / ModuleLoader id / 外部依赖 / 打包内容）
npm run check          # 产物语法检查（node --check）
npm run check:all      # 一条命令跑齐上面全部（prepublishOnly 与 CI 用的就是它）
```

详见 [CONTRIBUTING.md](./CONTRIBUTING.md)。

`npm run build` 里带着四条**预构建自检**，拦下的都是「esbuild 能打包、运行时才炸或
静默破相」的错误：

1. CSS 模板里有游离反引号（会让 esbuild 把 CSS 当 TS 解析并报出指不到病根的语法错）；
2. 重复的顶层选择器（后写的静默覆盖前者）；
3. 引用了宿主**不存在**的主题令牌（`var()` 求值失败，整条声明被丢掉，界面悄悄退化）；
4. TSX 里用了但样式表里没有的类名（结构在、样式缺）。

`npm run verify` 把两半产物当纯产物、用替身契约真的调用一次：host 的路由与访问门、
`apply` 的注册与清理、客户端 `__ModuleLoader__` factory、三个席位的注册、阶段 id 序列
（`discover → research → trade → review`，合并生效的判据）、以及正文组件**真的渲染出
四个阶段**。静态检查抓不到「banner id 写错」「席位 key 写错」这类问题，只有调用一次才行。

发布时 `prepublishOnly` 会先跑 `build` + `verify` + `check`，所以 npm 上的产物
一定是新鲜且验过的。

### 目录

```
src/index.ts                host 半：只读路由 + apply
src/shared/stages.ts        阶段模型（双半共享的单一真源）
src/client/index.ts         浏览器半：注册右侧栏 tab（类型 + 正文 + 标题）
src/client/invest-page.tsx  静态界面
src/client/styles.ts        作用域化样式表
src/client/types.ts         宿主契约的最小结构重述
scripts/build.mjs           双入口构建 + 预构建自检 + 产物自检
scripts/verify.mjs          两半产物的行为验证
cordis.patch.yml            在 profile 里插入插件行的 bundle patch
```

## 设计取舍

- **`sidebarRightTabs` 走动态 `ctx.inject`，不写进静态 `inject`。** cordis 的静态
  `inject` 只有「必需」一种语义：声明了就必须等到位，而等待会挡住整条客户端启动链
  （表现是整个 Web UI 起不来）。右侧栏服务真会来，只是比 `apply` 晚 ——
  `ctx.get()` 采样一次会漏（服务晚到就永远不注册且不报错），动态注入才同时对。
  `slots` 是外壳核心服务，留在静态 `inject` 里，这样 `ctx.slots` 是合法的属性访问。
- **样式表每条规则都套在 `.dsh-invest-root` 之下。** 这是宿主界面里的一个面板，
  裸选择器会污染整个 DSH。
- **界面不发请求。** 后端还没就绪的阶段不给自己造 loading/error 分支，
  也不会因为路由没挂而白屏。
- **两侧共享一份阶段模型。** 各写一份的代价不是多打几行字，而是它们会漂移，
  且漂移只在界面上看得见、在代码里看不见。

## License

[MIT](./LICENSE)
