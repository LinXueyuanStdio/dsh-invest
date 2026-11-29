# AGENTS — apps/docs

给后续 agent 的写作与维护规则。仓库级约定见根目录 `AGENTS.md`。

## 三个 tab 的边界

- `content/guide/`：面向散户 / 交易员。只写「装什么、点什么、看到什么、出错怎么办」，不写内部实现、不贴 provider 代码。
- `content/develop/`：面向 provider 开发者（人 + coding agent）。必须能照着做：契约、字段、可复制命令、预期输出。每页保持五段：`## 目标` / `## 要改哪些文件` / `## 契约` / `## 失败与重试` / `## 验证`。
- `content/reference/`：契约表。**不要手改**，改 `scripts/gen-reference.mjs` 或它读的源码，然后重新生成。

`internal`（superpowers、mvp 设计稿）不在本站范围。

## 一条事实只有一个归属

同一个事实只在一页写全，别处链接过去。例如 `provideVenues` 的完整字段只在 `reference/provider-manifest`，`develop/provider/manifest` 只讲怎么用并链接过去。

不要从 `docs/` 迁移内容；`docs/` 是内部设计库，不参与站点构建。

## 写作

- 中文正文；代码、命令、配置、字段名用英文。
- 不写营销话术，不写「本文档将介绍……」这类前言，不写实现说明式注释。
- frontmatter 必须有 `title` / `description`；正文不要再用 H1 重复标题。
- 站内链接用相对路径（`../guide/quickstart`、`./data-sources`），不要写绝对 URL。
- 目录即路由；顺序用 `meta.ts` 的 `pages`，不要用数字前缀改 URL。
- 不配 i18n，不做英文路由。

## 改完必须跑

```bash
pnpm --filter dsh-invest-docs gen:reference
pnpm --filter dsh-invest-docs validate
pnpm --filter dsh-invest-docs build
```

改了 `content/reference/` 的生成逻辑或源码依赖时，再跑：

```bash
pnpm --filter dsh-invest-docs check:reference
```

`validate` 会抓坏链；`build` 会抓 MDX 语法。两者都过才算完。

## 不要动

- 不要动 `docs/`。
- 不要在 `apps/docs` 建第二份 lockfile；依赖只加 `blume`，版本精确。
- 不要手改 `content/reference/*.mdx`。
- 不要为了站点改根 `package.json`、`pnpm-workspace.yaml` 或 `check:all`。
