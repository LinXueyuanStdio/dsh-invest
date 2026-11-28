# 首页卡片 id 规范（提案 v2）

Status: accepted / implementing（2026-11-28；完整插件名 + 核心自动拼接 + 碰撞切换）

## 1. 为什么需要

卡片 id 同时承担四种身份：

1. 布局行 id（落 `home.sqlite`，跨版本保留）；
2. 卡片组件席位 id（`dsh-invest-home.cards`）；
3. 卡片详情组件席位 id（`dsh-invest-home.card-details`）；
4. `home-card` 页面参数 / `data-card-id` / e2e 选择器。

它**不是** dataset id，也不是 scene id。但现有命名把三者混在一起：

- `tencent:global`：腾讯包提供 UI，数据来自 `sina:global`，场景是 `market:global`；
- `eastmoney:hot-stocks`：卡片 id 与 dataset id 完全相同；
- `dsh-invest-home:hot`：首页自己的卡，数据来自 `ths:hot-list`；
- `tencent:turnover`：前缀 `tencent` 不是包名 `dsh-invest-provider-tencent-finance`。

## 2. 现状审计

当前实际注册 18 张卡：

| 卡片 id | dataset | scene |
|---|---|---|
| `eastmoney:today` | `eastmoney:headlines` | — |
| `eastmoney:hot-stocks` | `eastmoney:hot-stocks` | — |
| `eastmoney:hot-sectors` | `eastmoney:hot-sectors` | — |
| `eastmoney:limit-up` | `eastmoney:limit-up` | — |
| `tencent:turnover` | `tencent:turnover` | — |
| `eastmoney:capital-flow` | `eastmoney:capital-flow` | — |
| `tencent:global` | `sina:global` | `market:global` |
| `eastmoney:ma` | `eastmoney:ma` | — |
| `eastmoney:calendar` | `eastmoney:calendar` | — |
| `eastmoney:data-center` | 无（静态入口） | — |
| `dsh-invest-home:hot` | `ths:hot-list` | — |
| `eastmoney:st-risk` | `eastmoney:st-risk` | — |
| `eastmoney:lockup` | `eastmoney:lockup` | — |
| `eastmoney:lhb` | `eastmoney:lhb` | — |
| `eastmoney:monitor` | `eastmoney:monitor` | — |
| `eastmoney:anomaly` | `eastmoney:anomaly` | — |
| `eastmoney:ipo-calendar` | `eastmoney:ipo-calendar` | — |
| `eastmoney:hot-rank` | `eastmoney:hot-rank` | — |

18 张里 14 张卡 id 与 dataset id 相等；这**不是契约**，只是历史写法。

## 3. 新规则

### 3.1 卡 id = 完整插件名 + 语义名，核心自动拼

插件只声明**语义名**（local）；宿主注册面从 `ctx.fiber.name` 取完整插件名：

```ts
cards.register(ctx, {
  local: 'global',
  name: { zh: '全球机会', en: 'Global opportunities' },
  dataset: { id: 'sina:global', scene: 'market:global' },
})
```

核心从 `ctx.fiber.name` 取**完整插件名**，拼成：

```text
dsh-invest-provider-tencent-finance:global
```

插件不传 `owner`、不拼冒号、不写包名前缀。`local` 是唯一由插件决定的 id 片段。

- 首端拼装只发生在宿主注册面；客户端组件注册走 `dsh-invest-home/card-id` 的
  `fullCardId(owner, local)`（owner 同样取 `ctx.fiber.name`），不手写全名。
- `ctx.fiber.name` 缺失时注册失败（`bad-card-owner`），不猜、不回退到 `local`。
- 完整插件名允许 npm 的 `@scope/name` 形状；namespace 只要求不含 `:`。
- 卡 id 仍然是一个字符串，布局、`data-card-id`、页面参数都用它。

### 3.2 local 语法

```text
local = [a-z][a-z0-9-]{0,47}
```

