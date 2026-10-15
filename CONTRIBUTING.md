# 贡献指南

感谢你愿意花时间。这个仓库不大，但有几条约定比较特别（尤其是**产物不提交**和
**阶段模型要三处同步**两节），先扫一遍能省下不少来回。

## 环境

- **Node**：`engines` 要求 `^22.19.0 || >=24.0.0`（与宿主 DSH 自己的声明一致）。
- **pnpm**：版本被根 `package.json` 的 `packageManager` 钉在 `pnpm@11.8.0`
  （`corepack enable` 之后 `pnpm -v` 应当就是它）。npm 只在发布时的账号侧操作里用到。
- `pnpm install` 之后即可开发。唯一的运行期第三方库是 **react**，它是
  `peerDependencies`（可选），由宿主 DSH 的平台模块表在浏览器里提供 ——
  见 [packages/dsh-invest/THIRD-PARTY-NOTICES.md](./packages/dsh-invest/THIRD-PARTY-NOTICES.md)。

> **这是 pnpm workspace**：在**仓库根**执行一次 `pnpm install`；workspace 成员在
> [`pnpm-workspace.yaml`](./pnpm-workspace.yaml) 里声明，锁文件是 `pnpm-lock.yaml`
> （唯一的）。下面所有命令也都在根目录执行，根脚本会转发到核心包
> [`packages/dsh-invest`](./packages/dsh-invest)。文中出现的 `src/...`、`scripts/...`、
> `lib/...` 路径一律相对**该包目录**。
>
> pnpm 用 isolated linker：**依赖不 hoist 到根**，每个包只看得见自己声明过的依赖。
> 所以在那之外 import 一个没写进 `package.json` 的模块，在你机器上就会先炸 ——
> 这是特性（它把"用户机器上找不到模块"提前到了开发期），不是要绕过的障碍。

## 常用命令

```bash
pnpm install
pnpm run build         # lib/index.js(host, esm) + lib/client.js(browser, ModuleLoader 包装)
pnpm run typecheck     # tsc --noEmit（src + tests；esbuild 只打包、不做类型检查，这条补上）
pnpm run test          # vitest：host 走 node、浏览器半走 jsdom + 真 React 渲染器
pnpm run coverage      # 同上，并检查覆盖率棘轮（语句/行 100%）
pnpm run check         # 产物语法检查（node --check）
pnpm run verify        # 用替身宿主逐条验证两半**产物**的接线
pnpm run verify:plugin # 包可用性（清单 / ModuleLoader id / 外部依赖 / 打包内容）
pnpm run check:all     # 一条命令跑齐上面全部（prepublishOnly 与 CI 用的就是它）
```

**改动任何源码之后，至少跑一遍 `pnpm run build && pnpm run typecheck && pnpm run test`。**
只跑 `build` 不够：esbuild **不做类型检查**（所以类型错只有 `typecheck` 能拦），
也证明不了「接对了」—— 而本项目失效的方式大多是**静默**的（banner id 写错、
席位 key 写错、路由形状不对都会构建通过）。要发版就跑 `pnpm run check:all`。

改动界面行为时**还要**跑 `pnpm run verify` 与 `pnpm run verify:plugin`：前者的替身宿主
刻意不装 React 渲染器，所以渲染断言只在 `test` 那一层（三层分工见
[AGENTS.md](./AGENTS.md)）。

## 三条容易踩的约定

### 1. `lib/` 不提交，产物靠构建

`lib/` 在 `.gitignore` 里。所以：

- **克隆下来先 `pnpm run build`**，否则 `pnpm run check` 会因为产物不存在而失败；
- 提交前**不要**用 `git add -A`（工作区里可能同时有别的改动），
  **不要**用 `git add -f` 强行提交被忽略的目录；
- 发布走 `prepublishOnly`（已配好 `build` + `verify` + `check`），所以只要你用
  `pnpm -C packages/dsh-invest publish`，装进包里的就是刚刚重新构建并验过的产物 ——
  **不要**手工拼 tarball。

### 2. 阶段模型是双半共享的单一真源，改它要三处同步

