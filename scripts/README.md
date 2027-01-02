# scripts/

仓库级脚本。各包自己的构建 / 验证脚本在 `<包>/scripts/`，不走这里。

## 布局

| 位置 | 内容 |
| --- | --- |
| [`create/`](./create/) | 生成私有工作区插件，见[应用、行情和数据集模板](../templates/README.md)。`pnpm run test:starters` 在临时目录检查生成结果 |
| `action-registry.ts` | 文档生成与契约测试共用的跨包动作注册表，由 esbuild 或 Vitest 加载 |
| `release.mjs` + `release/` | 双通道发布：顺序、打包、安装验证、发布、晋升；判据用例是 `release/*.test.mjs` |
| `e2e/` | 端到端运行器与帮手：起隔离 DSH、行情缓存、失败取证、job summary、对话用例夹 |
| `gates/` | 门禁与它们的 `*-baseline.json`：lint、duplication、identity-parsing、技能引用、打包安装、锁文件 |
| `tools/` | 手工诊断：出站流量采样、湖内容审计 |
| `install-git-hooks.mjs` | `pnpm install` 的 `prepare` 调用，把 `core.hooksPath` 指向 `.githooks` |

单文件工具放 `scripts/` 根；一簇同主题的多文件放自己的目录；基线 JSON 与门禁脚本同目录。
直接运行的脚本一律 ESM（`.mjs`），仓库根从 `import.meta.url` 上溯，不依赖当前工作目录。

## 命令

| 命令 | 脚本 |
| --- | --- |
| `pnpm run e2e:run`（`DSH_E2E_PATH=…`） | `e2e/run.mjs`：起隔离 DSH 跑套件 |
| `pnpm run e2e:lake` | `e2e/lake.mjs`：行情湖控制面与落盘往返 |
| `pnpm run e2e:history` | 读取本机逐用例历史，查看首次失败、重试通过和耗时中位数 |
| `pnpm run e2e:all` | 按 [CI 共用清单](./e2e/suites.mjs) 串行隔离执行并汇总 HTML 与 JSON，`--list` 预检，`--suites` 选组或套件 |
| `node scripts/e2e/diagnose.mjs [日志]` | 失败现场取证 |
| `node scripts/e2e/chat-case-fixtures.mjs`、`chat-case-pairs.mjs` | 对话用例的 HTML 与并排截图 |
| `pnpm run lint` / `lint:update-baseline` | `gates/lint.mjs`，存量见 `gates/lint-baseline.json` |
| `pnpm run duplication` / `duplication:update-baseline` | `gates/duplication.mjs` |
| `node scripts/gates/identity-parsing.mjs [--write]` | 身份解析门禁，规则与 `--` 开关见文件头 |
| `pnpm run check:skill` | `gates/check-skill-refs.mjs` |
| `pnpm run e2e:packed-install` | `gates/check-packed-install.mjs` |
| `pnpm run check:lockfile` | `gates/lockfile.mjs`；`.githooks/pre-commit` 在清单或锁文件被暂存时自动调用 |
| `node scripts/gates/stage-docs.mjs` | `pre-commit` 根据暂存区生成并暂存有变化的参考页 |
| `sh apps/docs/scripts/check-site.sh` | `build:all` 后运行，供 `pre-push` 和 Docs 工作流共用 |
| `node scripts/tools/measure-egress.mjs …` | 出站流量采样（参数见文件头） |
| `node --experimental-strip-types scripts/tools/audit-lake-content.mjs --log …` | 按端到端日志审计湖内容 |
| `node scripts/release.mjs …` | 发布五步与晋升，见 `CONTRIBUTING.md` |