- 全小写 ASCII，kebab-case；不允许 `.`、`_`、`:`、空格、大写。
- 不写：
  - dataset / scene id（`sina-global`、`market-global`）；
  - 参数（`hot-stocks-limit-20`）；
  - 版本（`v2`、`2026`）；
  - 语言 / 环境 / 部署（`zh`、`prod`、`test`）；
  - 实现细节（`card`、`widget`、`panel`）。
- 变体是不同 local：`hot-stocks` / `hot-stocks-hk`；
  不要用同一 local + 参数表达两张卡。

### 3.3 namespace 的含义

- namespace 是**注册方插件的完整名称**，不是数据源，也不是品牌短名。
- 数据源看 `dataset` / `scene`；`dsh-invest-provider-tencent-finance:global`
  的数据来自 `sina:global` 是允许的。
- 前缀不可变；插件改名 = 新 namespace + 布局迁移，不静默复用。

## 4. 碰撞与切换

### 4.1 什么叫碰撞

卡 id（完整名）不会碰撞：不同插件前缀不同，同插件重复注册同 local 由注册表拒绝。

碰撞指**语义 local 相同**：多个插件都提供 `global` / `hot-stocks` 这类同名卡。
它们各自有合法 full id，但对用户是同一个槽位。

注册表按 `(board, local)` 分组：

```text
local = global
  variants:
    dsh-invest-provider-tencent-finance:global   (available)
    dsh-invest-provider-sina:global              (available)
```

### 4.2 布局只存 local + 选中的 variant

```ts
interface LayoutRow {
  readonly local: string;          // 语义槽位
  readonly selected?: string;      // 选中的 full card id
  readonly enabled: boolean;
  readonly span: 1 | 2;
}
```

- 默认布局每个 local 一行，不再因为多插件注册而多出多行。
- `selected` 缺席时按默认优先级解析：
  1. seed 声明的 `provider`（完整插件名）对应的 variant；
  2. 注册里 `default: true` 的唯一 variant；
  3. 其余按 `priority` 降序、插件名升序。
- 选中的 variant 被卸载：保留 `selected`，回退到第一个 available variant；
  重装后自动回到原选择。
- 所有 variant 都不可用：占位卡；有多个 variant 时仍显示切换按钮（可切到另一个占位）。
- `available` 仍是每个 variant 各自算（dataset/scene 在册）；
  菜单里可以标出 unavailable。

### 4.3 卡片右上角的切换按钮

- 只有 `variants.length > 1` 时出现。
- 位置：`CardFrame` header 右侧、状态点/拖拽把手之前；放一个
  `Button`（图标 + `aria-haspopup="menu"` + `aria-expanded`）。
- 菜单用宿主的 `Menu` / `MenuItemButton`
  （`@deepseek-ai/dsh-client-ui-primitives`），不自己写弹层：
  - `items`: 每个 variant 的 `{ id, label }`；
  - `selectedId`: 当前选中的 full id；
  - `align: 'end'`, `portal`；
  - `onSelect(id)` 调布局保存 `{ select: { local, id } }`；
  - `onClose` 收起。
- 菜单标签：优先注册里的 `ownerLabel`（`LocalizedText`），否则显示完整插件名；
  卡片标题相同的情况下，用 ownerLabel 区分。
- 无 `onSaveLayout`（只读布局）时不显示按钮，不提供死菜单。
- 切换是乐观更新 + 失败回滚（复用现有布局保存路径），成功后控制 dataset
  会把新选择推给所有页面。

### 4.4 视图与注册形状

```ts
interface HomeCardRegistration {
  readonly local: string;                  // 插件只声明这个
  readonly ownerLabel?: LocalizedText;     // 菜单显示名；缺省完整插件名
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  readonly source?: LocalizedText;
  readonly defaultOrder?: number;
  readonly defaultSpan?: 1 | 2;
  readonly dataset?: HomeCardDatasetRef;
  readonly target?: HomeCardTarget;
  readonly priority?: number;              // 同 local 的默认选择
  readonly default?: boolean;              // 同 local 只能一个
}

interface HomeCardVariant {
  readonly id: string;                     // full card id
  readonly owner: string;                  // full plugin name
  readonly ownerLabel: LocalizedText;
  readonly name: LocalizedText;
  readonly available: boolean;
}

interface HomeCardView extends HomeCardRegistration {
  readonly id: string;                     // 选中的 full id
  readonly variants: readonly HomeCardVariant[];
  // available / resolved / minIntervalMs 仍按选中 variant 算
}
```

