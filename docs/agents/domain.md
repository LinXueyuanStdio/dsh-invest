# Domain Docs

工程类技能探索代码库前，先按这里读本仓库的领域文档。

## 探索之前先读

- **`docs/architecture/README.md`**：篇目索引。
- **`docs/architecture/08-engineering.md`** 与**对应主题篇**：`AGENTS.md` 要求动手前必读。
  `D-xx` / `U-xx` 是跨篇锚点，裁定与待裁项就落在各自主题篇里。
- 与你即将改动的区域相关的 `D-xx`：用 grep 追锚点，链接形如
  `[D-17](./15-cache-and-architecture.md#d-17)`。
- **`docs/superpowers/specs/`**：维护者的本地设计文档，命名 `YYYY-MM-DD-<topic>-design.md`；
  不随公开仓库发布。

本仓库**没有** `GLOSSARY.md`，也不用 `docs/adr/`。**术语与裁定的真源是 `docs/architecture/`
的编号篇**。不要因为缺 `GLOSSARY.md` 就去建一份；要新记一条裁定，就在对应主题篇里追加
`D-xx` 并给它锚点。

## 用那里的词

现有的领域词（venue / provider / dataset / 席位 / 接缝 / 降级 / 回声校验…）在
`docs/architecture/` 里有定义。输出（spec、ticket、测试名、重构提案）用那里的词，
不要另造同义词。

## 与裁定冲突时

明确提出来，不要静默覆盖：

> _与 [D-17](../architecture/15-cache-and-architecture.md#d-17) 冲突（用户数据存文件而非 domain），但值得重开，因为…_
