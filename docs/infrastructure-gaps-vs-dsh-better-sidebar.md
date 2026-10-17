# dsh-invest 代码工具链与工程基础设施缺口分析（对照 DSH-better-sidebar）

参照物：[`references/DSH-better-sidebar`](../references/DSH-better-sidebar) v0.25.0
（`src/` 215 文件 / 66,478 行；`tests/` 206 文件 / 50,100 行，其中 spec+e2e 195 个；
根目录另有 353 行 `tsdown.config.ts`、234 行 CI、69 份 `docs/plans/`）。
被评估：[`packages/dsh-invest`](../packages/dsh-invest)
（`src/` 49 文件 / 6,606 行；`tests/` 24 文件 / 5,573 行，其中 spec 21 个；
`scripts/` 7 文件 / 1,533 行）。

> **定位差异先讲清楚。** 参照物是一个**已发布 25 个 minor、被真实用户长期使用**的文件管理器
> 插件：它有 6.6 万行源码、195 个测试、两条分发通道、真机挂载车道、Windows 车道、
> 以及一份 112 KB 的接入文档。dsh-invest 是 **0.1.0 预览版**，`src/` 是它的十分之一，
> 而且**界面目前不发任何请求**（见 [`AGENTS.md`](../AGENTS.md)）。
>
> 所以这份文档**不**把成熟项目的每一样东西都算成缺口。判定标准只有一条：
> **少了它，会不会在那个规模上出现"没人能提前发现"的失效？** 三条分类：
>
> - **A 类 · 真缺口**：不补会出事，或补上立刻消除一类风险（含"我们自己的文档已经决定了、
>   但代码里还没有"的那些）。
> - **B 类 · 工程基础设施**：现在靠人工记账撑着，规模一大就崩。
> - **C 类 · 路线差异**：差距要知情，但不一定要抄（参照物的成本由它自己的负载支付）。
>
> 本文的范围**严格限定在基础设施与代码工具链**：包管理、构建、类型产物、静态检查、
> 测试分层、覆盖率、命令面、CI/发布、文档形态、安装分发。产品功能差距（窗口管理器、
> 数据层、UI 能力）一律不在本文里 —— 那些见 [`02`](./architecture/02-repo.md)、
> [`04`](./architecture/04-window-manager.md)、[`05`](./architecture/05-data.md)。
>
> **姊妹文档**：[`infrastructure-gaps-vs-dsh-context.md`](./infrastructure-gaps-vs-dsh-context.md)
> （对照 dsh-context，范围是 i18n / 设置 / 兼容声明这类插件能力面）。两份文档的分工是
> 「插件能力面」与「代码工具链」；**重叠的只有"测试布局"一处**，那一处本文只谈分层与车道，
> 用例级替代物谈在那一份里。

## 本文的数字是怎么来的

所有数字都是跑出来的，不是估的。复现命令（在仓库根执行）：

```bash
# 规模
find packages/dsh-invest/src -type f | wc -l;  find packages/dsh-invest/src -type f -exec cat {} + | wc -l
find packages/dsh-invest/tests -type f | wc -l; find packages/dsh-invest/tests -name '*.spec.*' | wc -l
find packages/dsh-invest/scripts -type f -exec cat {} + | wc -l
find references/DSH-better-sidebar/src -type f -exec cat {} + | wc -l
find references/DSH-better-sidebar/tests -type f -exec cat {} + | wc -l
find references/DSH-better-sidebar/tests -name '*.spec.ts' -o -name '*.spec.tsx' -o -name '*.e2e.ts' | wc -l
# 断言条数与 job/步骤数（排除函数定义那一行）
grep -c 'check(' packages/dsh-invest/scripts/verify.mjs          # 82 → 81 处调用 + 1 处定义
grep -c 'check(' packages/dsh-invest/scripts/verify-plugin.mjs   # 29 → 28 处调用 + 1 处定义
# CI 的 job / step
python3 -c "import re,s=open('.github/workflows/ci.yml').read()" # 见正文的 job 表
# 命令面（迁移后的残留；`(^|[^p])` 是为了不把 `pnpm` 算进来 —— 见 B1 的勘误）
grep -rE '(^|[^p])npm (run|ci|install|pack|publish|exec|test)' --include='*.md' --include='*.mjs' \
  --include='*.yml' --include='*.json' . --exclude-dir=node_modules --exclude-dir=references | wc -l
# 决策 ID 的定义与引用（正文 B3 的那 5 条）
# 逐篇扫描 **D-xx** / **U-xx**，再看引用是否落在定义集合里
```

规模类的数字会随开发走动（写这份文档期间，`AGENTS.md` 从 221 行长到 245 行）；
凡是有可能"明天就变"的数字，正文都注明了它是**写这份文档时**测得的。

---

## 0 · 先承认我们已有的（这些**不是**缺口）

这一节存在的原因是：后面每一节都在说"缺什么"，而下面这些一旦被误当成缺口去"对齐参照物"，
就是净损失。**它们是我们领先的地方**，逐条给路径与对照。

| 能力 | 我们（路径） | 对照 `DSH-better-sidebar` |
|---|---|---|
| **构建期四条静态自检** | [`scripts/build.mjs`](../packages/dsh-invest/scripts/build.mjs)（308 行）：`:70` 游离反引号 / `:82` 重复选择器 / `:111` JSX 标识符 / `:148` 宿主主题令牌存在性 / `:214` TSX 类名覆盖 | **无对应物**。它的 `tsdown.config.ts` 只有一条纯度门 + CSS Modules 编译，这四类"esbuild 能过、运行时静默破相"的错误它靠 195 个 spec 事后兜 |
| **替身宿主的产物行为验证** | [`scripts/verify.mjs`](../packages/dsh-invest/scripts/verify.mjs)（589 行 / 81 条断言）：把 `lib/**` 当纯产物，用替身契约真的调用一次 | **无对应物**（它的产物面靠 mount lane + vitest，两层都不看"打包出来的那份 JS 还认不认得宿主的席位） |
| **打包可用性验证** | [`scripts/verify-plugin.mjs`](../packages/dsh-invest/scripts/verify-plugin.mjs)（306 行 / 28 条断言）：`pnpm pack --dry-run --json` 清单自洽 + ModuleLoader id == 包名 + **外部依赖都已声明** + 包里不含 sourcemap 与源码 | 有 `tests/market-manifest.spec.ts` 一类用例，但**没有一条独立的"产物里的外部 import 是否都写进了 package.json"判据** |
| **vitest 双 project** | [`vitest.config.ts`](../packages/dsh-invest/vitest.config.ts) 的 `projects: [host(node), client(jsdom + 真 React)]`，报告里一眼可辨"哪一侧坏了" | 单 project（`tests/setup.ts` 24 行 + jsdom） |
| **覆盖率棘轮** | [`vitest.config.ts`](../packages/dsh-invest/vitest.config.ts) 的 `thresholds: { statements: 100, lines: 100, branches: 95, functions: 95 }`，外加三份纯类型文件的 `exclude` 与注释说明 | **完全没有覆盖率门**：`package.json` 的 devDependencies 里没有 `@vitest/coverage-v8`，`vitest.config.ts` 里没有 `coverage` 段，三个 CI job 都没有覆盖率步骤。这是本文里**最大的一条"我们领先"** |
| **一条命令跑齐门禁** | [`package.json`](../packages/dsh-invest/package.json) 的 `check:all`（6 段）+ 根 [`package.json`](../package.json) 的转发；`prepublishOnly` 与 CI 都指向它 | 等价物是 [`Makefile`](../references/DSH-better-sidebar/Makefile)(44 行) 的 `check` 目标，手工串 5 段 |
| **`cordis.patch.yml` 随包** | [`cordis.patch.yml`](../packages/dsh-invest/cordis.patch.yml) + `package.json` 的 `dsh.bundle.patch` | **对等**：它也有（根目录 `cordis.patch.yml` + `dsh.bundle.patch`）。这条不是缺口，只是不要忘 |
| **`files` 白名单** | [`package.json`](../packages/dsh-invest/package.json) 的 `files`（9 条）+ `verify-plugin.mjs:264` 那条"包里不含 sourcemap 与源码"的断言 | 它有一条更长的 `files`（14 条）；**我们的净增量是那条断言**，不是清单本身 |
| **已接受限制台账** | [`COMPATIBILITY.md`](../COMPATIBILITY.md)(180 行：§7 已接受的限制 / §8 已接受的覆盖缺口 / §9 手动核对记录) | **它没有这个文件**：等价内容散在 `AGENTS.md` §1/§5 与 `docs/external-plugin-guide.md` §12 里 |
| **行尾策略写进仓库** | [`.gitattributes`](../.gitattributes)(21 行，`* text=auto eol=lf`) | **它没有 `.gitattributes`**：它的 CRLF 类缺陷是 `ci-windows` 车道事后抓出来的（`CHANGELOG.md` 里有一条"CRLF 文件在预览里的三层 `\r` 误判"的真实事故） |
| **包管理器迁移已落地** | 根 [`package.json`](../package.json) 的 `"packageManager": "pnpm@11.8.0"`（`workspaces` 字段已删）、[`pnpm-workspace.yaml`](../pnpm-workspace.yaml)(41 行：`packages` + `allowBuilds: {esbuild: true}` + `minimumReleaseAgeExclude: ['@rollup/*']`)、[`pnpm-lock.yaml`](../pnpm-lock.yaml)、两个 workflow 的 `pnpm/action-setup@v6` + `cache: pnpm` + `pnpm install --frozen-lockfile`、`verify-plugin.mjs` 改用 `pnpm pack`、release 用 `pnpm -C packages/dsh-invest publish --provenance --access public --no-git-checks` | 同款（`pnpm-workspace.yaml` 68 行，`packageManager: pnpm@11.8.0`，`minimumReleaseAgeExclude` 56 条） |

