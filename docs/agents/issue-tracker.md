# Issue tracker: 本地 Markdown

本仓库不用 GitHub Issues 记工作项（`gh issue list` 为空，工作落 `docs/` 与 goal）。
spec 与 ticket 都是仓库里的文件。

## 约定

- 每个特性一个目录：`.scratch/<feature-slug>/`
- **spec（定稿）**：`docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`。这是进版本库的产物，
  与同目录既有的那几份同形；它同时是 `grill-me` / `grill-with-docs` 的收尾落点。
- **ticket**：`.scratch/<feature-slug>/issues/<NN>-<slug>.md`，从 `01` 按依赖顺序编号，
  一个 ticket 一个文件，永远不要合成一个 `tickets.md`。
- **状态**：每个文件顶部一行 `Status:`，取值见 `triage-labels.md`。
- **评论历史**：追加在文件末尾的 `## Comments` 下。
- `.scratch/` 是过程件，已 gitignore；`docs/superpowers/specs/` 进版本库。
- ⚠️ `.gitignore` 里的 `/docs/` 让**未跟踪**的文档默认被忽略（有意：本地草稿不入库）。
  新写的 spec 要进版本库，得 `git add -f docs/superpowers/specs/<file>`；
  `docs/architecture/` 下篇目同理。

## 技能说「发布到 issue tracker」时

- 发布 spec → 写 `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`，顶部写 `Status: ready-for-agent`
- 发布 ticket → 写 `.scratch/<feature>/issues/NN-<slug>.md`

## 技能说「取回对应的 ticket」时

按引用路径直接读文件。用户通常会给路径或编号。

## Wayfinding 操作

map 与子 ticket 全在 `.scratch/<effort>/` 下。

- **Map**：`.scratch/<effort>/map.md`
- **子 ticket**：`.scratch/<effort>/issues/NN-<slug>.md`；`Type:` 行记 `research` / `prototype` / `grilling` / `task`，`Status:` 行记 `claimed` / `resolved`
- **阻塞**：顶部 `Blocked by: NN, NN`；列出的文件全部 `resolved` 才算解阻
- **frontier**：扫 `.scratch/<effort>/issues/`，取未关闭、未被 block、未被 claim 的最小号
- **claim**：动工前先写 `Status: claimed`
- **resolve**：`## Answer` 下写答案，置 `Status: resolved`，再把「要点 + 链接」追加到 `map.md` 的 Decisions-so-far
