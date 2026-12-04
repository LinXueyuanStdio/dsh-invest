# 08 · 打包、接线与验证

> 引用都是仓库根相对路径 + 行号，核实于 2026-11-27。

适用：每个包，提交前。这里回答「用户装得上吗、根链路会不会漏、我怎么证明」。

背景与模板见 [`../04-package.md`](../04-package.md) 与
[`../../templates/README.md`](../../templates/README.md)。

---

## 1 · 包清单

- [ ] **P0** 包名 `dsh-invest-provider-<slug>`；`name`、`cordis.patch.yml` 行的 `id` 与
  `name` 三者一致。
- [ ] **P0** `exports["."] = "./lib/index.js"`；有浏览器半时同时有 `"./client"` 与
  `dsh.client.platform = "web"`。
- [ ] **P0** `dsh.bundle.patch = "./cordis.patch.yml"`。
- [ ] **P0** `files` 含 `lib/index.js`、`cordis.patch.yml`、`locale/*.json`、README/CHANGELOG/
  LICENSE/THIRD-PARTY-NOTICES；不含 `*.map`/`src`/`tests`/`scripts`。
- [ ] **P0** 默认**没有运行期 `dependencies`**（真有上游 SDK / `xlsx` 才写，并改 `verify-pack` 的断言，
  见 [`../04-package.md`](../04-package.md) §2/§6）；核心只在 `peerDependencies` 里用 `workspace:`；
  需要 schemastery 时才加它。
- [ ] **P0** **有 `scripts/verify-pack.mjs`，并且 `check:all` 里有一环 `verify:pack`**。
  仓库里还有 3 个包没这个脚本（eastmoney / sse / szse）—— 别跟着学，那等于放弃「用户装到的内容对不对」这道闸。
- [ ] **P1** `engines.node` 与仓库一致；`publishConfig`、`repository`、`keywords`
  按现有包复制。
- [ ] **P1** `locale/{zh,en}.json` 有插件页标题/说明；缺了会回退包名。

## 2 · 构建与类型

- [ ] **P0** `scripts/build.mjs` 用 esbuild → `lib/index.js`，`external` 含 `dsh-invest` 与
  `dsh-invest/identity`（运行期确实不打的 peer 也一起外部化）。
- [ ] **P0** 构建自检至少拦：运行期 `import 'dsh-invest…'`（`identity` 子路径例外，判前先剥掉）、
  核心被打进来、包名漂移、`*.map` 进 `files`、**关键上游 marker 没被打包**（域名 + 关键路径 + 上游字段名）。
- [ ] **P0** `tsconfig.json`：`types: []`、`allowImportingTsExtensions`、`verbatimModuleSyntax`、
  `noUncheckedIndexedAccess`、`strict`、`noEmit`，以及**三条 paths**：
  `dsh-invest` / `dsh-invest/identity` / `dsh-invest/testing`。
- [ ] **P0** `vitest.config.ts` 里有 `identity` 与 `testing` **两个值入口的 alias**（tsconfig paths
  不影响运行期，没有 alias 时会去读未构建的核心 `lib/*.js`）。
- [ ] **P0** 所有核心 import 都是 `import type`（唯二例外：`identity` 与 `testing`）。
- [ ] **P1** `tsconfig.tests.json` 加 `types: ["node"]`；vitest `environment: 'node'`。

## 3 · 根接线

- [ ] **P0** 根 `package.json` 的 **`build:all`（`:9`）与 `check:all`（`:20`）两条**过滤器链里都
  加上这个包。两条都是**显式列表**，只加一条另一条不会跑。
- [ ] **P0** `apps/dsh-invest-workbench/package.json` 的 `dependencies` 加 `workspace:^`，
  **并且** `cordis.patch.yml` 加同名 insert 行（那个包的自检是**双向**的，
  `apps/dsh-invest-workbench/scripts/verify.mjs:144-145`）。`pnpm-workspace.yaml` 不用改：
  `integrations/*` 已覆盖新目录（`:11`）。
- [ ] **P0** `pnpm install` 更新 `pnpm-lock.yaml`；CI 是 `--frozen-lockfile`。
- [ ] **P0** 让插件页有归属：`src/shared/manifest.ts` 写 `plugin: <包名>`，并在
  `packages/dsh-invest/src/client/provider-catalog.ts` 的 `PROVIDER_CATALOG`（`:72`）加一条。
  漏了前者 `/provider-status` 会跳过 venue（`packages/dsh-invest/src/host/invest/provider-status.ts:68-69`），漏了后者
  插件页没有分组行（`packages/dsh-invest/src/client/plugin-page.tsx:305`）。
- [ ] **P0** 新增或改动 provider 后同步文档里的源清单（`AGENTS.md`、`README*.md`、
  workbench README/description 的「N 个 provider」）。
