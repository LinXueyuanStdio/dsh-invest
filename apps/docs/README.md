# dsh-invest-docs

`dsh-invest` 的公开文档站，Blume + Astro 静态构建，产物推到 `docs` 分支由 GitHub Pages 发布。

## 本地命令

```bash
pnpm --filter dsh-invest-docs dev          # 热更新
pnpm --filter dsh-invest-docs build        # 构建到 apps/docs/dist
pnpm --filter dsh-invest-docs validate     # 站内链接、锚点、资源检查
pnpm --filter dsh-invest-docs audit        # 构建产物的 SEO / 健康检查
pnpm --filter dsh-invest-docs gen:reference
pnpm --filter dsh-invest-docs check:reference
```

`blume` 是唯一直接依赖，版本精确锁在 `2.2.7`。不要在这里建第二份 lockfile；workspace 根目录的 `pnpm-lock.yaml` 是唯一锁文件。

## 目录

```text
apps/docs/
  blume.config.ts        标题、三个 tab、redirects、deployment
  content/
    guide/               面向散户 / 交易员的任务文档；index.mdx 就是快速开始
    develop/             面向 provider 开发者的扩展点
    reference/           由脚本生成的契约表（不要手改）
    */meta.ts            分组标题与页面顺序
  scripts/gen-reference.mjs
  dist/                  构建产物（gitignore）
```

站点首页 `/` 重定向到 `/guide`，`/guide` 本身就是 guide 的第一篇（`content/guide/index.mdx`）；没有单独的首页或 guide 导航页。旧的 `/guide/quickstart` 也重定向到 `/guide`。

`content/reference/` 的六个 `.mdx` 全部由 `gen-reference.mjs` 生成，页首带生成标记。改这些页面要改脚本或源码，然后重新生成。

## 部署参数

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `DOCS_SITE` | `https://LinXueyuanStdio.github.io/dsh-invest` | canonical / sitemap / OG 的 origin；带 base 时会自动剥掉 |
| `DOCS_BASE` | `/dsh-invest` | 站点挂载路径；GitHub Pages 项目站需要它 |

仓库现有自定义域名 `linxueyuan.online`，所以 `.github/workflows/docs.yml` 在构建步骤显式设了 `DOCS_SITE: https://linxueyuan.online`；本地不设这个变量时仍用上面的默认值。

换自定义域名时设 `DOCS_BASE=/`，并在 `apps/docs/public/CNAME` 写域名。

## GitHub Pages

首次需要在仓库 **Settings → Pages** 做一次：

- Source: **Deploy from a branch**
- Branch: **`docs`** / **`(root)`**

`.github/workflows/docs.yml` 在 `main` 上构建，把 `apps/docs/dist` 推到 `docs` 分支。`enable_jekyll: false` 会写 `.nojekyll`，否则 `_astro/` 会被 Pages 忽略；`force_orphan: true` 让 `docs` 分支每次只有一个构建提交。

## reference 的生成与过期检查

```bash
pnpm --filter dsh-invest-docs gen:reference
pnpm --filter dsh-invest-docs check:reference
```

`check:reference` 先重新生成，再 `git diff --exit-code -- content/reference`；有一行差异就失败。CI 在构建前跑它，所以源改了但没重新生成会被拦下。

生成器从这些真源读：

| 页面 | 真源 |
| --- | --- |
| `venues.mdx` | `integrations/*/src/**/manifest.ts` 的 manifest 工厂 + `provideVenue(s)` 调用 |
| `provider-manifest.mdx` | `VenueManifest` 接口 |
| `actions.mdx` | `InvestAction` 对象字面量（含模板注册） |
| `http-routes.mdx` | `src/generated/http-route-index.ts` |
| `config.mdx` | `config.ts` 的 `Config` + `prefs.ts` 等常量 |

输出必须确定性：不写时间戳、不写 commit。源解析失败时非零退出并打印文件与原因。

## 加一页

1. 在对应目录新建 `.mdx`，frontmatter 写 `title` / `description`，正文不要再写 H1。
2. 把 slug 加进该目录 `meta.ts` 的 `pages`（顺序即侧栏顺序）。
3. 跑 `pnpm --filter dsh-invest-docs validate` 和 `build`。

新增 provider 页面时，别忘了在 `develop/provider/meta.ts` 里排序；新增 reference 页面要改生成器，不要手写。

## 待办

- 站点是单语中文，界面 chrome（搜索、翻页、复制按钮等）当前跟随 Blume 默认英文。Blume 的中文 UI 包挂在 `i18n` 配置下，而本站刻意不配 i18n 路由；等官方提供单语 UI 语言开关再接入。
