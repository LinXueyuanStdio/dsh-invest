# 首页卡片 id v2 迁移计划

Status: implemented（2026-11-28；代码与 e2e 已落地，05 详情故事仍有既有 flake）

目标：宿主用 `ctx.fiber.name` 自动拼完整插件名；插件只声明 `local`；布局存
`local + selected`；同 local 多 variant 用右上角宿主 `Menu` 切换；旧布局**直接迁移**，
不留旧 id 别名。

## 1. 契约

新增 `shared/card-id.ts`：

- `CARD_LOCAL` 正则 `[a-z][a-z0-9-]{0,47}`；
- `LocalCardId` / `FullCardId` 类型；
- `fullCardId(owner, local)`（只允许调用一次，owner 不含 `:`）；
- `legacyCardIdMap`：旧前缀 → 完整插件名
  - `eastmoney` → `dsh-invest-provider-eastmoney`
  - `tencent` → `dsh-invest-provider-tencent-finance`
  - `dsh-invest-home` → `dsh-invest-home`
- `migrateLegacyCardId(old)`：返回 `{ local, id }`；兼容新旧两种 row。

`shared/cards.ts`：

```ts
HomeCardDatasetRef     不变（上一轮已加 scene）
HomeCardRegistration   去掉 id；加 local / ownerLabel / priority / default
HomeCardSeed           去掉 id；加 local；provider 用完整插件名
HomeCardVariant        { id, owner, ownerLabel, name, available }
HomeCardView           { id: FullCardId, local, variants, ... }
HomeCardData           不变（上一轮已加 source/degraded）
LayoutRow              { local, selected?, enabled, span }
```

## 2. 宿主注册

`InvestHomeCardsService.register(ctx, card)`：

- `ctx.fiber.name` 缺失 → `bad-card-owner`；
- `local` 非法 → `bad-card-local`；
- 拼 `fullCardId(owner, local)` 入注册表；
- 同 full id 重复 → 抛错；同 local 多 owner → variant 组；
- `default: true` 同 local 最多一个。

`createHomeCardRegistry` 接收已解析 entry（owner/id），不再接受裸 id。

首页自己的卡：`apply` 里用 home 的 `ctx` 注册 `local: 'hot'`。

## 3. 布局

`LayoutRow` 改 `{ local, selected?, enabled, span }`。

`defaults(board)`：每个 local 一行；seed 顺序 + 新注册 local 追加。

`views(board, layout, datasets, scenes)`：

- 按 local 找 variant 组；
- `selected` 优先；否则 seed.provider → `default` → priority 降序 → owner 升序；
- 选中 variant 不可用时回退第一个 available；
- `HomeCardView.id` = 选中 full id，`available/resolved/minIntervalMs` 按选中算；
- `variants` 全量下发（含 unavailable）。

`HomeLayoutPatch`：

```ts
order?: readonly string[];                    // local 排列
cards?: Record<local, { enabled?; span?; selected? }>
```

`setLayout` 校验 local 在目录、selected 是已知 variant。

`layout-db`：

- `rowOf` 接受旧 `{ id }` 或新 `{ local, selected }`；
- 旧 row 用 `legacyCardIdMap` 直接迁移成新 row；
- 打开库时一次性 UPDATE 迁移过的行（不涨 revision），失败按库坏处理；
- 新写只写 local/selected/enabled/span。

## 4. 客户端

- `homeCardId(ctx, local)` helper（`dsh-invest-home/client/service` 导出），
  provider client 用它注册组件/详情；
- `HomeCardView.id` 仍是 full id，组件槽按 full id 对齐；
- `CardFrame`：
  - 只读 `card.variants.length > 1` 时显示切换按钮；
  - 按钮在 header 右侧、状态点前；
  - `Menu`（`@deepseek-ai/dsh-client-ui-primitives`）：
    `items = variants.map({ id, label: ownerLabel ?? owner })`，
    `selectedId = card.id`，`align='end'`，`portal`；
  - 选择 → `onSelectVariant(id)` → 容器调 `onSaveLayout({ cards: { [local]: { selected: id } } })`；
  - 无保存入口时隐藏按钮；
  - 卡槽加 `data-card-local`，`data-card-id` 保留 full id。
- `useCardData` 入参仍是 selected `resolved`/`dataset`，不需要知道 local。

## 5. Seed 与 provider 迁移

Seed 10 张改 local + 完整 provider：

- `today`、`hot-stocks`、`hot-sectors`、`limit-up`、`turnover`、`capital-flow`、
  `global`、`ma`、`calendar`、`data-center`；
- provider：
  - 东财卡 → `dsh-invest-provider-eastmoney`
  - 腾讯卡 → `dsh-invest-provider-tencent-finance`

Provider 注册：

- eastmoney 15 张：`cards.register(ctx, { local })`；
- tencent 2 张：`cards.register(ctx, { local })`；
- client 组件/详情：`homeCardId(ctx, local)`；
- 首页自有卡：`local: 'hot'`。

旧 id 映射由 `legacyCardIdMap` 处理；不再注册旧 id。

## 6. 测试

- `shared/card-id` 单测：local 正反例、owner 拼接、legacy 映射。
- host registry：
  - 同 local 多 variant 分组；
  - 默认选择优先级；
  - selected 卸载回退；
  - 写 local/selected；
  - 旧 row 迁移。
- client：
  - 切换按钮只在 >1 显示；
  - Menu 选择触发保存 patch；
  - 组件槽按 full id 对齐。
- seed/provider：卡片注册形状更新。
- e2e：
  - `slot()` 用 `data-card-local` 定位；
  - 03/02/05 的断言改 local；
  - 新增碰撞切换故事（可用测试注入两个 variant）。

## 7. 文档

- 提案改为 accepted/implemented；
- `docs/home/arch.html` 卡片契约更新：local、full id、variants、selected、Menu；
- `AGENTS.md` 首页段补一句。

## 8. 进度

- [x] 契约 + helper + 单测
- [x] host 注册 / 布局 / 迁移 + 单测
- [x] client 注册 / 切换 UI + 单测
- [x] seed / provider / home 卡迁移 + 单测
- [x] e2e 选择器迁移（01/02/03/05/06）
- [ ] 05 详情故事的既有 flake 单独收尾

## 9. 顺序与提交

1. 契约 + helper + 单测；
2. host 注册/布局/迁移 + 单测；
3. client 注册/切换 UI + 单测；
4. seed/provider/home 卡迁移 + 单测；
5. e2e + 文档；
6. 分步 commit，只 add 自己的文件。