**结论**：包管理器**不是**缺口（迁移已发生）；构建器**不该**换（见 C1）；覆盖率**不是**缺口
（见 B4，缺的只是粒度）；`cordis.patch.yml`、`files` 白名单、`COMPATIBILITY.md`、`.gitattributes`
都是我们已经有的东西。下面的 A/B/C 三类只谈剩下的部分。

---

## A 类 · 真缺口

### A1 · 类型产物与消费者类型面门禁：一个 `.d.ts` 都没有

**现状。** [`packages/dsh-invest/package.json`](../packages/dsh-invest/package.json) 的
`exports` 只有三条实现路径：

```jsonc
"exports": {
  ".": "./lib/index.js",              // 没有 types 条件
  "./client": "./lib/client.js",      // 没有 types 条件
  "./locale/*.json": "./locale/*.json",
  "./package.json": "./package.json"  // 没有 "./src/*"
}
```

没有顶层 `types` 字段，`files` 里没有 `lib/types/**`，[`tsconfig.json`](../packages/dsh-invest/tsconfig.json)
是 `noEmit: true`（[`tsconfig.tests.json`](../packages/dsh-invest/tsconfig.tests.json) 继承它），
`scripts/` 的 7 个文件里没有 `check-consumer-types`。**所以今天任何外部消费者都无法类型化地
消费本包** —— 而按 [`02 §5.1`](./architecture/02-repo.md) 定下的边界，这恰好是子插件的**唯一**
接入方式。

**参考做法。** 三件套，缺一不可：

| 件 | 路径 | 要点 |
|---|---|---|
| 声明发射配置 | [`tsconfig.build.json`](../references/DSH-better-sidebar/tsconfig.build.json)(11 行) | `extends` 类型检查那份，只覆盖 `noEmit:false` + `declaration` + `emitDeclarationOnly` + `outDir: lib/types` |
| 消费者解析面 | 其 `package.json` 的 `"types": "lib/types/index.d.ts"` + 5 条 `types` 子路径 + `files` 里的 `lib/types/**/*.d.ts` | 实现仍是 `lib/client.js`，类型从 `lib/types` 走 |
| 门禁 | [`scripts/check-consumer-types.sh`](../references/DSH-better-sidebar/scripts/check-consumer-types.sh)(139 行) | 造一个**只消费类型的浏览器工程**（`types: []`、`skipLibCheck: false`）去 typecheck 构建后的 `lib/types`；跑两遍（第一遍 `skipLibCheck: true` 必须全净，第二遍只看属于本包的报错）；CI 与 release 都跑，且排在 `build` 之后 |

**这不是路线分歧，是我们已经决定但没有落地。** [`02 §5.1`](./architecture/02-repo.md)
用一张三方对照表明确写了"我们的做法照 better-sidebar：类型进独立的 `lib/types/**` 目录，
`exports` 里把 `types` 指过去，再配一条它同款的 `check:consumer-types` 门禁"；
[`08 §3.1`](./architecture/08-engineering.md) 的门禁链里也已经列了 `check:consumer-types`。
所以本条的性质是**"决定已下、代码未写"**。

**补上要付什么代价 —— 我实测过，不是估的。** 三个探针（TS 7.0.2，本机）：

```bash
# 探针 1：能不能直接发射？
cd packages/dsh-invest
npx tsc -p tsconfig.json --noEmit false --declaration --emitDeclarationOnly --outDir /tmp/dsh-types-probe
# → 唯一障碍是 TS5011：要求显式 rootDir（一行）。加上后产出 49 个 .d.ts。

# 探针 2：141 处 `./x.ts` 后缀 import 会不会污染声明面？
grep -ro "from '\.\{1,2\}/[^']*\.ts'" src/ | wc -l     # 141（39 个文件）
grep -rn "from '.*\.ts'" /tmp/dsh-types-probe | head    # .d.ts 里保留 ./x.ts
# → 不是障碍：消费者用 moduleResolution: bundler + skipLibCheck: false 去编
#   "带 .ts 后缀的 .d.ts 图"，tsc 会把它解析到 ./x.d.ts（探针 exit 0）。
#   参照物同款设置，而且它有 508 处这样的 import。

# 探针 3：把 lib/types 装成一个假包，模拟子插件的消费姿势
#   只 `import type {} from 'dsh-invest/client'`  → exit 0（干净）
#   再加 `import type { Stages } from 'dsh-invest'` → 3 条错：
#     lib/types/config.d.ts(33,15): TS2307 Cannot find module '@deepseek-ai/schemastery'
#     lib/types/config.d.ts(52,32): TS2503 Cannot find namespace 'Schemastery'
#     lib/types/config.d.ts(56,6):  TS2503 同上
```

第三条探针就是**这件事真正的成本**，也是 ref 那条门禁存在的理由：`src/config.ts` 用了
schemastery，声明发射会把 `@deepseek-ai/schemastery` 这个**类型依赖**带进 `lib/types`，
于是"浏览器型消费者"的类型面取决于它装不装 schemastery。两条事实：① 我们把 schemastery
写在 `peerDependencies` 里（且有 `devDependencies` 兜底），真实消费者会被 npm/pnpm 的
autoInstallPeers 装上，所以现实里不会炸；② 但**门禁必须把这件事写成一条决定**
（"消费者模型装 peer，还是不装"），否则这条门禁在第一次改 `src/config.ts` 时就会给出
一个没人看得懂的红。ref 的答案是"只装 cordis，把上游 cordis/cosmokit 的声明噪音过滤掉"
（`check-consumer-types.sh:127-137`）—— 对我们，答案是"连 schemastery 一起装，因为它是
我们声明的 peer"。

**建议。** 现在就做**单包版**（1 个 `tsconfig.build.json` + `lib/types/**` 进 `files` +
`"."`/`"./client"` 各加一条 `types` 条件 + 1 个 `scripts/check-consumer-types.mjs`，
约 100 行）；**不要**等第二个子插件，因为那时它是"子插件第一天就要用的东西"，
而返工点会同时落在 `exports` 形状、`files` 白名单与 `verify-plugin.mjs` 的 `required` 列表
（[`verify-plugin.mjs`](../packages/dsh-invest/scripts/verify-plugin.mjs) 现在把
清单必需项**逐条写死**，加 `lib/types` 要同时改那里）。逐包参数化留到第二个包落地
——与 [`02 §2`](./architecture/02-repo.md) 对构建工具链的处置同一条理由。

**顺带**：`exports` 还缺 `"./src/*": "./src/*"`（ref 与 harness 都有这一条，
[`08 §2`](./architecture/08-engineering.md) 把它列为"抄"的三件之一）。加它要同时把 `"src"`
放进 `files`，否则导出的是一个不存在的子路径。这是**一行 + 一行**，但它会改变包体积，
所以与 A1 一起决定更省事。

### A2 · 真机挂载（mount lane）：整层缺失

**现状。** 我们有三层验证，`AGENTS.md` 的"三条验证链"一节把它们分工写得很清楚，但三层
**没有一层把包真的装进一个 DSH 实例**：

