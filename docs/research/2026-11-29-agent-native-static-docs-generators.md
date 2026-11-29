# Agent 原生静态文档生成器调研

> 调研时间：2026-11-29。star 数、license、最近提交均为当日 GitHub API 快照。
> 口径：只采信一手 README / 官方文档 / LICENSE 文件；二手文章只用来发现候选，不用来下结论。

## 一句话结论

**严格满足「agent 直接写 HTML / React / Node 代码 → 产出静态文档站」的项目，目前没有 Docusaurus 量级的。**
这个品类真实存在，但整体处于 2025–2026 的极早期：最接近的 Rocket 只有 396 star 且是 public alpha；
其余「agent 写代码」的项目多在 0–30 star。真正成熟、能替代 Docusaurus 体验的 agent 原生方案，
内容格式仍然是 **Markdown / MDX**，只是把「agent 怎么参与」做成了 skills + 构建校验 + MCP 的一等公民。

换句话说：**「agent 原生」在 2026 年主要卖的是 agent 的接入方式，不是 agent 直接手写页面代码。**

---

## 1. 先把「agent 原生」拆成四个问题

「agent-native docs」这个说法已经被用滥了。判断一个项目是不是真的符合题意，看四件事：

| # | 问题 | 为什么关键 |
|---|---|---|
| 1 | **页面是什么**：HTML/TSX/JS 代码，还是 Markdown/MDX？ | 你说的「以 agent 直接生成 html 或 nodejs、react 代码为主导」，这一条是硬判据 |
| 2 | **谁在写**：agent 从零写页面，还是人写 agent 辅助？ | 决定作者权和工作流 |
| 3 | **agent 怎么接进来**：prompt / skill / MCP / 内置 LLM？ | 决定它是不是「原生」，还是事后加的 AI 按钮 |
| 4 | **产物是什么**：静态 HTML，还是必须跑一个服务？ | 你要的是静态文档生成器，不是 docs 平台 |

很多项目只满足第 3 条（给 agent 一个 MCP / llms.txt），却在第 1 条上是 Markdown、第 4 条上是 Next.js 服务。
这就是「agent 可读」和「agent 生成」的混淆。

---

## 2. 四类架构

- **A 类：代码即页面。** agent 写 `.html` / `.tsx` / `.js`，框架只提供 dev server、组件库、构建与静态导出、校验。
  最贴合你的描述，也最不成熟。
- **B 类：MDX 即页面。** agent 写 MDX（可以内嵌 React 组件），框架负责导航、搜索、主题、版本化、i18n。
  这是「Docusaurus 的 agent 化」，也是目前唯一有社区规模的一类。
- **C 类：内容生成。** agent 读代码库，产出 Markdown 文档，工具负责编排、校验、导出静态站。
  典型是 DeepWiki 一类。
- **D 类：面向 agent 的文档（消费侧）。** 文档给 agent 读（MCP / llms.txt / `.md` 路由），
  但生成侧仍是人写 Markdown。**这一类经常被误叫成 agent-native。**

---

## 3. 候选总表

star / license 为 2026-11-29 快照。