Seed 也改成语义槽位：

```ts
interface HomeCardSeed {
  readonly local: string;                  // 不再写 plugin:local
  readonly provider?: string;              // 期望的完整插件名
  // name/description/defaultOrder/defaultSpan/dataset 不变
}
```

首页自己的卡（`dsh-invest-home:hot`）注册时传 home 的 `ctx`，local 仍为 `hot`。

## 5. 迁移

现有 18 张卡不手工改名，走一次性映射：

| 旧前缀 | 新 namespace |
|---|---|
| `eastmoney:` | `dsh-invest-provider-eastmoney:` |
| `tencent:` | `dsh-invest-provider-tencent-finance:` |
| `dsh-invest-home:` | `dsh-invest-home:`（已完整） |
| `viben:`（无卡） | `dsh-invest-provider-viben:` |

迁移动作：

1. 布局 DB：旧 row `{ id: 'eastmoney:hot-stocks' }` →
   `{ local: 'hot-stocks', selected: 'dsh-invest-provider-eastmoney:hot-stocks' }`；
   顺序、enabled、span 不变。
2. 卡片缓存键是 dataset，不迁移。
3. 页面栈参数 `cardId` 用新 full id；旧页面参数读到旧 id 时用映射表解析。
4. e2e 选择器改用 canonical full id；同时给卡加 `data-card-local`，
   测试也可以只断语义槽位。
5. 旧 id 作为**只读别名**保留一个版本周期：解析到新 full id，不再写入布局。

迁移必须可回滚：读旧行、写新行之前先备份 `home.sqlite`（现有 DB 迁移惯例）。

## 6. 校验

运行时：

- `local` 正则 + 长度；非法 `bad-card-local`。
- `ctx.fiber.name` 必须存在；缺失 `bad-card-owner`。
- 同 full id 重复注册抛错；同 local 允许多个 variant。
- `default: true` 同 local 最多一个；多个 `default` 注册失败。
- seed 的 `local` 也要合法；seed 与注册同 local 不冲突。

测试：

- local 语法正/反例（裸名、大写、`_`、`.`、`v2`、参数）。
- 完整插件名拼接（含 `@scope/name`）。
- 同 local 多 variant 的分组、默认选择、selected 卸载回退。
- 切换按钮只在 >1 时出现；菜单用宿主 `Menu`；选择后布局更新。
- 旧 id → 新 id 的布局迁移快照。
- e2e：核心卡存在；有碰撞时切一次并刷新后仍生效。

## 7. 已拍板

1. `@scope/name` 直接用 `@scope/name:local`，namespace 只禁止 `:`。
2. 同 local 的默认 variant：seed.provider → `default` → `priority` → 插件名升序。
3. 菜单标签：`ownerLabel` 优先，缺省完整包名。
4. 旧 id：**不留别名，直接迁移**。

## 8. 实现对应

- 宿主：`InvestHomeCardsService.register(ctx, card)`；`ctx.fiber.name` 缺失
  `bad-card-owner`，local 非法 `bad-card-local`。
- 客户端：`dsh-invest-home/card-id` 导出 `fullCardId` / `localOfCardId` /
  `migrateLegacyCardId`，provider client 只传 local。
- 布局：`LayoutRow { local, selected?, enabled, span }`；`home.sqlite` 旧行在
  `layout-db.read()` 里直接改写。
- UI：`CardFrame` 在 `variants.length > 1` 时渲染切换按钮，菜单用宿主 `Menu`；
  卡槽与卡框都带 `data-card-local`，`data-card-id` 是完整 id。
- e2e 用 `data-card-local` 定位槽位，详情页仍用完整 `data-card-id`。
