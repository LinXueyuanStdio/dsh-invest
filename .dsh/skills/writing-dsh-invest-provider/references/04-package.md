# 04 · 包骨架与接线

> 引用都是仓库根相对路径 + 行号，核实于 2026-11-27。

可复制的骨架在 [`../templates/provider/`](../templates/provider/)。
这页讲**为什么要那些文件**，以及模板装完之后还差哪几步接线（漏一步的症状都是「装上了，
但像没装」）。

## 1 · 两种形状

```
integrations/dsh-invest-provider-<slug>/
├─ package.json          name / exports / dsh.bundle.patch / files / peerDependencies
├─ cordis.patch.yml      一个 insert 行；id === name === 包名
├─ tsconfig.json         三条 paths 指到核心源码
├─ tsconfig.tests.json   加 node types
├─ vitest.config.ts      environment: 'node' + identity/testing 两个值入口的 alias
├─ scripts/build.mjs     esbuild → lib/index.js + 产物自检
├─ scripts/verify-pack.mjs   pnpm pack --dry-run 核对清单与内容
├─ locale/{zh,en}.json   插件管理页的展示元数据
├─ src/index.ts          host 入口（name / inject / apply）
├─ src/shared/**         descriptor 字面量、manifest、wire 词汇
├─ src/host/**           切面、URL 构造、解析、符号语法
└─ tests/**              conformance + facets + index
```

有浏览器半时再加 `src/client/index.ts`、`lib/client.js` 产物、`exports["./client"]`、
`dsh.client.platform = "web"`，构建脚本改成双入口（抄
`integrations/dsh-invest-provider-ccxt/scripts/build.mjs`）。

**目录不是教条**：`coingecko` 与 `fmp` 把 `src/config.ts` 放在 `src/` 根，
`ccxt` 有 `src/client`，`viben` 连 `src/shared/manifest.ts` 都没有。但 `src/{shared,host}`
这条线是有用的：`shared/` 里不许出现 `ctx`、不许 import `host/`，它是纯数据。

## 2 · `package.json` 逐项

| 键 | 值 | 漏了会怎样 |
|---|---|---|
| `name` | `dsh-invest-provider-<slug>` | 构建自检直接失败 |
| `type` | `"module"` | — |
| `main` / `exports["."]` | `./lib/index.js` | 宿主加载不到 |
| `exports["./locale/*.json"]` | `./locale/*.json` | 插件管理页没有名字 |
| `dsh.bundle.patch` | `./cordis.patch.yml` | 安装时被跳过整包 |
| `dsh.client.platform` | `"web"`（**仅**有客户端半时） | 浏览器半不加载 |
| `files` | `lib/index.js` `cordis.patch.yml` `locale/*.json` README CHANGELOG LICENSE THIRD-PARTY-NOTICES | 用户装到的是不完整包 |
| `peerDependencies.dsh-invest` | `workspace:^` | 装出**第二份核心** = 两份注册表、界面上什么都没有 |
| `dependencies` | **默认不写**；确实要上游 SDK 或二进制解析库（`xlsx`）才写 | 把核心写进这里 = 第二份核心；有运行期依赖还要改 `verify-pack` 的那条断言（见 §6） |
| `devDependencies` | `dsh-invest: workspace:*`、typescript、vitest、esbuild、（按需）`@types/node` / schemastery | 类型或测试跑不起来 |

需要 `Config` schema（要在插件管理页出配置表单）时才把
`@deepseek-ai/schemastery` 放进 peerDependencies，并且构建脚本要把它留成外部
（模板里那一行 `external` 注释就是为这个）。不需要就别加。

运行期依赖的现成例子只有三个：`xlsx`（`integrations/dsh-invest-provider-cnindex/package.json:78-79`）、
长桥 SDK（`integrations/dsh-invest-provider-longbridge/package.json:94`）、
Viben 的 OTel / lucide（`integrations/dsh-invest-provider-viben/package.json:104`）。
其余包一律零运行期依赖；**核心永远不进这里**。

## 3 · tsconfig：三条 paths、两份配置

```jsonc
"paths": {
  "dsh-invest":            ["../../packages/dsh-invest/src/index.ts"],
  "dsh-invest/identity":   ["../../packages/dsh-invest/src/identity.ts"],
  "dsh-invest/testing":    ["../../packages/dsh-invest/src/testing.ts"]
}
```