| 项目 | ★ | License | 栈 / 页面格式 | agent 接入 | 产物 | 类 |
|---|---:|---|---|---|---|---|
| [modernweb-dev/rocket](https://github.com/modernweb-dev/rocket) | 396 | MIT | Lit + Vite；`.rocket.md` / `.rocket.js` | 官方 starter prompt + 项目内 Agent Skill | 静态 HTML | A |
| [autonoco/open-pages](https://github.com/autonoco/open-pages) | 0 | MIT | Vite + React 19 / 纯 HTML；shadcn/ui | 文件式 skills + `AGENTS.md`（明确不用 MCP） | 静态文件夹 | A |
| [jianzhou0420/htmlkb](https://github.com/jianzhou0420/htmlkb) | 3 | MIT | 纯 HTML 即源文件；python3 零依赖 | 让 Claude 直接写/交叉链接 HTML | 静态 HTML | A |
| [AIGNE-io/doc-smith-skills](https://github.com/AIGNE-io/doc-smith-skills) | 9 | Apache-2.0 | 输出 HTML | slash command / Agent Skill | HTML 站，发布到 DocSmith Cloud | A（半开源） |
| [nsanta/pi-artifact-forger](https://github.com/nsanta/pi-artifact-forger) | 0 | Apache-2.0 | 单文件 HTML + 版本化设计契约 | Pi agent 子代理 + skill | 单文件 HTML | A（文档体裁） |
| [realraelrr/md-for-human](https://github.com/realraelrr/md-for-human) | 1 | MIT | 输入 Markdown，输出 HTML | 「agent output bridge」，带 manifest | 静态 HTML | A/B 之间 |
| [haydenbleasel/blume](https://github.com/haydenbleasel/blume) | 1857 | MIT | Astro + Vite；`.md` / `.mdx` | 随包发 `skills/`（`npx skills add`） | 静态 HTML | B |
| [remorses/holocron](https://github.com/remorses/holocron) | 819 | MIT | Vite 插件；MDX + `docs.json` | `npx skills add remorses/holocron` | `vite build` 产物 | B |
| [docmd-io/docmd](https://github.com/docmd-io/docmd) | 2579 | MIT | TypeScript；Markdown | MCP server + 独立 [docmd-skills](https://github.com/docmd-io/docmd-skills) | 静态 HTML + 搜索 + AI 产物 | B |
| [fuma-nama/fumadocs](https://github.com/fuma-nama/fumadocs) | 13734 | MIT | Next/Astro/Vite；MDX + React | 无随包 agent 资产，agent 直接写 MDX | 静态或 SSR | B |
| [he-yufeng/RepoWiki](https://github.com/he-yufeng/RepoWiki) | 313 | MIT | Python + LLM；Markdown | 内置 LLM 管线 + CLI | Markdown / JSON / HTML（docsify） | C |
| [luomsis/repowiki](https://github.com/luomsis/repowiki) | 36 | MIT | Python；Markdown + mermaid | 任意 agent CLI 驱动，工具本身零 LLM | 单文件 HTML + `llms.txt` | C |
| [AsyncFuncAI/deepwiki-open](https://github.com/AsyncFuncAI/deepwiki-open) | 18519 | MIT | Python + Next.js | 内置 LLM | Web 应用（Docker） | C |
| [DuvInc/duvlify](https://github.com/DuvInc/duvlify) | 28 | MIT | Astro；Markdown | MCP server + `.md` 孪生路由 | 静态 HTML | D |
| [Doxahq/doxa](https://github.com/Doxahq/doxa) | 5 | Apache-2.0 | Next.js；MDX | MCP 读写，人工审批 | 平台（可自托管） | D/平台 |

基线对照：Docusaurus 66,817★、Nextra 13,954★、VitePress 18,537★、Starlight 9,675★（均 MIT）。

---

## 4. 逐类深读

### 4.1 A 类：agent 直接写 HTML / React —— 最贴题，但最早期

#### Rocket：目前唯一「有社区验证」的 agent 建站方案

README 的自我定位是 *"a static-site metaframework for content sites and Web Component docs: HTML-first, zero JS by default, AI-friendly"*，
并把 **Start with AI** 放在官网首屏（[README](https://github.com/modernweb-dev/rocket#readme)）。

agent 工作流写得很直白：

> 1. Copy the Rocket prompt.
> 2. Paste it into Claude, Cursor, Codex, or another coding agent with a short Site Brief.
> 3. Let the agent create the files, run `npm run build`, and fix failures.
> 4. Keep the plain Markdown, JavaScript, CSS, and config files afterward.

这是关键：它不是「AI 生成文案」，而是 **agent 建出项目骨架、页面、布局、metadata、Netlify 配置，然后自己跑构建、自己修错**。
`rocket init` 还会生成一个可移除的 *project-local Rocket Agent Skill*。

- 优点：产物是纯静态 HTML；源码对 agent 可读；构建闭环能让 agent 自纠；MIT。
- 局限：明确标注 **public alpha**；页面是 Markdown + Lit Web Components，不是 React；
  内置搜索、版本化、i18n 这类站点能力没有在 README 里承诺；社区小（396★）。

#### open-pages：字面上最符合「agent 写 React/HTML」

> Your coding agent writes web pages as React components (or plain HTML), composing from the full shadcn/ui set...
> Export any page as a self-contained static folder and deploy it anywhere.

页面就是 `pages/<id>/index.tsx`（React 19）或 `pages/<id>/index.html`；
`open-pages export` 出静态目录；内置 61 个 shadcn/ui 组件、点击定位源码、评论以 `@page-comment` 标记回写源码。
skills 有 `create-page` / `page-authoring` / `apply-comments` / `create-theme` 等，走 `AGENTS.md`，**明确不用 MCP**。

但要看清：它是 **page framework**，不是 docs generator——没有侧边导航、搜索、版本化、i18n。
你要做文档站，得自己在它上面搭一层。0★、2026-08 创建、npm 0.13.0，属于「方向对、生态未起」。

#### htmlkb：最激进的一种赌注

> You organize and summarize; Claude writes & cross-links the HTML pages...
> because **the rendered HTML _is_ the source**, Claude can be your writer.

目录结构即导航，页面是纯 `.html`，唯一工具是几百行 Python 标准库，没有构建步骤。
优点是「十年后还能跑」，缺点是几乎没有站点能力，靠人维护结构。3★，更像一份宣言。

#### 半开源与窄场景

- **DocSmith**：`/doc-smith-create` 一条 slash command 分析代码库、生成 HTML 文档站、翻译、发布。
  但生成器本体不在这个仓库（`AIGNE-io/doc-smith` 404），开源的是 skills，发布目标是 DocSmith Cloud。
- **pi-artifact-forger**：把「文档」拆成单文件 HTML artifact（manual / spec / ADR / roadmap），
  用一份版本化设计契约保证一致。适合做「可交付的单篇 HTML」，不是多页文档站。
- **md-for-human**：agent 写 Markdown → 静态 HTML 阅读站，带 verify 和 handoff manifest。是 A/B 之间的桥。
- **agentic_html_doc**（[repo](https://github.com/george4data/agentic_html_doc)，0★）：不是生成器，
  是一套「HTML-first、agent 可读」的写作标准 + Agent Skill，v0.1 draft。

**A 类小结**：方向最对，但没有一个能同时给到「Docusaurus 的站点能力 + agent 直接写代码 + 生产可用」。
如果你现在就要落地，A 类是「自己拼」的路线：Rocket 或 open-pages 当底座，搜索/导航自己补。

### 4.2 B 类：agent 写 MDX / 组件 —— 目前唯一成熟的「Docusaurus 替代」

#### Blume：把 agent 做成产品的一等公民

- 定位：*"The open-source docs framework for humans and agents."*（[README](https://github.com/haydenbleasel/blume)）
- 零配置：丢一个 Markdown/MDX 文件夹进去，导航、搜索、主题、OG 图、SEO 全有；
  它在背后生成并驱动一个隐藏的 Astro 项目，`npx blume eject` 可以随时 eject 成独立 Astro 应用。
- agent：随包发 `skills/`，`npx skills add haydenbleasel/blume` 安装；核心 skill 教 agent 怎么 scaffold / 写 / 配；
  `blume-migrate` 专门把 Mintlify、**Docusaurus**、GitBook、MkDocs、ReadMe 的站点「交给 Claude Code 或 Codex」迁移。
- 面向 agent 的导出：`llms.txt` / `llms-full.txt`、任意 `.md` URL、JSON docs API、MCP server。
- 站点能力：i18n、versioning、Orama 本地搜索、OpenAPI/AsyncAPI/GraphQL 参考页、PDF/EPUB 导出。

这是本次调研里**最接近「Docusaurus 的替代品 + 真 agent 原生」**的一个：1857★、MIT、2026-06 创建，
官方文档覆盖 CLI、迁移、部署、References 与 MCP。代价是内容仍然是 MDX，不是裸 HTML/React。

#### Holocron：Mintlify 的开源平替，Vite 插件形态

- *"Mintlify drop-in replacement as a Vite plugin"*：MDX + `docs.json`，配置形状与 Mintlify 兼容，
  迁移按 README 说法约 2 分钟。
- agent：`npx -y skills add remorses/holocron -g -y`，给 Claude Code / Cursor / Windsurf 装工作流 skill。
- 导出：`.md` per page、`/llms.txt`、`/docs.zip`、`/.well-known/agent-skills/index.json`。
- 站点能力：Orama 本地搜索、暗色模式、OpenAPI 参考页、RSC（Spiceflow + Vite）。
- 819★、MIT（注意 GitHub 页面显示 NOASSERTION，但 [LICENSE](https://github.com/remorses/holocron/blob/main/LICENSE) 正文是 MIT）。

适合已经在用 Mintlify、想自托管又不改写作习惯的团队。

#### docmd：把「一份 Markdown 编译成所有产物」

- *"Documentation compiler for humans and machines."* 一次构建产出：静态站、离线搜索索引、
  `llms.txt` / `llms-full.txt`、Open Knowledge Format、sitemap/SEO、MCP 接口、AI 助手上下文。
- 静态 HTML + 极少量 vanilla JS + SPA 式导航；离线全文搜索、i18n、versioning、workspaces、OpenAPI 3.x。
- agent：`docmd mcp` 起 MCP；skills 在独立仓库 `docmd-io/docmd-skills`。
- 2579★、MIT、2025-05 创建——是这一类里创建最早、产物面最广的之一。

它更像「文档编译器」而不是「agent 写代码」，但如果你要的是 **Docusaurus 的静态站 + 面向 AI 的多产物**，
它是目前最完整的一条流水线。

#### Fumadocs / Docusaurus：基线，不是答案

Fumadocs（13,734★）是最大的 React 文档框架，Next/Astro/Vite 都能跑，agent 完全可以写 MDX + React 组件；
但它不随包提供 agent skills / MCP，也没有「agent 建站」的约定——**它是原材料，不是成品工作流**。
Docusaurus（66,817★）同理：MDX + React 本来就 agent 可写，缺的是 harness（AGENTS.md、skills、build gate、llms.txt）。

> 实操建议：如果你已经在 Docusaurus 上，**不一定要换框架**。加一份 `AGENTS.md`、几条 skills、
> 一个 `llms.txt` 生成步骤、把 `build` 当 agent 的自检门，收益可能大于迁移。
> 想换，Blume 的 `blume-migrate` 就是专门吃 Docusaurus 的。

### 4.3 C 类：agent 从代码库生成文档 —— 「生成内容」不是「生成站点」

- **RepoWiki**（313★）：开源版 DeepWiki。`repowiki scan . --site` 产出 GitHub Pages 可用的 docsify 站，
  也支持 Markdown / JSON / HTML 导出；内置 LLM 管线、增量重跑、PageRank 阅读路径。
- **luomsis/repowiki**（36★）：架构最值得看的一个——**agent 负责聪明，工具负责靠谱**。
  规划 / 原子认领 / 产出校验 / 自动修复 / 断点续跑全是确定性代码，零 API Key、零网络调用；
  任何「能跑 shell + 读写文件」的 agent 都能参与，支持并发。
  产物是约 5 MB 的自包含单文件 HTML（导航、搜索、mermaid、源码弹层），同时导出 `llms.txt`。
- **DeepWiki-Open**（18,519★）：这一类里 star 最高，但它是 Docker 起的 Web 应用，不是静态站点生成器。

C 类解决的是「文档从哪来」，不是「页面长什么样」。和你的问题相关，但不是同一个问题。

### 4.4 D 类：让 agent 读文档 —— 别和生成侧混淆

- **Duvlify**（28★）：Astro + Markdown，静态站 + MCP server + `.md` 孪生路由 + `llms.txt` + `Accept: text/markdown` 协商。
- **Doxa**（5★）：自称 *"The agent-native documentation platform"*，Doxabot 从代码写文档，
  agent 通过 MCP 读/改/预览/发布，人审批；内容仍是 MDX，形态是平台（可自托管），不是静态生成器。
- **agent-docs-spec**（69★）：让文档站对 agent 可发现的规范，属于标准而非工具。

这一类回答的是「agent 怎么消费文档」，**不是**「agent 怎么写文档」。市场上大量的「agent-native docs」
宣传落在这里。

---

## 5. 对照 Docusaurus 的能力矩阵

只填有 README/文档佐证的格子；`—` 表示未提供或未声明，`?` 表示我没找到一手依据。

| | 静态 HTML | 页面格式 | 内置搜索 | 版本化 | i18n | Agent 接入 | 面向 agent 导出 | License | ★ |
|---|---|---|---|---|---|---|---|---|---|
| Docusaurus | ✅ | MDX + React | 插件/Algolia | ✅ | ✅ | 无（自己加） | 无内置 | MIT | 66.8k |
| Blume | ✅ | MD/MDX | ✅ Orama | ✅ | ✅ | skills + migrate | llms.txt + MCP | MIT | 1.9k |
| Holocron | ✅（vite build） | MDX | ✅ Orama | ? | ? | skills | llms.txt + .md + zip | MIT | 819 |
| docmd | ✅ | Markdown | ✅ 离线全文 | ✅ | ✅ | MCP + skills | llms.txt + OKF + MCP | MIT | 2.6k |
| Fumadocs | ✅（Next/Astro） | MDX + React | ✅ | ? | ✅ | 无随包资产 | ? | MIT | 13.7k |
| Rocket | ✅ | .rocket.md / .js | — | — | ? | prompt + 项目内 skill | ? | MIT | 396 |
| open-pages | ✅ export | React 19 / HTML | — | — | — | 文件式 skills | — | MIT | 0 |
| htmlkb | ✅ | 纯 HTML | — | — | — | 直接写 HTML | — | MIT | 3 |
| RepoWiki | ✅（docsify） | 生成 Markdown | ? | — | 跟随仓库 | 内置 LLM | ? | MIT | 313 |

---

## 6. 选型建议（按你真正想要的东西）

1. **「我要 agent 从零把站点文件写出来，人只审」**
   → **Rocket**。唯一有社区验证的选项；接受 alpha，接受 Lit 而不是 React。
   想要 React/shadcn 的观感，用 **open-pages** 当前端底座，自己补导航和搜索。

2. **「我要 Docusaurus 级别的文档站，但 agent 是主要作者」**
   → **Blume**。零配置 + 随包 skills + 静态 Astro + MCP/llms.txt，是这一类里完成度最高的。
   Mintlify 用户 → **Holocron**；要「一份 Markdown 出所有 AI 产物」→ **docmd**；
   要最大 React 生态、愿意自己维护 Next 应用 → **Fumadocs**。

3. **「我要 agent 读仓库自动产出 wiki 并发布」**
   → **RepoWiki**（开箱即用）；在意 CI 门禁、并发、可复现 → **luomsis/repowiki** 的
   「确定性编排 + 任意 agent」架构值得直接借鉴。

4. **「我只要让 agent 能读懂我的文档」**
   → 不用换生成器。**Duvlify / docmd / Blume** 的 MCP + `llms.txt` 就是答案；
   或者给现有 Docusaurus 加 `llms.txt` 和 `.md` 路由。

5. **「我就是要 agent 直接生成单篇 HTML 交付物」**
   → **pi-artifact-forger** 的「版本化设计契约 + 单文件 HTML」是现在最完整的范式；
   或者 **DocSmith**（接受它的云发布）。

---

## 7. 风险与反向观点

1. **star 数在这个品类里几乎不代表成熟度。** 2026 年才起量的项目占多数；
   「agent 写代码」这一层全部 ≤400★，多数 <10★。按 star 选会选到 B 类，而不是你问的 A 类。
2. **「agent-native」已经通胀成「agent 可读」。** MCP / llms.txt 是消费侧能力，
   和「agent 写页面」是两条正交的轴。判断时先问：页面文件是谁写的？
3. **让 agent 每次重新发明站点能力，是最贵的做法。** 导航、搜索、版本化、i18n、SEO
   是 Docusaurus 存在的理由；B 类之所以成立，就是把这些固定下来，只让 agent 写内容。
   A 类的长期维护成本主要在「一致性」——所以才出现设计契约（pi-artifact-forger）、
   构建自纠（Rocket）、点击批注（open-pages）这三种补偿机制。
4. **生成代码需要可验证的闭环。** 没有 `build` / `lint` / 链接检查，agent 写出来的站点会静默烂掉。
   选型时把「agent 能不能自己跑构建并修错」当成硬指标。
5. **许可与边界要看清。** Holocron 的 GitHub license 字段是 NOASSERTION（LICENSE 正文是 MIT）；
   DocSmith 只开源 skills，生成与发布在云上；docmd 的 Cloud Relay 是可选托管，不是必需。

---

## 8. 方法与数据口径

- 候选发现：GitHub Search API（多组关键词 + topic）、官方文档站、少量二手文章仅用于发现。
- 事实核验：逐个拉取 `README.md` / `LICENSE` / `package.json` / 官方 docs 页面，引用处给链接。
- 快照时间：2026-11-29；star 数会变，结论里只把 star 当「相对热度」用。
- 未采信：任何无法回到仓库文件或官方文档的「某项目支持 X」说法。