| 层 | 路径 | 它测什么 |
|---|---|---|
| vitest（21 个 spec / 5,573 行） | [`tests/`](../packages/dsh-invest/tests) | 行为：钩子、服务到达时序、真 React 渲染 |
| 替身宿主 | [`scripts/verify.mjs`](../packages/dsh-invest/scripts/verify.mjs) | 产物接线：banner id、席位 key、路由与访问门 |
| 打包 | [`scripts/verify-plugin.mjs`](../packages/dsh-invest/scripts/verify-plugin.mjs) | 装得上：清单自洽、依赖已声明、内容完整 |

缺的是第四层：**把 tarball 通过官方 `dsh plugin add` 通道装进一个全新 profile，启动真
`dsh web`，看它有没有把整条客户端启动链弄挂**。`scripts/` 里没有 e2e 脚本，
[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) 只有 1 个 job（`plugin`，9 步）
全在 ubuntu 上跑静态链，`package.json` 里没有 playwright。

**参考做法。** 四件套：

- [`scripts/e2e-common.sh`](../references/DSH-better-sidebar/scripts/e2e-common.sh)(200 行)
  —— 共享骨架：`DSH_CMD` 解析、tarball 定位、**scratch `DSH_HOME`（每次全新，绝不碰真实
  `~/.dsh`）**、就绪轮询、trap 清理。这两条纪律是它最值得抄的部分。
- [`scripts/e2e-mount.sh`](../references/DSH-better-sidebar/scripts/e2e-mount.sh)(119 行)
  —— `dsh plugin --profile web add file:<tarball>` → keyless `dsh web --port 0`（从日志解析 URL）
  → 跑 playwright。
- [`playwright.config.ts`](../references/DSH-better-sidebar/playwright.config.ts) +
  `tests/e2e/`(8 文件，`mount.e2e.ts` 46 KB) —— spec **不自己起服务器**，只渲染脚本注入的
  `DSH_E2E_URL`；`retries: 0`、`workers: 1`、`testMatch: '**/*.e2e.ts'`，并且 `vitest.config.ts`
  里显式 `exclude: ['tests/e2e/**']` 免得两个 runner 互相收编。
- CI 的 `plugin-mount` job（10 步）：`npm install -g @deepseek-ai/dsh@0.2.0-rc.2`
  （**写死精确版本，不用 dist-tag**，理由写在 job 注释里）、`DSH_TELEMETRY_DISABLED=1`、
  失败时 `actions/upload-artifact@v4` 上传 playwright 报告。

**补上要付什么代价。** 一条 e2e 编排（骨架可以照抄 200 行）+ 一个 playwright devDependency
+ 1 个 CI job（ref 给 30 分钟、`timeout-minutes: 30`）。真正贵的不是脚本，是**它每次都要
装一个真 DSH**（ref 那一步专门用 `NODE_OPTIONS: --max-old-space-size=4096` 兜住
peer 解析时的堆爆，注释里记了两次真实事故）。

**建议。** 分两步。**现在**只做"结构 + 最小断言"：`scripts/e2e-mount.sh` 走完
"pack → 装进 scratch profile → keyless 起 dsh web → 断言启动 URL 出现、
`/dsh-invest/*` 路由活着、日志里没有 duplicate route / boot 异常"。**先不引入 playwright**
（那一步的收益在"渲染断言"，我们现在没有值得渲染断言的行为）。
**等第二个子插件落地**再把 playwright 与"席位真的画出来了"那层加上 —— 理由与 A1 相反：
真机挂载的**边际收益随宿主交互面增长**，而我们现在只注册一个 tab。

### A3 · 发布链没有 dist-tag 策略：现在**永远发 `latest`**

**现状。** [`release.yml`](../.github/workflows/release.yml) 的发布步是
`pnpm -C packages/dsh-invest publish --provenance --access public --no-git-checks` —— 没有任何 `--tag`。
`package.json` 的 `publishConfig` 只有 `access` 与 `registry`。

**参考做法。** 它的 release job 里三行 + 一段文件头：

```bash
TAG=$(node -p "require('./package.json').version.includes('-') ? 'alpha' : 'latest'")
pnpm publish --provenance --access public --no-git-checks --tag "$TAG"
```

文件头把策略写成了决定："a PRERELEASE version publishes under the npm `alpha` dist-tag so the
`latest` install target keeps pointing at the last stable cut"。

**后果是不可逆的。** 我们的版本策略是"0.1.0 预览版"（[`packages/dsh-invest/README.md`](../packages/dsh-invest/README.md)），
roadmap 上必然出现 `0.2.0-rc.x`。一旦它走默认 `latest`：① `dsh plugin add dsh-invest`
的默认解析会拿到 rc；② **npm 不允许覆盖已发布版本**，退不回原来的 `latest`
（只能再发一个更高的稳定版去盖）。这是一次"十几行的改动 vs 一次无法撤销的公共事故"。

**补上要付什么代价。** 一行 shell + 一段注释。

**建议。** 现在做。顺带把 ref 的另外两条小事一起抄（各 3 行，都不改变我们的触发模型）：
`workflow_dispatch` 加一个 `dry_run` 输入（`pnpm publish --dry-run`，用于"发之前先看会发什么"），
以及 `concurrency: { group: npm-release, cancel-in-progress: false }`（发布不能被并发取消）。
详见 C7。

### A4 · 刚发布的版本，用户 24 小时内装不上，而这件事没写在仓库里

