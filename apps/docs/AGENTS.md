# AGENTS — apps/docs

给后续 agent 的写作与维护规则。仓库级约定见根目录 `AGENTS.md`。

## 内容是一层

所有页面直接放在 `content/` 下。左侧栏按读者任务分组，顺序在 `blume.config.ts` 的 `navigation.sidebar`。`index.mdx` 是首页，也是快速开始。保留现有单层网址，页面内可用 `Tabs` 切换桌面端与 Web 版等互斥路径。

内容只按读者分两类，不按目录分：

- 用户向：`index` / `workspace` / `data-sources` / `charts` / `watchlist` / `trading` / `automation` / `faq` / `privacy` / `compliance`。只写「装什么、点什么、看到什么、出错怎么办」。
- 开发者向：`extend` / `data-flow` / `provider-*` / `chart-provider` / `page-tabs` / `testing` / `publishing`。必须能照着做：契约、字段、可复制命令、预期输出；provider 页保持五段：`## 目标` / `## 要改哪些文件` / `## 契约` / `## 失败与重试` / `## 验证`。

`internal`（superpowers、mvp 设计稿）不在本站范围。

## 截图

`e2e/docs/` 每篇 md 一个截图 spec，编号与 `content/_screenshots/NN-slug.png` 对应；正文用 `./_screenshots/NN-slug.png` 引用。宽屏用基名，另外两档是 `--medium.png` / `--narrow.png`（图表、自选、策略），正文用 `<Columns cols={2}>` 并排展示。改页面文案时不要重命名编号；重拍跑：

```bash
DSH_E2E_PATH=e2e/docs pnpm run e2e:run
```

截图是文档资产，会提交；不要手改图片内容。生成页里的 `<Frame>` 由 `gen-reference.mjs` 注入，手改会被覆盖。

首页两篇（`index` / `page-tabs`）的截图依赖东财卡片，本机不可达时先跳过，等源恢复后重拍。

## 生成文件不要手改

`content/` 根目录的以下文件由 `scripts/gen-reference.mjs` 生成：

```text
packages.mdx
venues.mdx
provider-manifest-fields.mdx
actions.mdx
http-routes.mdx
config.mdx
```

改它们的唯一方式是改脚本或脚本读的源码，然后重新生成。

## 一条事实只有一个归属

同一个事实只在一页写全，别处链接过去。例如 `VenueManifest` 的完整字段只在 `provider-manifest-fields`，`provider-manifest` 只讲怎么用并链接过去。

不要从 `docs/` 迁移内容；`docs/` 是内部设计库，不参与站点构建。

## 写作

- 中文正文；代码、命令、配置、字段名用英文。
- 不写营销话术，不写「本文档将介绍……」这类前言，不写实现说明式注释。
- frontmatter 必须有 `title` / `description`；正文不要再用 H1 重复标题。
- 站内链接用相对路径（`./data-sources`、`./provider-manifest`），不要写绝对 URL。
- 保留单语言 `zh` 和 `hideDefaultLocalePrefix: true`。Blume 依赖这个设置选择中文分词、界面文案和分享卡片字体。页面直接发布在原路径，不加语言前缀。
- 不配 redirects；旧 URL 不做兼容跳转。

## Blume 组件和搜索

- 多步操作用 `Steps`，不同任务的入口用 `CardGroup`。对比字段与参数保留表格。只折叠可选细节，涉及实盘、凭据或数据丢失的风险在操作前用 `Callout` 明示。
- `Prompt` 正文默认隐藏。让读者在复制前看清用途和范围，操作示例设置 `actions={["copy"]}`。不要在提示词里放凭据、自动发单或未经确认的写操作。
- 多文件示例用 `CodeGroup` 并写清路径。自动类型表读取仓库内真实类型。Blume 2.3.2 的 Markdown 镜像会把 `AutoTypeTable` 原样输出，请用 `Visibility` 在网页展示表格，在 Agent 版本提供必要字段说明和源码链接。
- 读者常用的同义词放在页面的 `search.keywords`。调整 `search.boost` 后检查相关页面的排名。搜索框的推荐入口在 `search.popular`，配置内用根路径，由 Blume 加部署前缀。
- 改动涉及常见问题时，维护 `evals.yaml` 的问题、预期事实和来源页。模型评测按需运行，常规检查保持离线。详见 [README](./README.md)。

## 改完必须跑

```bash
pnpm --filter dsh-invest-docs gen:reference
pnpm --filter dsh-invest-docs check:screenshots
pnpm --filter dsh-invest-docs validate
pnpm --filter dsh-invest-docs build
node apps/docs/scripts/check-built.mjs
```

改了生成逻辑或源码依赖时，再跑：

```bash
pnpm --filter dsh-invest-docs check:reference
```

`validate` 检查坏链，`build` 编译 MDX。`check-built.mjs` 在产物上检查中文搜索、类型表和 Agent 文档。`check:screenshots` 核对 spec / 页面 / 图片三方对齐（每张基图恰好被一篇页面引用，不能有孤儿图或变体缺基图）。

`gen:reference` 会导入 provider 的 manifest；manifest 的运行期依赖（如 `dsh-invest-shared`）从各包的 `lib/` 解析。干净 checkout 先跑 `pnpm run build:all`。

## 不要动

- 不要动 `docs/`。
- 不要在 `apps/docs` 建第二份 lockfile；依赖只加 `blume`，版本精确。
- 不要手改生成文件。
- 不要为了站点改根 `package.json`、`pnpm-workspace.yaml` 或 `check:all`。
