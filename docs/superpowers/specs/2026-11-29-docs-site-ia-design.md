# docs 站点信息架构：guide / develop / reference / internal

> 日期：2026-11-29 · 状态：待评审
> 读者：接手建站的人或 agent。本文只定结构与来源，不定视觉与工具细节。

---

## 0 · 一句话

给 `docs/` 建一个 Blume 站点，但**不是把 233 篇内部稿全量搬上去**：拆成
`guide`（散户/交易员）、`develop`（provider 开发者，人+agent）、`reference`（查表，生成）
三个发布集合，外加一个不发布的 `internal`（架构与 superpowers 过程稿）。

## 1 · 现状

- `docs/` 233 个 md、34 个 html（30 个自包含单文件、4 个多文件 demo）、32MB。
- md **0 个 frontmatter**、232 个有 H1、28 篇链到 `.html`。
- 内容以内部设计稿、mvp 计划、provider 设计为主；**没有面向用户的说明书**。
- `docs/superpowers/specs` 与 `plans` 共 169 篇，是这个仓库的决策与执行记录

## 2 · 两类读者

| 读者 | 要什么 | 现在有没有 |
|---|---|---|
| provider 开发者（人 + agent） | 扩展点契约、字段表、可照抄的接入步骤、失败码 | 散在 `docs/provider/*` 与 AGENTS.md |
| workbench 用户（散户、交易员） | 装什么、配什么、怎么下单、出错怎么办 | 没有 |

「人 + agent」不是修辞：agent 要的是稳定 URL、机器索引（`llms.txt` / `.md` 镜像）、
可复制的步骤与验收命令；人需要的是学习路径。两者共用同一份事实，不该写两遍

## 3 · 借鉴 DSH 的五条

1. **投影清单，不复制**：DSH 的 markdown 留在 `docs/` 各 tier，`website/docs.ts`
   用清单把 source 映射到 route / label / sidebar / section / order。
   本项目对应做法：一份 `site.manifest.ts`，生成 Blume 的文件夹 `meta.ts` 与 tabs，不手抄两份导航
2. **三集合**：`guide` / `develop` / `reference` 三条侧边栏，正好对应
   「用」「建」「查」
3. **one home per fact**：一条判据只有一个归属，别处只链接
4. **生成式 reference**：DSH 从源码生成 tool/config/persistence catalog；
   本项目生成 venue 清单、manifest 字段、action 清单、HTTP 路由
5. **门禁**：坏链、生成物是否最新、ts 片段可编译；Blume 有 `validate` / `audit`，补一条生成物 diff 检查

不抄：双语成对（成本高，先中文）、VitePress 工具链、预算数字

## 4 · 目标结构

```
/                         首页：两个入口（我是用户 / 我是开发者）
/guide/                   散户、交易员
  quickstart              安装 workbench、第一次打开
  data-sources            数据源与凭据
  charts                  看图、指标、画线
  watchlist
  asset
  trading                 下单、paper、风控
  schedule
  faq
/develop/                 provider 开发者（人 + agent）
  index                   扩展点总览
  provider/
    manifest              provideVenues 契约
    catalog-history
    lake
    snapshot-detail
    streams
    execution
  charts                  图表接缝
  pages                   页面 / tab 注入
  testing
  publishing              双通道发布
/reference/               查表，人 + agent 共用
  provider-manifest       字段表（从类型生成）
  venues                  venue id 清单（生成）
  actions                 动作清单（生成）
  config                  配置项
  http-routes             路由清单（生成）
/internal/                不发布、不进导航
  architecture
  superpowers             过程稿仪表盘（见 §6）
  decisions
```

Blume 落法：`guide` / `develop` / `reference` 三个顶层文件夹对应三个 tab；
`internal` 单独构建或只在本地 dev 出现，绝不进公开 sitemap 与搜索

## 5 · 内容来源映射

| 目标 | 来源 |
|---|---|
| `develop/*` | `docs/provider/*` 的设计稿、`docs/architecture/*`、根 `AGENTS.md` 的判据 |
| `reference/*` | 从 `packages/dsh-invest/src` 的类型与注册表生成 |
| `guide/*` | 新写；`docs/home/`、各 `mvp` 设计稿只作为行为依据 |
| `internal/*` | `docs/superpowers/*`、`docs/mvp*`、设计稿 html |

## 6 · superpowers 可视化

现成工具：`render-plans-to-html`（MIT，npm），吃任意 md 文件夹，产出单文件 HTML
仪表盘（侧边栏、`- [ ]` 状态统计、mermaid、搜索、暗色主题）。

```
npx --yes render-plans-to-html docs/superpowers/specs docs/superpowers/plans \
  --out public/internal/superpowers.html --theme dark
```

放在 `internal`，不进公开导航。若要长期化，做成 `npm run docs:plans` 的预构建步骤

## 7 · 待定

- 站点是否公开；不公开时 `internal` 能否与公开站同仓构建
- 是否需要英文（决定 now 不做双语）
- Blume 项目放仓库根还是独立 `site/`
- `guide` 首批写哪 5 页

## 8 · 验收

- 三个 tab 各自有侧边栏，首页两入口可达
- `reference` 的 5 张表全部由脚本生成，CI 能发现过期
- 任一 `develop` 页：人能顺着读，agent 能 `.md` 取原文
- `internal` 不出现在公开站的 sitemap、搜索与 `llms.txt`