为什么指源码而不是 `lib/`：类型要和源码同步，且 **typecheck** 不要求先 build 核心
（运行期是另一回事，见下）。`tsconfig.tests.json` 只做一件事 —— 把 `types` 补上 node
（应用代码保持 `types: []`，强制你显式 import）。

`vitest.config.ts` 还要给**两个值入口**各一条 **alias**：

```ts
resolve: { alias: {
  'dsh-invest/identity': new URL('../../packages/dsh-invest/src/identity.ts', import.meta.url).pathname,
  'dsh-invest/testing':  new URL('../../packages/dsh-invest/src/testing.ts', import.meta.url).pathname,
} }
```

`tsconfig paths` 只影响 typecheck，**不影响运行期**。测试里
`import { marketKey } from 'dsh-invest/identity'` 与 `import { describeVenue } from
'dsh-invest/testing'` 都是真实模块加载；没有 alias 时会走核心 `exports` 指向的
`lib/*.js`（`packages/dsh-invest/package.json:24-34`），干净 checkout 上不存在。
模板两条都给了；仓库里已有的包只 alias 了 `testing`（它们默认在根 `build:all` 之后跑测试）。

## 4 · `cordis.patch.yml`

```yaml
- insert:
    - id: dsh-invest-provider-<slug>
      name: dsh-invest-provider-<slug>
```

形状只允许这一种（`- insert:` / `- id:` / `name:`）。`id === name === 包名`：
两者不同会被 workbench 的自检点名（`apps/dsh-invest-workbench/scripts/verify.mjs:139`），
理由是「同 id 后写赢」的去重会失效。要加 `config:` 得先改那个脚本 —— 它刻意不用 YAML 解析器。

## 5 · 构建自检拦什么

模板的 `scripts/build.mjs` 在 esbuild 之后跑四类断言（每次构建都跑，不是 lint）：

1. **产物非空**；包名与目录一致；`files` 里没有 `*.map`。
2. **没有运行期 import 核心**：正则命中 `from/require/import 'dsh-invest…'` 就失败 ——
   唯一例外是 `dsh-invest/identity`（`marketKey` 等纯函数），判之前先剥掉（模板里那一行）。
3. **核心没被打进来**：查 `ROUTE_PREFIX` / `createInvestHandler` / `LIFECYCLE_STAGES`
   这类核心源码标记。
4. **上游 marker 都在**：`MARKERS` 数组里每个字符串都必须出现在产物里 ——
   这是唯一能发现「某个数据面没被打包」的闸。写的时候把**域名 + 关键路径 + 上游字段名**
   都放进去（模板里注释给了例子）。

第 4 条是最容易敷衍、也最容易救命的一条：少一个面时构建会成功、装上会静默少数据。

有客户端半、或自检变多的包把这几条搬进 `scripts/verify.mjs`，`build.mjs` 末尾调
`verifyArtifacts()`（例：`integrations/dsh-invest-provider-tencent-finance/scripts/build.mjs:55`
与 `integrations/dsh-invest-provider-tencent-finance/scripts/verify.mjs:72-149`）；`pnpm run verify` 只是重读产物，不重建。

别把**核心**的自检抄过来：核心 `scripts/build.mjs` 另有五条**预构建**检查
（游离反引号、重复选择器、类名覆盖、未定义 JSX 标识符、宿主主题令牌，
`packages/dsh-invest/scripts/build.mjs:247-261`），它们扫的是核心自己的
`src/client/styles.ts` 与 `dsh-invest-*` 类名，provider 抄不到东西。

## 6 · `verify-pack.mjs`：别跟着删

它用 `pnpm pack --dry-run --json` 核对「用户真正装到的内容」：清单自洽、核心是
`workspace:` peer、没有运行期 dependencies、包里不含 `src/`/`tests/`/`scripts/`/`*.map`、
LICENSE 是全文。有客户端半时再多两条（`exports["./client"]`、`dsh.client.platform`）。

仓库里有三个例外：`sse` / `szse` 没有这个脚本，`eastmoney` 换成了自己的
`scripts/verify.mjs`（产物自检，不跑 pack）。它们的 `check:all` 因此少了「打包内容」这一环；
**新包不要跟着学。**

