# 贡献指南

感谢你愿意花时间。这个仓库不大，但有几条约定比较特别（尤其是**产物不提交**和
**阶段模型要三处同步**两节），先扫一遍能省下不少来回。

## 环境

- **Node**：`engines` 要求 `^22.19.0 || >=24.0.0`（与宿主 DSH 自己的声明一致）。
- **npm**：任何 10+ 都可以；只有发布相关的事才需要更新版本。
- `npm install` 之后即可开发。唯一的运行期第三方库是 **react**，它是
  `peerDependencies`（可选），由宿主 DSH 的平台模块表在浏览器里提供 ——
  见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。

## 常用命令

```bash
npm install
npm run build          # lib/index.js(host, esm) + lib/client.js(browser, ModuleLoader 包装)
npm run typecheck      # tsc --noEmit（esbuild 只打包、不做类型检查，这条补上）
npm run check          # 产物语法检查（node --check）
npm run verify         # 用替身宿主逐条验证两半的运行时行为
npm run verify:plugin  # 包可用性（清单 / ModuleLoader id / 外部依赖 / 打包内容）
npm run check:all      # 一条命令跑齐上面全部（prepublishOnly 与 CI 用的就是它）
```

**改动任何源码之后，至少跑一遍 `npm run build && npm run typecheck && npm run verify`。**
只跑 `build` 不够：esbuild **不做类型检查**（所以类型错只有 `typecheck` 能拦），
也证明不了「接对了」—— 而本项目失效的方式大多是**静默**的（banner id 写错、
席位 key 写错、路由形状不对都会构建通过）。要发版就跑 `npm run check:all`。

## 三条容易踩的约定

### 1. `lib/` 不提交，产物靠构建

`lib/` 在 `.gitignore` 里。所以：

- **克隆下来先 `npm run build`**，否则 `npm run check` 会因为产物不存在而失败；
- 提交前**不要**用 `git add -A`（工作区里可能同时有别的改动），
  **不要**用 `git add -f` 强行提交被忽略的目录；
- 发布走 `prepublishOnly`（已配好 `build` + `verify` + `check`），所以只要你用
  `npm publish`，装进包里的就是刚刚重新构建并验过的产物 —— **不要**手工拼 tarball。

### 2. 阶段模型是双半共享的单一真源，改它要三处同步

`src/shared/stages.ts` 里的 `LIFECYCLE_STAGES` 被 host 半（`/dsh-invest/stages` 路由）
与浏览器半（右侧栏界面）同时 import。**这是刻意的**：各写一份的代价不是多打几行字，
而是它们会漂移，且漂移只在界面上看得见、在代码里看不见。

改阶段模型时，下面几处**必须一起改**，`npm run verify` 会替你把其中大部分拦下来：

| 位置 | 为什么 |
|---|---|
| `src/shared/stages.ts` | 真源本身 |
| `scripts/verify.mjs` 的阶段 id 序列断言 | 钉住对外契约（id 是界面/路由/将来持久化的引用键）；阶段增删改而不更新这里，断言会红 |
| `scripts/build.mjs` 的产物标记数组 | 证明两半产物里真的带上了阶段模型 |
| `scripts/verify.mjs` 的「正文渲染出阶段」文本列表 | 证明界面真的把新阶段画出来了 |
| `README.md` / `README.en.md` 的阶段表 | 给人看的，容易忘 |
| `package.json` 的 `description`、`CHANGELOG.md` | 同上 |

**为什么「合并两个阶段」也要动这么多**：阶段 id 是对外契约。上一轮把
`decide` / `entry` / `hold` 合成 `trade` 时，正是 `verify` 里那条 id 序列断言
（`discover → research → trade → review`）证明了旧 id 真的消失、合并真的生效；
没有它，「改了一个 id 但另一处还引用旧 id」会在运行时才暴露。

### 3. 样式表的作用域是硬约束

`src/client/styles.ts` 里**每条规则都必须套在 `.dsh-invest-root` 之下**。这是宿主界面
里的一个面板，裸选择器（尤其 `body` / `html` / `:root`）会污染整个 DSH。
`npm run verify` 会断言样式里没有裸 `body` 选择器。

引用主题令牌时只能用宿主**真的声明过**的名字，`build` 会拿 DSH 安装树里的声明逐个核对。
路径不是默认值时用 `DSH_APP_ROOT` 指过去。