`src/shared/stages.ts` 里的 `LIFECYCLE_STAGES` 被 host 半（`/dsh-invest/stages` 路由）
与浏览器半（右侧栏界面）同时 import。**这是刻意的**：各写一份的代价不是多打几行字，
而是它们会漂移，且漂移只在界面上看得见、在代码里看不见。

改阶段模型时，下面几处**必须一起改**，`pnpm run verify` 会替你把其中大部分拦下来：

| 位置 | 为什么 |
|---|---|
| `src/shared/stages.ts` | 真源本身。文案是 `{ zh, en }` 且**两种语言都必填** ——
  这是编译期不变量，不是约定 |
| `scripts/verify.mjs` 的阶段 id 序列断言 | 钉住对外契约（id 是界面/路由/将来持久化的引用键）；阶段增删改而不更新这里，断言会红 |
| `scripts/build.mjs` 的产物标记数组 | 证明两半产物里真的带上了阶段模型 |
| `tests/shared/stages.spec.ts` | 阶段模型的**不变量**：id 序列、`slug === id`、
  中英双语都非空、英文文案在同一列表内唯一（界面拿它当 React key）、`trade` 比其余三段厚 |
| `tests/client/invest-page.spec.tsx` | 证明界面真的把每个阶段画出来了（两种语言各一遍） |
| `README.md` / `README.en.md` 的阶段表 | 给人看的，容易忘 |
| `package.json` 的 `description`、`CHANGELOG.md` | 同上 |

**为什么「合并两个阶段」也要动这么多**：阶段 id 是对外契约。上一轮把
`decide` / `entry` / `hold` 合成 `trade` 时，正是 `verify` 里那条 id 序列断言
（`discover → research → trade → review`）证明了旧 id 真的消失、合并真的生效；
没有它，「改了一个 id 但另一处还引用旧 id」会在运行时才暴露。

### 3. 样式表的作用域是硬约束

`src/client/styles.ts` 里**每个顶层选择器都必须以一个 `.dsh-invest-*` 类开头**（扁平
命名空间）。这是宿主界面里的一个面板，裸选择器（尤其 `body` / `html` / `:root`）或与
宿主撞名的类会污染整个 DSH。三个执行点：

- `tests/client/styles.spec.ts` 逐条检查顶层选择器，并断言样式里**没有** `@media`
  （响应式一律走容器查询：面板宽度跟随侧栏折叠与拖拽，而视口宽度不动）；
- `scripts/verify.mjs` 在**产物**上断言没有裸 `body` 选择器；
- `pnpm run build` 的类名覆盖检查：TSX 里用的每个 `dsh-invest-*` 类都要有对应规则。

引用主题令牌时只能用宿主**真的声明过**的名字，`build` 会拿 DSH 安装树里的声明逐个核对。
路径不是默认值时用 `DSH_APP_ROOT` 指过去。

## 闸门与退出码

| 命令 | 退出码 | 含义 |
|---|---|---|
| `pnpm run build` | `0` / `1` | `1` = 预构建自检或产物自检有缺陷（会在 stderr 列出**全部**问题） |
| `pnpm run typecheck` | `0` / `1` | `1` = `tsc` 报类型错。**esbuild 会放过这些错**，所以这条不能省 |
| `pnpm run test` | `0` / `1` | `1` = 有用例失败（逐条用例名与位置） |
| `pnpm run coverage` | `0` / `1` | 同 `test`，外加覆盖率棘轮：语句/行 100%，分支/函数 95%。**棘轮只许往上调** |
| `pnpm run verify` | `0` / `1` | `1` = 有断言失败；输出是逐条 `✓` / `✗`，**不早停**，末尾报总数 |
| `pnpm run verify:plugin` | `0` / `1` | `1` = 包装缺陷（清单指向不存在的文件、外部依赖没声明、包里混进 sourcemap/源码…） |
| `pnpm run check` | `0` / `1` | `node --check` 的语法错 |

两组 `verify` 的分工，**不要把它们合成一条**：

- `verify`（行为）回答「代码接对了没有」—— 用替身宿主把两半真的调用一次；
- `verify:plugin`（包装）回答「用户从 registry 装上之后能装上、加载得起来吗」—— 只读产物与
  `pnpm pack` 清单。