**已核事实。** pnpm 11 的 `minimumReleaseAge` **默认 1440 分钟（1 天）**：
"newly published packages will not be resolved until they are at least 1 day old.
To opt out, set `minimumReleaseAge: 0` in `pnpm-workspace.yaml`"
（[pnpm: Mitigating supply chain attacks](https://pnpm.io/supply-chain-security)）。
我们仓库把它**保留**了（好），只为 rollup 的平台二进制开了口子
（[`pnpm-workspace.yaml`](../pnpm-workspace.yaml) 的 `minimumReleaseAgeExclude: ['@rollup/*']`，
注释解释了理由：rollup 的平台二进制与主包同批发布，被 vitest→vite→rollup 拖进 lockfile，
每次 rollup 发版后的 24 小时都会红，而红的理由与我们自己的依赖无关）。

**缺口在另一端。** 那条排除只覆盖**本仓库的安装**。用户装**我们**的方式是
`dsh plugin --profile web add dsh-invest@latest`，跑在**用户的** pnpm 上，于是
`dsh-invest` 自己受 24 小时冷静期约束：**发布后 24 小时内，用户装不上**，
而报错读起来像"这个包不存在"。ref 把这件事写进了
[`scripts/install.sh`](../references/DSH-better-sidebar/scripts/install.sh) 的文件头：

> pnpm 11 的 minimumReleaseAge 会拒绝发布 <24h 的新版本。脚本会预写
> minimumReleaseAgeExclude（幂等），放行本插件，避免"重跑一次才成功"。

这是一种特殊的缺口：**不是我们自己的开发摩擦，是用户装法的失败模式，而且没有任何地方写着它**。

**补上要付什么代价。** 两半：① 仓库侧一句话（README 的"发布后自测"一节写明
"发布后 24h 内本地要 `pnpm add --config.minimumReleaseAge=0`"，并在
[`pnpm-workspace.yaml`](../pnpm-workspace.yaml) 那段注释里补一句"本条只覆盖本仓库，
用户侧见 §A5"）；② 用户侧要等有了安装脚本才能幂等预写（A5）。①是零成本。

**建议。** 现在就做①。②与 A5 合并。

### A5 · 没有安装/分发脚本：用户装法是 README 里的一段散文

**现状。** [`package.json`](../packages/dsh-invest/package.json) 的 `files` 白名单
**不含 `scripts/`**，所以没有任何安装脚本会随包发出去。唯一的注册脚本
[`scripts/register.mjs`](../packages/dsh-invest/scripts/register.mjs) 是**开发态**的
（`dsh plugin --profile web remove/add <包目录>`，并把「注册到的是仓库根」当成失败），
而且明确拒绝 `desktop` profile
（"desktop profile 由 Electron 应用独占管理，命令行改不了它"）。用户面唯一的入口是
[`README.md`](../packages/dsh-invest/README.md) 的一行安装命令加几段说明。

**参考做法。** 两个文件随包发布（`files` 里两条都列了）：

- [`scripts/install.sh`](../references/DSH-better-sidebar/scripts/install.sh)(247 行，macOS /
  Linux / Windows Git Bash) + [`scripts/install.ps1`](../references/DSH-better-sidebar/scripts/install.ps1)(263 行)：
  `[版本] [--profile] [--restart] [--dry-run] [-h]`、版本范围解析、幂等预写
  `minimumReleaseAgeExclude`（A4）、老版本手动挂载行的幂等清理、回滚说明。
- 第二条分发通道：`dsh.plugin.json`（id `dsh-external/dsh-better-sidebar` + `engines.dsh` +
  `client.main`）+ [`scripts/package-registry.mjs`](../references/DSH-better-sidebar/scripts/package-registry.mjs)(63 行)，
  组装 `registry/` 供 `dsh registry install ./registry`。

**补上要付什么代价。** install.sh 的**大部分内容与插件无关**（scratch 校验、profile 探测、
dry-run、help），这正是它 247 行的原因；真正属于一个插件的只有三个参数（包名、patch 行、版本）。
所以现在写一份 60 行的单包版是合理的。第二条通道则不同：它要求包 id 变成
`dsh-external/<name>`，与官方通道的包名 id **不同**，ref 为此专门编了两份 client bundle
（`lib/client.js` 与 `lib/client-registry.js`，只差注册 id 与文件名），并在
`tsdown.config.ts` 顶注释里用大段解释为什么必须是两份。那是"一份源码两个 id"的双倍维护面。

**建议。** 现在只做一件事：**把 README 的装法变成一条可复制、幂等的命令**
（60 行 `scripts/install.sh`，先不随包发、只进仓库 —— 因为用户还没有第二个插件要装，
而同一条命令同时解决 A4②）。`dsh.plugin.json` + registry 通道**不做**，见 C6。

---

## B 类 · 工程基础设施（规模一大就崩）

### B1 · 命令面没有任何机器在守（迁移本身已经落地）

**先说不是缺口的部分。** 迁移已经落地：根 [`package.json`](../package.json) 的
`packageManager: pnpm@11.8.0`（`workspaces` 已删）、[`pnpm-workspace.yaml`](../pnpm-workspace.yaml)
（`packages` + `allowBuilds` + `minimumReleaseAgeExclude`）、[`pnpm-lock.yaml`](../pnpm-lock.yaml)、
两个 workflow 换成 `pnpm/action-setup@v6` + `cache: pnpm` + `pnpm install --frozen-lockfile`、
[`verify-plugin.mjs`](../packages/dsh-invest/scripts/verify-plugin.mjs) 改用 `pnpm pack`、
release 改用 `pnpm -C packages/dsh-invest publish --provenance --access public --no-git-checks`；
仓库级文档（[`AGENTS.md`](../AGENTS.md)、[`CONTRIBUTING.md`](../CONTRIBUTING.md)、
[`README.md`](../README.md)、[`02-repo.md`](./architecture/02-repo.md)）与**两份随包发布的**
[`README.md`](../packages/dsh-invest/README.md) / [`README.en.md`](../packages/dsh-invest/README.en.md)
教的都已经是 pnpm 命令。**这些不是缺口。**

> **勘误（这条初稿是在迁移**中途**的文件树上量的，所以数字作废）。** 初稿写过
> "还剩 70 处命令形态 `npm <子命令>`，其中两份 README 各 21 处"。迁移落地后按
> `grep -rE '(^|[^p])npm (run|ci|install|pack|publish|exec|test)'` 重扫，剩下的只有
> **两类，按定义都不是错**：
>
> - **历史记录**：`CHANGELOG.md` 的历次条目、[`10-reference-review.md`](./architecture/10-reference-review.md)
>   对参照物的实测（它的 `npm pack` = 373 文件 / 1.1 MB）；
> - **语义用法**：`npm 包名`、`npm 上的产物`、[`THIRD-PARTY-NOTICES.md`](../packages/dsh-invest/THIRD-PARTY-NOTICES.md)
>   的"用 `npm install` 装也不会因为缺 peer 报 `ERESOLVE`"（说的是**用户**可以换包管理器装我们），
>   以及 `02-repo.md` 里"`npm ci` → `pnpm install --frozen-lockfile`"这句迁移对照。
>
> 顺带记一个计数陷阱：**`npm run` 是 `pnpm run` 的子串**。不带 `(^|[^p])` 的
> `grep 'npm run'` 会把每一条 pnpm 命令都报成残留 —— 这条初稿与迁移脚本各踩过一次
> （批量替换时甚至产出过 `ppnpm run` 这种中间态）。

**真正剩下的是两条。**

1. **命令面没有门禁。** 上面"不是错"与"是错"在文本上长得一模一样，而现在没有任何东西
   替人区分它们 —— 下一次换工具链（或换 registry、换 runner 名）还会重复这一次的人工扫描，
   而下一次未必有人去扫。代价约 20 行：`scripts/check-command-surface.mjs` 对仓库文本里的
   命令形态 `(^|[^p])npm (run|ci|install|pack|publish)` 报红，白名单只放上面那两类
   （`npm 包名` / `npm 上的产物` / `CHANGELOG.md` / `10-reference-review.md`）。
   **这条的价值不在"抓 0 处"，而在命令面第一次有机器在守。**
2. **根与包的脚本清单靠人工同步**（与 §B6 现状 1 是同一件事）：根 11 条转发 vs 核心包 13 条真源，
   两处同名清单没有一致性门禁。

**建议。** 与 B2、B3 是同一类（"跨文件一致性没有机器守卫"），写进同一个
`scripts/check-*.mjs` 即可，不必单列一条链路。[`02 §6`](./architecture/02-repo.md)
已经写明"工具链参数化等第二个子插件落地"，所以**转发清单本身现在不改**。

### B2 · `check:all`、CI 步骤、文档三份清单顺序各不相同，而注释声称"一致"

**现状。** 三份清单：

| 来源 | 顺序 |
|---|---|
| [`package.json`](../packages/dsh-invest/package.json) 的 `check:all` | build → typecheck → check → verify → verify:plugin → coverage |
| [`ci.yml`](../.github/workflows/ci.yml) 的 9 步 | build → check → typecheck → verify → coverage → verify:plugin |
| [`08 §3.1`](./architecture/08-engineering.md) 的门禁链 | build → typecheck → **check:consumer-types** → check → verify → verify:plugin → coverage |

而 [`ci.yml`](../.github/workflows/ci.yml) 的注释逐字写着"顺序与 `pnpm check:all` 一致；
**发版用的是同一条链**"。

**为什么算基础设施。** 顺序差异本身不影响正确性（每一层都会跑），**错的是那句注释**与
"一条链"这个承诺：它让"CI 绿 ⇒ 本地 `check:all` 绿"变成一个**没有依据的推断**。
更实际的是，等 A1 落地（多一条 `check:consumer-types`），三份清单会变成四份，
而其中两份是手写的。

**参考做法。** ref 有同一个病，只是写在一个更显眼的地方：[`Makefile`](../references/DSH-better-sidebar/Makefile)
的 `check` 目标手工串 `typecheck → lint → build → test → check:consumer-types`，
而 `ci.yml` 的 job 里另串了一遍，`release.yml` 又串了一遍。**两边都没有门禁** ——
这恰好说明它不是"落后"，而是**没有消费者时不会有人去守**的那一类。

**补上要付什么代价。** 两个选择，都很小：

- **(a)** CI 那一步改成 `pnpm run check:all`。丢逐层信号（一次红不知道是哪层）。
- **(b)** 保留逐层，加一个 20 行的 `scripts/check-chain.mjs`：从 `package.json` 的
  `check:all` 拆出子命令序列，与 `ci.yml` 里 `run: pnpm run <name>` 的序列比对，不一致就红。

**建议。** 选 **(b)**：逐层信号是 CI 的判据价值所在（ref 的做法也是逐层列出）。
它同时是 B3 的同一类门禁，可以写在一个脚本里。

### B3 · 四类跨文件一致性没有机器守卫，其中一类已经错了 5 处

**已有的守卫（这三条是我们领先的地方，见 §0）**：TSX 类名覆盖
（[`build.mjs:214`](../packages/dsh-invest/scripts/build.mjs)）、字典奇偶性
（`src/client/i18nEn.ts` 的 `satisfies Record<DictKey, string>`）、偏好字段与 schema 一致
（`tests/host/config.spec.ts` 逐项比对）。

**靠人工的四类**，其中第一类我逐篇扫过：

1. **决策 ID**。`docs/architecture/` 13 篇里：`D-12` 在
   [`09-decisions.md:23`](./architecture/09-decisions.md) 与 `:24` **定义两次**
   （一次是"生命周期是三段"，一次是"几何永远走 ref + 每帧批处理"）；
   [`01-scope.md:221`](./architecture/01-scope.md) 引用的 `D-14` **从未定义**；
   另有 4 处引用**指向存在、但不是那件事**的条目：

   | 引用 | 它想指的是 | 实际指到 |
   |---|---|---|
   | [`08-engineering.md:30`](./architecture/08-engineering.md) | connection.fetch（= **U-07**） | D-12（生命周期三段） |
   | [`08-engineering.md:107`](./architecture/08-engineering.md) | ui-primitives 兼容门（= **U-11**） | D-13（落盘走 storage domain） |
   | [`08-engineering.md:153`](./architecture/08-engineering.md) | 覆盖率棘轮削弱（= **U-04**） | D-04（核心 = packages/dsh-invest） |
   | [`02-repo.md:95`](./architecture/02-repo.md) | 数据源 = B + C（= **D-02**） | D-04 |

   前两类（重复定义、引用悬空）**能被机器抓**；第三类（ID 存在但错靶）只能靠把每个 ID 的
   标题一并打印出来，让 review 扫一眼。这 4 处里最贵的是 `08:30` 与 `08:107`：
   它们分别指向两个**待裁决项**（U-07、U-11），而 08 的正文把这两条写成了"已定的决定"——
   读者按 D-12/D-13 去台账查，会看到一个完全不同的话题。

   > ⚠️ **2026-10 已修：本节列的这些 ID 缺陷全部改掉了**（`D-12` 撞号 → 几何那条改 `D-12b`；
   > `01-scope:221` 的悬空 `D-14` → 改引 `U-01`，且 `D-14` 现在**是真号**，就是"复盘不进阶段模型"；
   > `08:30/107/153` → 分别改指 `U-07`/`U-11`/`U-04`；`02-repo` 的 `D-04` → `D-02`）。
   > 台账同时补了编号纪律段与从各篇并入的 `U-16`–`U-20`。
   > **所以"靠人工盯 ID"这条仍然成立（机制没变），但具体这几处已经不用再查了** ——
   > 逐条修复记录见 [`infrastructure-gaps-vs-dsh-context.md` §3.0](./infrastructure-gaps-vs-dsh-context.md)。
   > 另外本文开头那几个计数（`tests/` 24 文件 / 5,573 行）随后也变了：现在是 25 / 5,643。
2. **门禁链顺序**（B2）。
3. **命令面**（B1）。
4. **文档里的路径是否真的存在**。参照物自己就踩了这条：
   [`ci.yml:71`](../references/DSH-better-sidebar/.github/workflows/ci.yml) 写着
   "docs/ci-windows.md holds the red lines"，而这个 checkout（v0.25.0）里**没有这个文件**
   （`find . -name 'ci-windows*'` 为空；`ci-windows` 只出现在 `CHANGELOG.md`、`AGENTS.md`
   引述与 `docs/plans/` 里）。**所以"文档路径存在性"不是我们落后，是两边都缺。**

**补上要付什么代价。** 一个 `scripts/check-docs.mjs`（约 60 行）：① `D-xx`/`U-xx` 定义唯一、
   引用可解析，输出里带上每个 ID 的标题；② 文档里的相对链接与反引号包裹的仓库路径存在。
   挂进 `check:all` 或单列 `check:docs`。

**建议。** 现在做。它把"13 篇互相引用的文档"从**记性**变成**门禁**，而
[`AGENTS.md`](../AGENTS.md) 的第一条原则就是"代码能自证的不重复" ——
文档之间的引用目前连"自证"的门槛都没到。

### B4 · 覆盖率阈值是全局的：语句/行 100 已经等价于逐文件，**分支/函数 95 不是**

**先说清楚这条为什么不是"向参照物看齐"。** §0 已经写了：ref **完全没有覆盖率门**
（`package.json` 里没有 `@vitest/coverage-v8`，`vitest.config.ts` 里没有 `coverage` 段，
三个 CI job 都没有覆盖率步骤）。所以这一条**不能**拿 ref 当理由，它的理由是**我们自己的
棘轮在规模变大时会自己失效**。

**精确的洞在哪里（不要笼统说"阈值不是逐文件"）。** [`vitest.config.ts`](../packages/dsh-invest/vitest.config.ts)
写的是 `thresholds: { statements: 100, lines: 100, branches: 95, functions: 95 }`。
因为覆盖率**不可能超过 100%**，全局 `statements: 100` / `lines: 100` 在数学上**已经强制了
逐文件 100%** —— 一个 0% 的新文件不可能被"别人更满"掩盖（别人的最大值就是 100%）。
真正能藏东西的是 `branches: 95` / `functions: 95`：核心长到万行量级时，
一个 300 行、分支一条没走的新文件可以被一批 100% 的旧文件平均掉，而
`skipFull: true` 又让报告的表格**只列未达标的文件**（全绿时是一张空表），
于是"哪个文件在拖后腿"这个问题在报告里看不到。

**补上要付什么代价。** `thresholds` 加 `perFile: true` 是一行 —— 但它会把
"全局 95% 达标"变成"**每个文件**都要 95%"，需要先跑一次看有多少文件低于 95%。
[`09-decisions.md`](./architecture/09-decisions.md) 的 U-04 已经预告了这次决定
（建议核心 90/90/85/85、子插件 100/100/95/95），而那是一次**需要你点头的削弱**。

**建议。** 不一次跳到 95。**只对 `branches`/`functions` 打开 `perFile`，阈值设成
"当前最差文件的值"**（棘轮只升不降，下一次改代码时它自然往上走）。这样今天的红为零，
而"新加一个 0 分支的文件"立刻可见。

### B5 · 静态检查与编辑器基线：`lint` / `format` / `.editorconfig` 一个都没有

**现状。** 仓库根**没有** `.editorconfig`、没有 `eslint.config.js`、没有 `.prettierrc*`、
没有 `.husky`；[`packages/dsh-invest/package.json`](../packages/dsh-invest/package.json) 的
13 个脚本里没有 `lint` / `format`。而且 [`ci.yml`](../.github/workflows/ci.yml) 的头部注释
**刻意**说明了为什么不跑源码卫生那一族（"让它们拦下每一次推送，等于让公开仓库的徽章常年
是红的，而红徽章什么信息都传递不了"）—— 这是**有意的取舍**，我同意保留。

**参考做法。** [`eslint.config.js`](../references/DSH-better-sidebar/eslint.config.js)(88 行，
flat config：`@eslint/js` recommended + typescript-eslint recommended（非 type-checked 档）+
react-hooks 的经典双规则（其余 13 条 React Compiler 语义规则**整体关掉**，因为压出 57 处
噪音级误报）+ `linterOptions.reportUnusedDisableDirectives: 'error'`（孤儿豁免注释直接报错）+
按运行域分治 globals），`package.json` 里 `"lint": "eslint ."`，并且**在 CI 的 3 个 job
与 release 里都跑**。[`.editorconfig`](../references/DSH-better-sidebar/.editorconfig)(15 行，
含 `[Makefile] indent_style = tab` 特例)。

**这条要分两半看，这是本条的要点：**

- **`.editorconfig` 是零风险的**：它不进任何 CI 判据，只让编辑器缩进/行尾一致。
  而我们的 [`.gitattributes`](../.gitattributes)(21 行，`* text=auto eol=lf`) **比 ref 更严**
  （ref 根本没有 `.gitattributes`）。所以"编辑器基线"我们其实只缺那一份 15 行的文件。
- **`eslint` 进 CI 是路线差异**（C 类），不是缺口：我们只有 6,606 行、一个包，而且
  [`08 §5`](./architecture/08-engineering.md) 已经有一张 13 条的反模式清单在承担
  "什么不该写"的一部分。`reportUnusedDisableDirectives: 'error'` 这条的等价价值我们现在
  也拿不到 —— 因为连一条 disable 注释都还没有。

**补上要付什么代价。** `.editorconfig` 15 行、零成本。eslint 若引入，要付的是 ref 已经
付过的那一轮（关掉 React Compiler 语义规则档、改 globals 分治、处理存量报错）。

**建议。** 现在做 `.editorconfig`。eslint **等第二个包落地**——那时会冒出一个**真需求**：
"子插件不许 value-import 核心"的构建期纯度门需要一个解析器（见 C1 与"不该抄"第 1 条），
而那是 30 行 esbuild `onResolve` 插件或 eslint 规则都能做的，我倾向后者之外的方案。

### B6 · 开发命令面的三处小账：脚手架镜像、双跑 `check:all`、以及一条**从来没有真的跑过**的检查

**现状 1（镜像）。** 根 [`package.json`](../package.json) 的 11 个脚本**逐条**转发到核心包
（`pnpm --filter dsh-invest run <name>`），核心包的 13 个脚本是真源。两处同名清单没有门禁。
[`02 §6`](./architecture/02-repo.md) 已经把它列为"等第二个子插件时参数化"的目标形态，
所以**不是现在要修的**；但代价是明确的：新增一条脚本时忘了改根，
症状是"从根跑的那条命令不存在"，而 `pnpm` 不会替你指出是"漏转发"还是"名字写错"。

**现状 2（双跑）。** [`packages/dsh-invest/package.json`](../packages/dsh-invest/package.json) 的
`prepublishOnly` = `check:all`；[`release.yml`](../.github/workflows/release.yml) 又显式跑了一遍
`pnpm run check:all`。这是**双保险**（对），但也意味着一次发布跑两遍链。
现在链是 6 段（约几十秒），加上 A1 的 `check:consumer-types` 与 A2 的 mount lane 之后，
要重新看它的时间预算 —— ref 给 release 的时间是 `timeout-minutes: 30`。

**现状 3（一条从来没跑过的检查）。** [`scripts/build.mjs:34-35`](../packages/dsh-invest/scripts/build.mjs)
把主题令牌的真源默认写死为 `'/Applications/DSH Desktop.app/Contents/Resources/app'`，
可用 `DSH_APP_ROOT` 覆盖，**读不到时"跳过并打印一行"**
（[`ci.yml`](../.github/workflows/ci.yml) 的注释也确认了这一点："主题令牌检查读不到 DSH
安装时会跳过并打印一行说明，不阻塞构建"）。所以：**Ubuntu CI 上，四条自检里的第三条
（主题令牌存在性）从来没有真的执行过** —— 它一直在走"读不到 → 跳过"。
这是一条"代码在、判据在、但判据的输入永远缺席"的检查，比"缺一条检查"更隐蔽。

**补上要付什么代价。** 现状 3 的修法与 A2 要的是**同一个东西**：CI 里有一个真的 DSH 安装
（`npm install -g @deepseek-ai/dsh@<精确版本>` 之后把 `DSH_APP_ROOT` 指过去，
或者让 `build.mjs` 接受一个"从哪个包读主题令牌"的参数）。成本是那个 job 的十几行；
收益是一条**已经有 40 行代码**的检查真的生效。

**建议。** 现状 3 与 A2 一起做（A2 反正要装 DSH）。现状 1/2 记在
[`02 §6`](./architecture/02-repo.md) 的目标形态里，等第二个包。

---

## C 类 · 路线差异（知情即可，不一定要抄）

### C1 · 构建器：esbuild + 四条自检 vs tsdown —— 不迁移

**对照。**

| | 我们 | ref |
|---|---|---|
| 入口 | `src/index.ts`（ESM/node）+ `src/client/index.ts`（CJS + `window.__ModuleLoader__.load` banner） | host esm 双入口（`index` + `invariant`）+ **两条 client 通道**（官方 `client.js` / registry `client-registry.js`）+ 3 个懒加载 chunk |
| 配置 | [`build.mjs`](../packages/dsh-invest/scripts/build.mjs)(308) + [`esbuild-config.mjs`](../packages/dsh-invest/scripts/esbuild-config.mjs)(84，与 `watch.mjs` 共用) | [`tsdown.config.ts`](../references/DSH-better-sidebar/tsdown.config.ts)(353 行，5 份 `UserConfig`) |
| 构建前的门 | 四条静态自检 | 一条 `resolveId` 纯度门（非白名单 `@deepseek-ai/*` 取值导入 = 构建错误） |
| 额外处理 | 无 | CSS Modules 走 lightningcss、`react-icons` 的 CJS/ESM 条件名修补（不然多打 6.4 MB）、mermaid 的 `uuid` 浏览器入口别名 |
| 产物 | `lib/index.js` + `lib/client.js`（各带 `.map`，**map 刻意不进包**） | 6 个 JS + 6 个 map（**map 明确列进 `files`**） |

**判断：不迁移。** ref 那份 353 行的复杂性**全部**由它自己的负载支付：第二条分发通道、
CSS Modules、19 份语言词典、CodeMirror / mermaid 懒加载 chunk、6.4 MB 图标集。
我们现在两半产物一共两个文件。**用 tsdown 换掉 esbuild 的净结果是把四条自检丢掉、
换来一堆我们用不上的能力。**

**差距要知情的只有一处：第五条自检（跨包 value-import 纯度门）。**
[`02 §6`](./architecture/02-repo.md) 与 [`08 §3.1`](./architecture/08-engineering.md) 都已写了
要加。它**不需要** tsdown：一个约 30 行的 esbuild `onResolve` 插件，按白名单判定
"`dsh-invest-*` 与 `@deepseek-ai/*` 只能 `import type`"即可（ref 那条也是这个形状）。
**等第二个子插件落地时做** —— 现在没有跨包导入可查，写了也是恒真。

**另一处差异（不是缺口，只是别抄错）：map 进不进包。** 我们 `files` 白名单**刻意不含 map**，
且 [`verify-plugin.mjs:264`](../packages/dsh-invest/scripts/verify-plugin.mjs) 有一条断言
"包里不含 sourcemap 与源码"（理由：`.map` 的 `sourcesContent` 内嵌全部源码，
发出去等于把源码又发了一份）。ref 反过来，把 chunk 的 `.map` 明确列进 `files`。
两边理由都成立（我们要源码不外泄，它的 chunk 需要可调试）。**不要为了对齐把我们的 map 加进包。**

### C2 · 跨平台 lane：Windows job + `test:windows` —— 现在不抄

**ref 有什么。** `ci-windows` job（12 步）：`choco install fd ripgrep -y`、
`pnpm test:windows`（= `vitest run --maxWorkers=1`，**单 fork、零 worker 回收**）、
`pnpm check:engines`（对真实引擎输出做字节级断言：不得含 `\`、不得含 CR、必须命中非 ASCII 文件名）。
配套地，它的 [`vitest.config.ts`](../references/DSH-better-sidebar/vitest.config.ts)
把全局 `testTimeout` 提到 15 s，三个真起进程的 spec 各自声明 30 s，
并把两次真实事故写进了注释（12.1 s 的冷启 PowerShell；worker 回收竞态导致的
"N-1 of N 通过、零 FAIL 行"）。

**这些成本全部由它的负载支付**：真 PowerShell / ConPTY、git 子进程、fd/ripgrep 输出解析、
PowerShell 安装脚本、`core.autocrlf` 下的 CRLF 解析。我们核实过三条事实：

- `src/` 里 `process.platform` / `win32` / `darwin` **零处**；
- `tests/` 的 24 个文件对 `node:fs` / `os.tmpdir` **零次 import**（所以没有"Windows 上文件名
  非法导致 fixture 直接 ENOENT"那一类风险）；
- [`.gitattributes`](../.gitattributes) 已经把工作区钉成 LF。

**但有一条现在就成立的 Windows 面**：[`build.mjs:35`](../packages/dsh-invest/scripts/build.mjs)
的 macOS 默认路径，以及 [`register.mjs`](../packages/dsh-invest/scripts/register.mjs) 里的
`execFileSync('dsh', ...)`。**将来加安装脚本时，`.ps1` 绕不过去** ——
ref 的 [`install.ps1`](../references/DSH-better-sidebar/scripts/install.ps1) 有 263 行，
其中大量注释在讲 Git Bash 下 `ln -s` 会**深拷贝目录**、必须 `MSYS=winsymlinks:nativestrict`。
所以触发条件是**"我们有了用户侧的 Windows 安装路径"**，不是"我们有了测试"。

### C3 · `Makefile` 命令面 —— 可抄可不抄

[`Makefile`](../references/DSH-better-sidebar/Makefile)(44 行) 是一个**薄封装 + 目标发现**：
`help` 用一条 awk 从 `##` 注释里生成，其余目标只转发 `package.json` scripts（"目标仅转发
package.json scripts（唯一事实源）"）。它明确写了"新增/改名 script 不需要动这里"。

**唯一净增量是 `help` 的目标发现。** 代价是多一个需要同步的命令面 ——
而且它的 `check` 目标手工串了 5 段，**正是 B2 那个病的第三份副本**。
等根脚本超过 ~15 条、且第二个包落地后再考虑。

### C4 · 消费者接入文档（`docs/external-plugin-guide.md`）—— 等第二个子插件

ref 有一份 **112,260 字节**的接入文档，并且 [`AGENTS.md`](../references/DSH-better-sidebar/AGENTS.md)
§6 把它列为"接入 API 全参考（消费插件开发者向）"，§5 有一条纪律：
"**接入 API 即文档**：`src/client/service.ts` 与 `src/client/builtins/` 的任何行为变更，
必须同步该文档（唯一权威接入文档，不再双份维护）"。

**我们现在不需要它**：`ctx.invest` 还没有外部消费者，内部文档已经覆盖设计面
（[`06-plugin-contract.md`](./architecture/06-plugin-contract.md)）。但顺序要说清楚：
**第二个子插件落地的那一天，A1（`./client` 的类型面）与这份文档必须同一天出现**，
而且 A1 先 —— 因为文档里每个"你可以这样写"的例子，都应该能被
`check-consumer-types` 的 fixture 编译一遍。这是"文档里的代码是不是真的能跑"的
唯一便宜做法。

### C5 · `docs/plans/` 的逐特性设计归档

**ref 有 69 份 / 9,802 行**（`YYYY-MM-DD-<slug>-{design,plan}.md`），其中夹着**实施偏差记录**
——例：`2026-09-10-dsh-0.1.5-rc.2-adaptation.md` 记录"窗口内 `ci-windows|Test` 失败 8 次、
`plugin-mount|Install dsh CLI (pinned)` 失败 4 次，逐条读日志后归为三类，其中两类是真实缺陷、
一类是运维噪音"。

**我们的形态不同**：`docs/architecture/` 13 篇（3,265 行）是**架构优先**的，
[`09-decisions.md`](./architecture/09-decisions.md) 是台账（结论），
而不是"某天为什么这么决定、落地时偏到哪去了"。这是一个**真实的形态差异**，
但收益随规模走：我们现在有 13 篇 + 一份
[`infrastructure-gaps-vs-dsh-context.md`](./infrastructure-gaps-vs-dsh-context.md)，
文档密度已经不低，缺的是"**一次改动的过程**"没有被归档的地方（`git log` + PR 描述
目前部分承担了它）。

**建议**：等 M1 落地时再决定是否引入 `docs/plans/`。如果引入，**同时**引入命名规范与
"偏差记录必须有"这条门禁 —— 否则它会退化成 69 份宣传稿。

**AGENTS.md 的体量差不是缺口。** 我们 245 行 / 13.7 KB（写这份文档时），
ref 142 行 / **57 KB** —— 它的 57 KB 靠极长段落承载（平均约 400 字节/行）
§3 的版本适配要点与 §6 的"改 X 必须同步 Y"清单。我们的对应物**分散在三份**
（[`AGENTS.md`](../AGENTS.md) / [`COMPATIBILITY.md`](../COMPATIBILITY.md) / [`CONTRIBUTING.md`](../CONTRIBUTING.md)），
而 `COMPATIBILITY.md` 是 ref **没有**的东西（见 §0）。所以"三份 vs 一份"可以讨论，
但不是缺口。

### C6 · registry 分发通道（`dsh.plugin.json` + `package-registry.mjs`）—— 不建议现在做

已在 A5 说明。核心代价是**包 id 变两个**：官方通道用包名 `dsh-better-sidebar`，
registry 通道用 `dsh-external/dsh-better-sidebar`（registry 侧的 `arrive()` 要求
bundle id === plugin id），于是 ref 编了两份 client bundle，只差注册 id 与输出文件名。
触发条件只有一个：**我们要进某个 marketplace/目录，或用户明确要求"不用 npm 也能装"**。

### C7 · 发布触发方式：我们**优于**参照物，但有两条小事值得抄

- **我们更优的部分（维持现状）**：`workflow_dispatch` + tag 输入 + 显式
  `contents: write` / `id-token: write`，并且 [`release.yml`](../.github/workflows/release.yml)
  的开头把"为什么不监听 tag push"写成了两条具体后果（补 tag 会触发一次必然失败的发布；
  发布失败后同一个 tag 再 push 不会重跑）。ref 用 `on: release: [published]`。
- **值得抄的两条（并入 A3）**：`workflow_dispatch` 的 `dry_run` 布尔输入
  （`pnpm publish --dry-run --no-git-checks`，用于"发之前先看会发什么"）；
  `concurrency: { group: npm-release, cancel-in-progress: false }`（发布不能被并发取消）。
- **认证方式**：我们用 `NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}`，ref 用
  **npm Trusted Publishing（OIDC）**，不需要任何长期密钥。我们已经有了
  `id-token: write`（`--provenance` 要它），所以换 OIDC 的**权限成本是零**，
  换来的是"仓库里不再有一个长期有效的 npm token"。它需要一次 npmjs.com 侧的手工配置
  （package → Settings → Trusted Publishers → 填 org/repo/workflow 文件名），
  ref 把这三行写进了 `release.yml` 的文件头与 `AGENTS.md` §4。
  **建议**：等这次发布验证过一次之后再做（先确保发布链本身是绿的），
  本身是 3 行 + 一次网页配置。

### C8 · 一条参照物也不做的：覆盖率不设门

已并入 §0/B4。**不要抄。**

---

## 建议的采纳顺序（按 价值 / 成本 排序）

图例：**⚡ 现在就能做**（不依赖第二个子插件）/ **⏳ 等第二个子插件落地**。

| # | 项 | 为什么排在这里 | 成本 | 时点 |
|---|---|---|---|---|
| 1 | **A1 类型产物 + 消费者类型面门禁**（单包版） | 它是**契约**：`02 §5.1` 已决定子插件只 `import type` 核心。第二个包落地的**第一天**就要它，而迟做会同时返工 `exports` 形状、`files` 白名单、`verify-plugin.mjs` 的必需清单。三个探针已经证明**技术上没有暗礁**（`.ts` 后缀不是障碍），成本比看上去低 | 中（1 个 10 行配置 + ~100 行门禁 + 3 处 `types` 条件） | ⚡ |
| 2 | **A3 dist-tag 策略**（并 C7 的 `dry_run` 与 release concurrency） | 一次误发 rc 顶掉 `latest` 是**不可撤销**的（npm 不允许覆盖已发布版本），而版本策略注定要发 rc。改动是"一行 shell + 3 行 workflow" | 极低 | ⚡ |
| 3 | **B6 现状 3：让那条"从来没跑过"的主题令牌自检真的执行**（与 A2 同一个 DSH 安装） | 代码 40 行、判据 1 条都已在，只是输入永远缺席 —— 这是全表**最便宜的一条"白捡"**：CI 上装一次 DSH 并把 `DSH_APP_ROOT` 指过去，一条已经有代码的检查就活了 | 低（CI 里十几行 + 与 A2 共用 job） | ⚡ |
| 4 | **B3 文档一致性门禁**（决策 ID + 路径存在性） | 已经错了 5 处（1 处重复定义、1 处悬空、4 处错靶里的 4 条引用）。参照物**也缺这一类**（它的 `docs/ci-windows.md` 引用悬空），所以这不是"对齐"而是"补一条两边都没有的守卫"。约 60 行 | 低 | ⚡ |
| 5 | **A4 消费者侧 pnpm 冷静期写进文档** | 用户装不上的失败模式，报错读起来像"包不存在"。①只需一段 README + 一段注释；②与 #6 合并 | 极低（①） | ⚡ |
| 6 | **A5 单包 `install.sh`（60 行，先不随包发）** | 同时解决 A4②（幂等预写 `minimumReleaseAgeExclude`）与"用户装法是一段散文"。**不做** registry 通道（C6） | 低 | ⚡ |
| 7 | **B2 `check-chain.mjs`**（`check:all` ↔ CI 步骤一致） | 与 #4 同类、可写在同一个脚本里。现在有三份清单且注释谎称一致；A1 落地后会变四份 | 低 | ⚡ |
| 8 | **B5 `.editorconfig`** | 15 行、零风险（不进 CI 判据），而我们的 `.gitattributes` 已经比参照物严 | 极低 | ⚡ |
| 9 | **B4 覆盖率 `perFile`（只对 `branches`/`functions`，阈值取当前最差值）** | 需要你点头（`09` 的 U-04 已预告）。价值随核心行数增长；现在做的好处是"最差值"还很小 | 中（一轮补测试） | ⚡ |
| 10 | **A2 真机挂载的最小版**（结构 + "装得上、起得来、路由在"，**不引入 playwright**） | 这是我们唯一整层缺失的验证层。同时让 B6 现状 3 那条**从来没跑过**的主题令牌检查真的生效（两者要的是同一个 DSH 安装）。先做骨架是因为它不依赖渲染断言 | 中（~200 行编排 + 1 个 job） | ⚡→⏳ |
| 11 | **C1 第五条自检：跨包 value-import 纯度门** | 现在没有跨包导入可查，写了是恒真。触发条件是第二个包 | 低（~30 行 esbuild 插件） | ⏳ |
| 12 | **A2 的 playwright 渲染层 + B6 现状 1/2 的参数化** | 边际收益随宿主交互面增长：现在只注册一个 tab，席位/DOM 行为变多之后才值得断言渲染 | 中 | ⏳ |
| 13 | **C4 消费者接入文档** | 与 A1 同一天出现（A1 先）：文档里每个例子都要能被 `check:consumer-types` 编译 | 中 | ⏳ |
| 14 | **C5 `docs/plans/`**（若引入，同时加命名规范与偏差记录门禁） | 形态差异真实但收益随规模走；`git log` + PR 描述目前部分承担 | 中 | ⏳ |
| 15 | **C7 OIDC 替换 `NPM_TOKEN`** | 零权限成本（`id-token: write` 已经在）；换掉仓库里唯一的长期密钥。等发布链先绿一次 | 低 | ⏳ |
| 16 | **C2 Windows lane** | 触发条件是"我们有了用户侧 Windows 安装路径"，不是"我们有了测试"：代码里零 win32 分支、测试零 `node:fs` | 高 | ⏳ |
| 17 | **B5 eslint 进 CI** | ref 为它付过一轮（关掉 13 条 React Compiler 语义规则、压掉 57 处存量报错），而我们的 `ci.yml` **刻意**不跑源码卫生（这个取舍是对的） | 中 | ⏳ |
| 18 | **C6 registry 通道** | 包 id 变两个 ⇒ 两份 client bundle 的双倍维护面。触发条件：进 marketplace 或被明确要求 | 高 | ⏳ |

**如果只做三条**：#1（类型产物 + 消费者类型面门禁）、#2（dist-tag 策略）、
#3（让 CI 上那条主题令牌自检真的执行）。
理由分别是：**它是契约**（唯一一条"晚做要返工、而且第二个包第一天就要用"的项）、
**它是不可撤销的事故面**（一行改动 vs 一次公共版本事故）、
**它是白捡**（代码与判据都已经在仓库里，缺的只是一次 DSH 安装 —— 而且那次安装 A2 反正要付）。

---

## 不该抄的（以及我不同意的地方）

1. **不要把 esbuild + 四条自检换成 tsdown。** 见 C1。四条自检拦的是"esbuild 能过、
   运行时静默破相"这一类错误，而参照物**没有对应的东西**——它靠 195 个 spec 事后兜。
   换构建器的净结果是把我们最强的一项基础设施丢掉，换来一堆由它的负载支付的能力
   （第二条分发通道、CSS Modules、懒加载 chunk、图标集条件名修补）。
   唯一需要补的是**第五条**（跨包 value-import 纯度门），而那是 30 行 esbuild 插件，
   不是换工具的理由。

2. **不要在 `verify.mjs` 里引入 React 渲染器。** [`verify.mjs`](../packages/dsh-invest/scripts/verify.mjs)
   的头注释已经把理由写成硬约束：它的替身模块表只提供 `createElement` / `Fragment` /
   `Component`，手写调用函数组件**拿不到 hooks、reconciliation 与 DOM 的任何保证**，
   那种断言是恒真的假绿灯。渲染断言属于 [`tests/client/`](../packages/dsh-invest/tests/client)
   （jsdom + 真 React，[`helpers/kit.ts`](../packages/dsh-invest/tests/client/helpers/kit.ts) 的
   `mount` / `rerender`）。**这一条我完全同意**，而且参照物也没有这一层：
   它有 jsdom 单测与 playwright 真机挂在**两端**，中间没有"半真"的层。

3. **不要为了让 client 半出类型而改 `src/shared` 的纯度。** 我同意，但理由要说精确：
   出类型的正确做法是**声明发射**（`emitDeclarationOnly`，只多出 `.d.ts`，
   **运行时代码一行不改**），所以它本身与 `src/shared` 的纯度**不冲突**——
   我实测的三个探针证明 `.ts` 后缀、`allowImportingTsExtensions`、
   `src/config.ts` 的 schemastery 引用都不会强制我们改动 `src/shared`。
   真正的风险是另一种：为了"让消费者的类型面更干净"而把 `src/shared` 拆成
   "给 host 的"和"给 client 的"两份，或者往 `src/shared` 里引入 `@deepseek-ai/*` 的**类型**依赖。
   `src/shared` 的纯度（无 `node:*`、无 React、无宿主服务）是"两半不可能漂移"的机制，
   **一条也不许动**（[`02 §3`](./architecture/02-repo.md) 铁律 3）。

4. **不要引入 `@deepseek-ai/dsh-client-ui-primitives` 而触发兼容预检。** 我同意，
   而且认为这是全仓库最贵的"一次性门"：[`08 §1.6`](./architecture/08-engineering.md) 说清了
   机理（预检只看 `peerDependencies` 里 `@deepseek-ai/dsh*` 的 semver range，`caret` 跨不过
   minor；不通过 → 该行 `disabled = true`、只在 stderr 留一行、插件**静默不加载**），
   [`09`](./architecture/09-decisions.md) 的 U-11 已裁定"继续不引入"（自己写几十行 UI 原语）。
   代价是很实惠的：`AGENTS.md` 的"设置"一节已经登记了这一条的**具体表现**
   （偏好卡片用原生 `<select>` 而不是宿主的 `Menu`），所以它是**已经在付的**代价，不是将来的。
   > **勘误一行**：[`08-engineering.md:107`](./architecture/08-engineering.md) 把这条决定
   > 引成了"`09` 的 **D-13**"，但 `D-13` 在 [`09`](./architecture/09-decisions.md) 里是
   > "落盘走 storage domain"，这条其实是 **U-11**。我没有改那个文件（见文末说明）。

5. **不要抄 Windows lane 与"覆盖率不设门"这两件事。** 前者见 C2：它的成本由真
   PowerShell/ConPTY、git 子进程、fd/ripgrep 解析、`.ps1` 安装脚本支付，
   而我们的代码里零 win32 分支、测试零文件系统依赖。后者见 §0/B4：
   参照物**没有**覆盖率门，而我们有棘轮 —— 方向是反的，
   我们该做的是把棘轮修**准**（B4 的 `perFile`），不是把它拆掉。

**另外两条"反向的不该抄"，它们抄的是参照物的做法，但我们不能照抄**：

- **不要抄它"pnpm workspace 只声明 `packages: ['.']`"**：它是单包仓库，我们是真 workspace
  （`packages/*`），所以 `workspace:*` 协议、isolated linker 的两条约定
  （已写在 [`pnpm-workspace.yaml`](../pnpm-workspace.yaml) 的注释里）对我们才有意义。
- **不要用 `minimumReleaseAge: 0` 把整条供应链保护关掉**：我们现在的做法
  （保留 24h 冷静期、只为 `@rollup/*` 开洞）是对的，比"整体关闭"更有主张。
  要补的只是**消费者侧的那一半**（A4）。

---

## 附：本文没有改任何既有文件

本文是一次**只读调研 + 一个新文件**的产物。调研期间因为仓库正在并行做 pnpm 迁移，
`AGENTS.md`、`CONTRIBUTING.md`、`README.md`、两个 workflow、`pnpm-workspace.yaml`、
`pnpm-lock.yaml`、`verify-plugin.mjs` 都在变动，所以正文里凡是会动的数字都注明了
"写这份文档时测得"并给了复现命令。**上面第 4 条末尾那处勘误（`08:107` 的 D-13 → U-11）
以及 B3 表里的 5 处决策 ID 问题，我只报告、没有编辑任何既有文件。**

> 迁移落地后，**B1 一节被重写过一次**（初稿量的是一份迁移中途的文件树，那组数字已作废，
> 勘误块留在该节开头），其余各节的数字都是在 pnpm 迁移完成之后复测的。