## 闸门与退出码

| 命令 | 退出码 | 含义 |
|---|---|---|
| `npm run build` | `0` / `1` | `1` = 预构建自检或产物自检有缺陷（会在 stderr 列出**全部**问题） |
| `npm run typecheck` | `0` / `1` | `1` = `tsc` 报类型错。**esbuild 会放过这些错**，所以这条不能省 |
| `npm run verify` | `0` / `1` | `1` = 有断言失败；输出是逐条 `✓` / `✗`，**不早停**，末尾报总数 |
| `npm run verify:plugin` | `0` / `1` | `1` = 包装缺陷（清单指向不存在的文件、外部依赖没声明、包里混进 sourcemap/源码…） |
| `npm run check` | `0` / `1` | `node --check` 的语法错 |

两组 `verify` 的分工，**不要把它们合成一条**：

- `verify`（行为）回答「代码接对了没有」—— 用替身宿主把两半真的调用一次；
- `verify:plugin`（包装）回答「用户 `npm i` 之后装得上、加载得起来吗」—— 只读产物与
  `npm pack` 清单。

行为全对但 `files` 漏了入口，用户装到的是一个加载不了的包；反过来，包完整但席位 key
写错，用户装到的是一个不出现的页签。两种都要拦。

**新增的失败项要修，不要靠往断言里加例外绕过去。** 如果某个断言确实不再成立，
改断言时要写清**为什么现在它不再成立**，而不是把期望值直接改成实际值。
`verify:plugin` 第一版就在这条上栽过一次：它把 `npm pack` 清单里的路径直接与
`package.json` 的 `./x` 比，于是报出「包里缺 `./cordis.patch.yml`」这种**假缺陷** ——
而假缺陷比没有检查更糟，它会教人忽略这条闸门。

## 代码在哪

| 路径 | 是什么 |
|---|---|
| `src/index.ts` | host 半入口：只读路由 + `apply` |
| `src/shared/stages.ts` | 阶段模型（双半共享） |
| `src/client/index.ts` | 浏览器半入口：右侧栏三个席位的注册 |
| `src/client/invest-page.tsx` | 右侧栏正文（静态界面） |
| `src/client/styles.ts` | 作用域化样式表 + 幂等注入 |
| `src/client/types.ts` | 宿主契约的最小结构重述（不 value-import `@deepseek-ai/*`） |
| `scripts/build.mjs` | 双入口构建 + 四条预构建自检 + 产物自检 |
| `scripts/verify.mjs` | 两半产物的**行为**验证（替身宿主） |
| `scripts/verify-plugin.mjs` | 包**可用性**验证（清单 / 宿主契约 / 依赖声明 / 打包内容） |
| `tsconfig.json` | 类型闸门的配置（`noEmit`，只检查不产出；产物一律由 esbuild 出） |
| `cordis.patch.yml` | 在 profile 里插入插件行的 bundle patch |
| `README.md` / `README.en.md` | 中英文 README（两份都要改，改了中文别忘了英文） |

## 发布

1. 改 `package.json` 的 `version`，并在 `CHANGELOG.md` 顶部加同一版本的一节；
2. `npm run build && npm run verify && npm run check`（`npm publish` 也会自动跑）；
3. `npm publish`（`publishConfig.registry` 已指向 `https://registry.npmjs.org/`，
   所以本机 `~/.npmrc` 里的镜像源不会影响发布）；
4. 打 tag 并推：

```bash
git tag v0.1.0 && git push origin main --tags
```

打 tag 会触发 [`.github/workflows/release.yml`](./.github/workflows/release.yml)；
该流程需要仓库里配好 `secrets.NPM_TOKEN`。**本地已经发过就别再推 tag**，
否则会撞「版本已存在」。

> 注意：profile 安装的插件**不支持自动更新**，升级要先卸载再安装新版。

## 提交与 PR

- 一个提交做一件事；改动跨了「双半」两侧时，说清哪一半是主因。
- 提交信息用中文或英文都可以，但要说**为什么**，不要只写「更新 X」。
- PR 里请附上 `npm run build && npm run verify` 的输出。
- 涉及界面改动时，附一张右侧栏的截图会省掉很多来回。