行为全对但 `files` 漏了入口，用户装到的是一个加载不了的包；反过来，包完整但席位 key
写错，用户装到的是一个不出现的页签。两种都要拦。

**新增的失败项要修，不要靠往断言里加例外绕过去。** 如果某个断言确实不再成立，
改断言时要写清**为什么现在它不再成立**，而不是把期望值直接改成实际值。
`verify:plugin` 第一版就在这条上栽过一次：它把打包清单里的路径直接与
`package.json` 的 `./x` 比，于是报出「包里缺 `./cordis.patch.yml`」这种**假缺陷** ——
而假缺陷比没有检查更糟，它会教人忽略这条闸门。

## 代码在哪

| 路径 | 是什么 |
|---|---|
| `src/index.ts` | host 半入口：只读路由 + `apply` |
| `src/shared/stages.ts` | 阶段模型（双半共享） |
| `src/config.ts` | host 半的入口配置 schema（Plugins 页表单由它派生） |
| `src/client/index.ts` | 浏览器半入口：右侧栏三个席位的注册 + 语言/设置的接线 |
| `src/client/components/` | 界面组件（正文面板 / tab 根 / 设置卡片 / 错误边界） |
| `src/client/settings.ts` | 偏好 store（同步、乐观回显、回滚） |
| `src/client/services.ts` | 宿主服务面的读取与形状再证 + 二次挂载守卫 |
| `src/client/styles.ts` | 作用域化样式表 + 幂等注入 |
| `src/client/types.ts` | 宿主契约的最小结构重述（不 value-import `@deepseek-ai/*`） |
| `tests/` | vitest（host / client / shared 三个目录，两个项目） |
| `scripts/build.mjs` | 双入口构建 + 四条预构建自检 + 产物自检 |
| `scripts/verify.mjs` | 两半产物的**行为**验证（替身宿主） |
| `scripts/verify-plugin.mjs` | 包**可用性**验证（清单 / 宿主契约 / 依赖声明 / 打包内容） |
| `tsconfig.json` | 类型闸门的配置（`noEmit`，只检查不产出；产物一律由 esbuild 出） |
| `cordis.patch.yml` | 在 profile 里插入插件行的 bundle patch |
| `README.md` / `README.en.md` | 中英文 README（两份都要改，改了中文别忘了英文） |
| `AGENTS.md` | 给改动者的约定：三层验证链分工、注入判据、数据态约定、i18n/设置/样式铁律 |
| `COMPATIBILITY.md` | 兼容性决定、locale 协议、**已接受**的限制与覆盖缺口 |

## 发布

1. 改 `packages/dsh-invest/package.json` 的 `version`，并在 `CHANGELOG.md` 顶部加同一版本的一节；
2. `pnpm run check:all`（`pnpm publish` 通过 `prepublishOnly` 会自动跑同一条链）；
3. 打 tag 并推（tag 必须与包版本一致）：

```bash
git tag v0.1.0 && git push origin main --tags
```

4. 到 Actions 页面手动跑 [`.github/workflows/release.yml`](./.github/workflows/release.yml)
   （它**不监听 tag push**，理由写在该文件头部），也可以在本地直接发：

```bash
pnpm -C packages/dsh-invest publish
```

`publishConfig.registry` 已指向 `https://registry.npmjs.org/`，所以本机 `~/.npmrc` 里的
镜像源不会影响发布。CI 那条路需要仓库里配好 `secrets.NPM_TOKEN`。同一个版本**已经发过
就别再发** —— `pnpm publish` 会撞「版本已存在」而不是安静地跳过。

> 注意：profile 安装的插件**不支持自动更新**，升级要先卸载再安装新版。

## 提交与 PR

- 一个提交做一件事；改动跨了「双半」两侧时，说清哪一半是主因。
- 提交信息用中文或英文都可以，但要说**为什么**，不要只写「更新 X」。
- PR 里请附上 `pnpm run build && pnpm run verify` 的输出。
- 涉及界面改动时，附一张右侧栏的截图会省掉很多来回。