有真实运行期依赖的包改的是这条断言，不是删脚本：
`integrations/dsh-invest-provider-cnindex/scripts/verify-pack.mjs:28-29` 就只允许 `xlsx`
一个依赖。40 个 provider 里 4 个有运行期 dependencies（cnindex / longbridge / viben /
worldbank），其余都是零运行期依赖。

## 7 · 装完之后还要接线（缺一处就静默不生效）

| 位置 | 改什么 | 判据 |
|---|---|---|
| `pnpm-workspace.yaml` | **不用改**：`integrations/*` 已经覆盖新目录（`pnpm-workspace.yaml:11`） | `pnpm --filter <包名> …` 能解析；解析不到先看目录层级 |
| 根 `package.json` | 把包名加进 **`build:all`（`:9`）和 `check:all`（`:20`）两条** `pnpm --filter` 链 | 两条都是**显式列表**，不是 glob；只加一条的另一条不会跑 |
| `apps/dsh-invest-workbench` | `dependencies` 加一行（例 `:81`）**且** `cordis.patch.yml` 加一行（例 `:43-44`） | 那个包的自检是**双向**的（有依赖没行、有行没依赖都会红，`apps/dsh-invest-workbench/scripts/verify.mjs:144-145`）；行 `id === name`（`:139`） |
| `.github/workflows/` | `ci.yml` **不枚举 provider**（只跑核心与 pine，`:68-106`），新包不进这个 workflow；`e2e.yml` 的 `SUITES`（`:67-96`）只在你**新增 e2e 套件**时加 | 磁盘上有目录但 `SUITES` 没登记，`plan` job 直接 `exit 1`（`:111-114`）；整链由根 `check:all` 与 `.github/workflows/release.yml:58` 跑 |

`manifest.plugin` 与插件页的分组行是另一条链（只影响**可见性**，不影响取数）：

- `manifest.plugin` 不写，`/provider-status` 直接跳过这个 venue
  （`packages/dsh-invest/src/host/invest/provider-status.ts:68-69`），插件页那一行于是显示
  「已关闭」、行页写「未注册（可能已停用或尚未加载）」——尽管 `/health` 里 venue 数是正的
  （`packages/dsh-invest/src/client/i18nZh.ts:1636` 是「已关闭」，`:1580` 是「未注册」）。
- dsh-invest 插件页的源分组行只遍历 `PROVIDER_CATALOG`
  （`packages/dsh-invest/src/client/plugin-page.tsx:305`；分组渲染在 `packages/dsh-invest/src/client/plugin-page.tsx:463-477`）：没登记的包**没有行**，
  不是落到「其它」组；有配置后端的再置 `configurable: true`（`packages/dsh-invest/src/client/provider-catalog.ts:74`、
  `packages/dsh-invest/src/client/plugin-page.tsx:621-622`）。

然后 `pnpm install` 更新锁文件。⚠️ 改了 `pnpm-lock.yaml` 时**本机绿不算数**：
CI 的干净 runner 按默认 `minimumReleaseAge`（24h）判，详见 `pnpm-workspace.yaml` 顶部注释。

## 8 · 用模板

```bash
mkdir -p integrations/dsh-invest-provider-acme
cp -R .dsh/skills/writing-dsh-invest-provider/templates/provider/. \
      integrations/dsh-invest-provider-acme/
cd integrations/dsh-invest-provider-acme
grep -rln '__slug__\|__display_\|__MARKER_' . | xargs sed -i '' -e 's/__slug__/acme/g'   # 逐处核对，不要盲替
```

模板里的占位符与「复制后必须改的 6 处」写在
[`../templates/README.md`](../templates/README.md)。`src/host/` 与 `src/client/` 是两种交付的
**样例**（默认不参与构建），按需接通或删掉 —— 见各自目录的 README。模板的 `src/shared/manifest.ts` 已带
`plugin: 'dsh-invest-provider-__slug__'`（改 slug 时与包名一起替换）；漏了它插件页会显示「已关闭」（§7）。
**改完先跑** `pnpm --filter dsh-invest-provider-<slug> run check:all`，它会同时验构建、类型、
清单与打包四件事。
