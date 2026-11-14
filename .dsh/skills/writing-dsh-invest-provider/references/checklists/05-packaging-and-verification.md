# 05 · 打包、接线与验证检查清单

适用：每个 provider，提交前。这里回答“用户装得上吗、根链路会不会漏、我怎么证明”。

---

## 1 · 包清单

- [ ] **P0** 包名 `dsh-invest-provider-<slug>`；`name`、`cordis.patch.yml` 行的 `id`、`name`
  三者一致。
- [ ] **P0** `exports["."] = "./lib/index.js"`；有浏览器半时同时有 `"./client"` 与
  `dsh.client.platform = "web"`。
- [ ] **P0** `dsh.bundle.patch = "./cordis.patch.yml"`。
- [ ] **P0** `files` 含 `lib/index.js`、`cordis.patch.yml`、`locale/*.json`、README/CHANGELOG/
  LICENSE/THIRD-PARTY-NOTICES；不含 `*.map`/`src`/`tests`/`scripts`。
- [ ] **P0** **没有运行期 `dependencies`**；核心在 `peerDependencies` 用 `workspace:`；
  需要 schemastery 时才加它。
- [ ] **P1** `engines.node` 与仓库一致；`publishConfig`、`repository`、`keywords`、`icon`
  按现有包复制。
- [ ] **P1** `locale/{zh,en}.json` 有插件页标题/说明；缺了会回退包名，不是错误但很难看。

## 2 · 构建与自检

- [ ] **P0** `scripts/build.mjs` 用 esbuild 单入口 → `lib/index.js`，`external: ['dsh-invest']`
  （以及运行期确实不打的 peer）。
- [ ] **P0** 构建自检至少拦：运行期 `import 'dsh-invest'`、核心被打进来、包名漂移、
  `*.map` 进 `files`、关键上游标记没被打包（URL 片段/解析字段）。
- [ ] **P0** `tsconfig.json`：`types: []`、`allowImportingTsExtensions`、`verbatimModuleSyntax`、
  `noUncheckedIndexedAccess`、`strict`、`noEmit`、`paths["dsh-invest"]` 指向核心 `src/index.ts`。
- [ ] **P0** 所有核心 import 都是 `import type`；产物里没有运行期核心。
- [ ] **P1** `tsconfig.tests.json` 加 `types: ["node"]`；`vitest.config.ts` 用 `environment: 'node'`。

## 3 · 根接线

- [ ] **P0** 根 `package.json` 的 `build:all` 与 `check:all` 过滤器里加上这个包。
- [ ] **P0** `apps/dsh-invest-workbench/package.json` 的 `dependencies` 加 `workspace:^`，
  **并且** `apps/dsh-invest-workbench/cordis.patch.yml` 加同名 insert 行（双向一致；
  workbench 的 `verify` 会抓“磁盘有、这里没有”）。
- [ ] **P0** `pnpm install` 更新 `pnpm-lock.yaml`；CI 是 `--frozen-lockfile`。
- [ ] **P0** 新增或改动 provider 后同步文档里的源清单（`AGENTS.md`、`README*.md`、
  workbench README/description 的“N 个 provider”）。
- [ ] **P1** 加 e2e 故事时：`e2e/providers/NN-<slug>.spec.ts`、`e2e/providers/README.md` 表格、
  `scripts/e2e.mjs` 的 `dsh plugin add` 列表；新套件还要登记 `.github/workflows/e2e.yml`
  的 `SUITES` 与 `e2e/README.md`。

## 4 · 单测层

- [ ] **P0** `tests/index.spec.ts`：apply 注册/撤销；假 ctx 不抛。
- [ ] **P0** `tests/manifest.spec.ts`：id/display/markets/facets/caps 的值。
- [ ] **P0** `tests/history.spec.ts`：列序、时区、空页、分页 tail、limit 夹紧、错误分类。
- [ ] **P0** `tests/catalog.spec.ts`（如有）：分页、去重、坏行、失败。
- [ ] **P1** `tests/lake.spec.ts`（如有）：空页、未收盘不入湖、`nextFrom`、日历。
- [ ] **P1** `tests/parse.spec.ts`：缺列/空串/`'-'`/`null` 抛错，不补 0；升序去重留最后。
- [ ] **P1** 所有网络用 stub `fetchJson`，测试不联网、不读真实凭据。

## 5 · 真实页面层（e2e）

- [ ] **P0** 用 `runProviderStory` 或同套件 helper：目录非空 → 点中 → 真的发出
  `/router/history`（或 `/data/:venue/bars`）→ **HTTP 200**。
- [ ] **P0** **再加一条内容断言**：解析响应，`bars.length > 1`（或首末时间跨多个周期）。
  只断言 200 正是“1 根 K 线”事故能过 CI 的原因；改 `e2e/providers/helpers.ts` 或故事里加。
- [ ] **P0** 选一只**短历史/新上市**的标的跑一次日线，确认回溯到上市前会干净停止（不 502、
  不是 1 根）。
- [ ] **P1** 非交易时段跑一次，确认不会“永远转圈”；必要时截图为证。
- [ ] **P1** 用 `read_image` 亲眼看本次运行的 PNG；跑通 ≠ 画对。
- [ ] **P1** 截图走 `testInfo.outputPath()`，不要写进 `e2e/**/screenshots/`。

## 6 · 命令

```bash
# 包内“完成”的判据
pnpm --filter dsh-invest-provider-<slug> run check:all
#   = build → typecheck → node --check lib/index.js → verify:pack → vitest

# 迭代时只跑自己那部分（不要跑全量 test）
pnpm --filter dsh-invest-provider-<slug> exec vitest run tests/history.spec.ts

# 提交前：根链路（它自己先跑 build:all，会重跑所有包）
pnpm run check:all

# 真实页面（先 build；host 改动必须重启 dsh）
DSH_E2E_PATH=e2e/providers/<NN>-<slug>.spec.ts pnpm run e2e
DSH_E2E_PATH=e2e/providers/<NN>-<slug>.spec.ts pnpm run e2e:run   # 已 build 过

# 发布顺序自检
pnpm run release:order && pnpm run release:test
```

- 从根跑单个测试要指名包（pnpm isolated linker；根目录看不到 vitest）。
- 改了 `src/` 只跑 `e2e:run` 测的是旧 `lib/`；先 `pnpm run e2e` 或 `pnpm run build:all`。
- 改了 **host 半**必须重启 DSH；浏览器半刷新页面即可。
- 改了 `pnpm-lock.yaml` 后，本机绿不算数：CI 的 24h `minimumReleaseAge` 会拒绝太新的包；
  不要用豁免绕开。

## 7 · 文档与发布

- [ ] **P1** `README.md` 写清：源、覆盖市场、周期、复权、凭据（如需）、限速、已知限制。
- [ ] **P1** `CHANGELOG.md` 写“用户能感知的行为”而不是文件清单。
- [ ] **P1** `THIRD-PARTY-NOTICES.md` 列上游数据来源/许可/ToS；公开端点要写清“借用”。
- [ ] **P1** 许可证与仓库一致（provider 默认 MIT；AGPL 只用于独立引擎包）。
- [ ] **P1** 发布走 `release` 技能；不要手改版本号/顺序。
