<p align="center">
  <img src="./icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-docs</h1>

<p align="center"><strong>dsh-invest 文档站</strong></p>

<p align="center">
  <img alt="Private workspace package" src="https://img.shields.io/badge/workspace-private-64748b">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://spdx.org/licenses/MIT.html"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

`apps/docs` 是公开中文文档站的源码。Blume 读取 `content/` 下的 MDX 和 `blume.config.ts`，生成静态站点。线上地址为 [docs.dsh-invest.com](https://docs.dsh-invest.com)。

## 本地预览

在仓库根目录使用 Node.js 24 和根 `package.json` 指定的 pnpm 版本。依赖由工作区的 `pnpm-lock.yaml` 管理。

```bash
pnpm install --frozen-lockfile
pnpm --filter dsh-invest-docs dev
```

只编辑正文时可以直接预览。生成参考页需要导入各提供商的声明及其运行时依赖。干净检出第一次生成前，按 Docs 工作流执行 `pnpm run build:all`。

## 选择要修改的文件

| 改动 | 入口 |
| --- | --- |
| 页面标题、摘要、正文 | `content/<slug>.mdx`，首页用 `index.mdx` |
| 分组、热门搜索、站点地址、明暗主题和分享卡片 | `blume.config.ts` |
| 页眉、浏览器标签和分享卡片图标 | `public/icon.svg`，与 `packages/dsh-invest/icon.svg` 同步 |
| 包图标与窄屏列表 | 各包根目录的 `icon.svg` 和本站的 `theme.css` |
| 中文检索与文档问答 | `scripts/check-built.mjs`、`evals.yaml` |
| 参考表内容或格式 | `scripts/gen-reference.mjs` 及对应的源码 |
| 操作截图 | `e2e/docs/NN-*.spec.ts` 和 `content/_screenshots/` |
| 文档验证与部署 | `scripts/check-site.sh`、`.github/workflows/docs.yml` |

侧栏前半段面向工作台使用者，后半段面向插件作者和维护者。新增页面直接放在 `content/`，在侧栏登记一次。移动分组无需修改 URL。写作与接入约定见 [AGENTS.md](./AGENTS.md)。

## 更新生成页

| 页面 | 数据来源 |
| --- | --- |
| `packages.mdx` | `pnpm-workspace.yaml` 中各包的清单和 `locale/zh.json`，内部包链接到仓库里的包清单 |
| `venues.mdx` | `integrations/` 下的 manifest 工厂，展示静态可识别的来源和数据能力 |
| `provider-manifest-fields.mdx` | `VenueManifest` 的字段、类型和可选性 |
| `actions.mdx` | 核心、客户端、插件和数据源的真实动作注册表，以及 `invest_action` 的元操作 |
| `http-routes.mdx` | 核心的 `src/generated/http-route-index.ts`，由 `scripts/http-routes.mjs` 生成 |
| `config.mdx` | `Config` 的字段、在线修改标识、取值和默认值 |

```bash
pnpm --filter dsh-invest-docs gen:reference
pnpm --filter dsh-invest-docs check:reference
```

第一条写入页面，第二条在内存中生成后与磁盘逐项比较，不修改文件。输出不含时间戳或提交号。提交钩子还会按暂存的源码生成参考页，避免夹带工作区里其他未提交功能。

## 更新截图

在正文中使用相对于当前页面的路径。编号对应 `e2e/docs/` 下的截图用例。

```mdx
<Frame caption="在图表顶部切换标的和周期。">
  ![图表工具栏](./_screenshots/03-charts.png)
</Frame>
```

图表、自选和策略还提供 `--medium.png`、`--narrow.png`。重拍需要已构建的插件、PATH 中的 `dsh`、Chrome 和可访问的上游数据。以下 Bash 命令只运行文档截图套件。

```bash
DSH_E2E_PATH=e2e/docs pnpm run e2e:run
```

检查截图中的账户、密钥和本机路径后再提交。`check:screenshots` 会对照截图用例、图片文件和页面引用，检查孤立图片、重复引用和缺失的基图。

## 检查读者能否找到答案

在预览页按 `/` 打开搜索。未输入文字时列出推荐任务，输入后使用本地 Orama 索引。站点只声明中文，默认语言不加路径前缀。改标题、关键词或权重后，构建并运行下方的产物检查。它会用 Blume 自带的搜索实现核对常用查询的首条结果。

Blume 同时生成每页的 Markdown、`llms.txt`、`llms-full.txt` 和 `skill.md`。例如检查图表教程时，对照 `dist/charts/index.html` 与 `dist/charts.md`，后者还应有给 Agent 的试算动作说明。

### 可选的模型问答评测

`evals.yaml` 用读者的问题和应答要点检查教程是否足以完成操作。`routes` 指向负责回答问题的页面。预期答案只写可核对的事实，不要求逐字复述。新增问题时先确认相关页面确实给出了这些信息。

在已配置 Codex CLI 的环境中，从仓库根目录运行以下命令。

```bash
pnpm --filter dsh-invest-docs exec blume eval
```

每题分别启动阅读和评分会话，会把问题和相关文档内容交给模型并消耗模型用量。该命令不在提交钩子或部署流程中。失败时先检查搜索结果和页面是否缺少步骤，再复测。

## 验证与部署

```bash
pnpm --filter dsh-invest-docs check:reference
pnpm --filter dsh-invest exec vitest run tests/host/actions/naming.spec.ts
pnpm --filter dsh-invest exec vitest run --config vitest.returns.config.mjs
pnpm --filter dsh-invest-docs check:screenshots
pnpm --filter dsh-invest-docs validate
pnpm --filter dsh-invest-docs build
node apps/docs/scripts/check-built.mjs
```

`naming.spec.ts` 从 `content/invest-action.mdx` 读取行内 JSON 对象和 `json` 代码块。每处写一个完整的工具调用。测试按实际注册的动作和元操作校验名称与参数，失败时报告行号。它还逐条对照 `actions.mdx` 和注册表中的名称、示例、参数与返回结构。推送前检查和 Docs 部署都运行这项测试。

新增动作时，在动作定义里写明 `args`、至少一组 `examples`（只写参数对象，无参用 `[{}]`）和成功结果的 `returns`。也可以在核心的 `src/shared/actions/docs.ts` 补充示例和返回结构。结果对象用 `properties` 列出字段，用 `required` 标明稳定存在的字段。数组用 `items` 描述元素。生成器校验示例参数，不执行示例。

推送前和 Docs 部署还会用 `vitest.returns.config.mjs` 运行离线动作测试。检查会按注册表的 `returns` 校验实际成功结果的 JSON，遇到缺失必填字段、类型不符或未声明字段时报告动作名和字段路径。动态列可以声明 `additionalProperties`。抛错和 `ok: false` 不计入成功覆盖。

每个动作和元操作至少要跑通一次。给新动作补充成功用例时，优先复用配置中已有的测试文件和替身。新测试文件需要加入配置的 `include`。若插件测试自建注册表或直接调用工厂，参照 `packages/dsh-invest/tests/returns/observe.mjs` 接入。不同查询模式返回不同结构时，请分别覆盖相应分支。

现有工厂注册的新动作会自动进入参考页。新增独立的插件注册入口时，把工厂接到 `packages/dsh-invest/scripts/action-registry.ts`，再运行 `gen:reference`。生成脚本会检查源码中未接入的动作声明。

`validate` 检查站内链接，`build` 编译 MDX 并将产物写到 `apps/docs/dist/`。构建后可用 `pnpm --filter dsh-invest-docs run audit` 检查页面元数据。需要复现部署检查时，从仓库根目录执行 `sh apps/docs/scripts/check-site.sh`。

单独构建默认使用项目路径 `/dsh-invest`。部署脚本设置 `DOCS_SITE=https://docs.dsh-invest.com` 和 `DOCS_BASE=/`。Docs 工作流在 `main` 上构建，写入 `CNAME`，保留已有的 `e2e/` 报告，再发布到 `docs` 分支。GitHub Pages 的发布来源为该分支的根目录。