- [ ] **P1** 加 e2e 故事时：`e2e/integrations/dsh-invest-provider-<slug>/venues/<venue-id>/NN-<slug>.spec.ts`、`e2e/integrations/README.md` 表格、
  并在 `scripts/e2e.mjs` 把你的包目录 `plugin add` 进隔离 profile（不加会在目录探测处 skip，
  `e2e/support/provider-story.ts:122-127`）；新套件还要登记 `.github/workflows/e2e.yml` 的 `SUITES`
  （`:67-96`）与 `e2e/README.md`。`ci.yml` **不枚举 provider**（`:68-106`），别去那里加。

## 4 · 测试层

- [ ] **P0** `tests/conformance.spec.ts`：`describeVenue` 的 12 条检查全绿（照抄模板的循环）。
- [ ] **P0** `tests/index.spec.ts`：apply 注册/撤销；假 ctx 不抛。
- [ ] **P0** 切面测试：列序、时区（日线 UTC / 分钟 DST）、空页、分页 tail、limit 夹紧、
  错误分类、目录分页与去重；有 `quote` 时再测「未覆盖的 id 进 `missing`，不抛整批」。
- [ ] **P1** 湖（如有）：空页、未收盘不入湖、日历、限速以驱动为准。
- [ ] **P1** 客户端半（如有）：`entrySeated` 去重、`visible === false` 停轮询。
- [ ] **P0** 所有网络用 stub `fetchJson`；测试不联网、不读真实凭据。

## 5 · 真实页面层（e2e）

- [ ] **P0** 用 `runProviderStory`：目录非空 → 在选择器里点中 → 真的发出
  `/router/history`（或 `/data/:venue/bars`）→ HTTP 200。
- [ ] **P0** **一页日线 > 1 根** —— helper 已经断言了（`e2e/support/provider-story.ts:225-242`，
  探针是 `/router/history?...&limit=100`），**不要为了让故事变绿去关它**。只有确实只有一根的源
  才写 `assertBarCount: false`。
- [ ] **P0** 选一只**短历史/新上市**的标的跑一次，确认回溯到上市前会干净停止（不 502、不是 1 根）。
- [ ] **P1** 非交易时段跑一次，确认不会「永远转圈」；必要时截图为证。
- [ ] **P1** 用 `read_image` 亲眼看本次运行的 PNG；跑通 ≠ 画对。
- [ ] **P1** 截图走 `testInfo.outputPath()`。
- [ ] **P1** 看报告里的 **skip 数**：目录取不到是 skip 不是 fail（`e2e/support/provider-story.ts:122-127`），
  故事全 skip 的「绿」什么也没证明。

## 6 · 命令

```bash
# 1) 一致性套件（不用接宿主；模板已 alias identity/testing，不用先 build 核心）
pnpm --filter dsh-invest-provider-<slug> exec vitest run tests/conformance.spec.ts

# 2) 包内「完成」的判据
pnpm --filter dsh-invest-provider-<slug> run check:all
#   = build → typecheck → node --check lib/index.js → verify:pack → vitest
#   有客户端半的包在 node --check 之后多一环 verify

# 3) 迭代时只跑自己那部分（不要跑全量 test）
pnpm --filter dsh-invest-provider-<slug> exec vitest run tests/facets.spec.ts

# 4) 提交前：根链路（它自己先跑 build:all，会重跑所有包）
pnpm run check:all

# 5) 真实页面（先 build；host 改动必须重启 dsh）
DSH_E2E_PATH=e2e/integrations pnpm run e2e            # 全部整合包
DSH_E2E_PATH=e2e/integrations/dsh-invest-provider-<slug> pnpm run e2e
DSH_E2E_GREP='binance' pnpm run e2e:run            # 已构建过，只重跑

# 6) 发布顺序自检
pnpm run release:order && pnpm run release:test
```

- 从根跑单个测试要**指名包**（pnpm isolated linker；根目录看不到 vitest）。
- 改了 `src/` 只跑 `e2e:run` 测的是旧 `lib/`；先 `pnpm run e2e` 或 `pnpm run build:all`。
- CI 的 push/PR 默认只跑 `watchlist`（`.github/workflows/e2e.yml:98`）；`providers` 要手动
  `suites=providers`，**本地绿不代表 CI 跑过**。
- release 的入口是 `scripts/release.mjs`（四步，`:1-20`），`scripts/release/` 是它的实现与
  `node --test` 测试（根 `package.json:19`）。
- 改了 **host 半**必须重启 DSH；浏览器半刷新页面即可。
- 改了 `pnpm-lock.yaml` 后本机绿不算数：CI 的 24h `minimumReleaseAge` 会拒绝太新的包，
  不要用豁免绕开。

## 7 · 文档与发布

- [ ] **P1** `README.md` 写清：源、覆盖市场、周期、复权、凭据（如需，含「哪些面收不到
  工作区凭据」）、限速、已知限制。
- [ ] **P1** `CHANGELOG.md` 写「用户能感知的行为」而不是文件清单。
- [ ] **P1** `THIRD-PARTY-NOTICES.md` 列上游数据来源/许可/ToS；公开端点写清「借用」。
- [ ] **P1** 许可证与仓库一致（provider 默认 MIT；AGPL 只用于独立引擎包）。
- [ ] **P1** 发布走 `release` 技能；不要手改版本号/顺序。
