# Chart tabs：一个工作区多张图

> 日期：2026-10-21 · 状态：已实现（偏差见 §14）
> 读者：接手的 builder。凡是「这是谁定的」都标来源：**【用户】**= 提问方当场拍的；
> **【我的判】**= 我代拍的，可以在评审时否掉；**【实测】**= 我在仓库里核过的现况。

---

## 0 · 一句话

把 `.dsh-invest/chart.json`（一个工作区一张图）改成 `.dsh-invest/charts/{slug}/chart.json`
（一个工作区多张图），界面上用**标签页**切换。一份 `chart.json` = 一个 tab = 一个 Vela
`Workspace`；旧的 `chart.json` 被**迁移**成其中一张，不丢、不覆盖。

## 1 · 为什么

- **【用户】**动机不是「多开」，是「别弄丢自己的图」：朋友发来一份 `chart.json`，指标和
  画线很全，想在自己的面板里看它、参照着配自己的图，但自己那张必须保留。今天唯一的做法
  是手工替换 `.dsh-invest/chart.json`，而那正好覆盖掉自己那张 —— **实测**本仓库的
  `.dsh-invest/chart.json` 已有 3 个指标、1 条趋势线、350 次 revision。
- **【用户】**这份图将来来自云端：会做「探索布局」dialog，允许下载别人的 `chart.json`
  并**保持更新**；`chart.json` 里要记版本信息。
- **实测**现况是单文档：文档存储按工作区根缓存，文件路径写死一条
  `join(root, '.dsh-invest', 'chart.json')`（`packages/dsh-invest/src/index.ts:1149`，
  缓存与「懒建文件」的理由见 `:1138-1151`）；HTTP 只有 `GET|POST /chart`
  （`src/index.ts:394`、`:430`、分派 `:755`、路由清单 `:841-842`）；客户端把这两个路径
  写死在壳里（`src/client/shell.ts:270`、`:304`，契约 `:87-92`）。
- **实测**「保存布局 / 探索布局」今天是空转的：`workspace-menu.tsx:4` 逐字写着
  「没有云端,所以 "Publish" 落成"保存当前布局", "Explore" 明确为未实现」，而「已保存的
  布局」存在文档的 `extensions.customLayout` 里（`chart-page.tsx:294`、`:995`），与真正
  的「一张图」是两套东西。多 tab 落地后这套要退役 —— 否则界面上会有两个都叫「布局」的概念。

## 2 · 目标 / 非目标 / 反目标

### 目标（按交付顺序）

1. **磁盘**：`.dsh-invest/charts/{slug}/chart.json`（+ 同目录 `chart.json.bak`），
   `charts/index.json` 记「打开顺序 + 当前 tab」。
2. **迁移**：旧 `.dsh-invest/chart.json` 一次性搬进 `charts/`，旧文件不删（移到
   `.dsh-invest/legacy/`），迁移可重入、可崩。
3. **Wire**：`/charts`、`/charts/:slug`、`/charts/active` 取代 `/chart`；错误信封与
   `/chart` 同一套扁平 `{code,message}`；slug 是不可信输入，必须过白名单与目录围栏。
4. **界面**：标签栏（名称 + `标的 · 周期`、关闭 `×`、新建 `+`、布局菜单）、切换、改名、
   复制、删除（进回收站）、导入朋友的 `chart.json`（先确认再落地）。
5. **不串味**：任意时刻只有一张 Vela 活着；A 图的 Vela 状态、画线、指标绝不写进 B 图。
6. **版本底色**：`chart.json` 能记「来源 + 版本」，为云端更新留出字段与缝；v1 不发明云端协议。

### 非目标（v1 明确不做）

- **不做云端发布/下载**。「探索布局」保留入口但如实说「需要云端服务（未接入）」。
- **不做 tab 拖拽排序**。顺序 = 打开顺序，由索引维护（拖拽是纯增强，等有人要再做）。
- **不做两图并排**。「同时看两个标的」由 Vela 的多 cell 负责（`layout: '1' | '2h' | '4'…`），
  tab 管的是「不同的图」，不是「同一张图的分屏」。
- **不做每图独立设置**。`settings.json` 仍按工作区一份（数据源/代理是环境，不是图的属性）。
- **不做多机同步**。文件在本地，换机器要自己搬（云端那一步是后续项目）。
- **不做「刷新朋友的更新」的自动轮询**。更新永远是「用户点了才比对」。

### 反目标（出现就算失败）

- 导入了别人的图，导致自己的图被覆盖、消失或改名。
- 点 `×` 关 tab，顺手把文件删了。
- 坏文件被默认文档覆盖（`chart.json` 存储的四条纪律见
  `src/host/document/store.ts:1-18`，多图**不得**放松任何一条）。
- 切到 B 图之后，A 图的画线/布局被写进 B 图的 `chart.json`。
- 切 tab 丢掉尚未落盘的编辑（画线、Vela workspace 状态）。
- 目录里有 `../`、`/`、中文以外的怪字符的 slug 能读到 `charts/` 之外的文件。

## 3 · 数据模型

### 3.1 一份 `chart.json`（内容模型不变）

`ChartDocument` 仍然是 `src/shared/document.ts` 里那份：`schemaVersion: 1`、`revision`、
`symbol`、`timeframe`、`view`、`studies[]`、`drawings[]`、`reports[]`，外加 Vela 的
`workspace`（`WorkspaceState`）。**多 tab 不改文档 schema**，只加两个可选顶层字段
（未知字段本来就透传，见 `src/shared/document.ts` 文件头）：

```ts
/** 显示名。缺省时界面用 `${symbol} · ${timeframe}`。 */
name?: string;

/** 从哪来的。本地新建的图没有这个字段。 */
origin?: {
  kind: 'file' | 'cloud';
  /** 云端布局 id（kind: 'cloud' 时必填）。 */
  id?: string;
  /** 版本号：云端发布时打的，file 来源可用内容哈希。 */
  version?: string;
  author?: string;
  url?: string;
  /** 原始文件名，例如 `fabio-workspace-5m.json`。 */
  sourceName?: string;
  importedAt: number;
  /** 导入那一刻的 doc.revision —— 判「本地后来改过没有」的锚。 */
  appliedRevision: number;
  /**
   * 这份文件**自己**是从哪来的（朋友那次发布/导入的记录）。
   * 只在 file 导入时保存：`origin` 永远回答「我是从哪拿到这张图的」，
   * 而「他又是从哪拿到的」放这里，溯源链不断、又不打两次架。
   */
  upstream?: {
    kind: 'cloud';
    id?: string;
    version?: string;
    author?: string;
    url?: string;
  };
};
```

`shape.ts` 只校验这两个字段的**存在形态**（`name` 是字符串；`origin` 是对象且
`kind` 是枚举值），其余原样透传 —— 与「未知字段透传」同一条纪律。

### 3.2 三个概念必须分开

| 概念 | 存在哪 | 谁改 | 丢了会怎样 |
|---|---|---|---|
| **图**（chart） | `charts/{slug}/chart.json` | 用户编辑 | 数据丢失 —— 所以有 CAS、备份、坏文件不覆盖 |
| **打开集合** | `charts/index.json` 的 `open[]` | 开关 tab | 只是「哪些 tab 开着」，可重建 |
| **当前 tab** | 同一份的 `active` | 切换 | 只是「上次看的是哪张」，可重建 |

**【我的判】**索引是**可重建的投影**，所以它**不设 CAS**（last-write-wins，冲突时
`open` 取并集、`active` 取最后写入）。理由：两张浏览器窗口同时开关 tab，最坏结果是
「关掉的 tab 又出现了」，而给索引加 CAS 会把一个纯 UI 状态变成第二种「提交失败」，
让用户在一个无关紧要的写入上看到报错。**数据（chart.json）才有 CAS**，索引没有。

索引缺省或损坏时：`open = 全部图（按 mtime 倒序）`、`active = 第一张`，且**不写回**
（读不产生写；下一次用户动作才落盘）。这条是有意的 fail-open：索引坏掉不该让人看不见图。

### 3.3 slug 规则

- 形态：`^[a-z0-9][a-z0-9-]{0,63}$`，不以 `-` 结尾，不含 `.`。
- 来源：创建时由 `name`/`symbol`/`timeframe` 归一出 ASCII（`HYPERLIQUID.HOST:BTC` + `1h`
  → `hyperliquid-btc-1h`）；归一化后为空（纯中文名）→ `chart`，重名追加 `-2`、`-3`。
- **创建后不变**。改名只改 `chart.json.name`，不 `mv` 目录 —— `mv` 失败一次就是整张图
  消失，而「目录名」和「显示名」没有必须相等的理由。
- 服务端每次落盘前做围栏：`resolve(chartsRoot, slug)` 的父目录必须仍是 `chartsRoot`，
  且 slug 先过白名单正则。**两道都要**，正则挡不住符号链接。
- **保留名**：`active`、`index`、`.trash` 不分配给图 —— 前两个会和
  `PUT /charts/active`、`charts/index.json` 抢路由/抢目录，第三个是回收站。
  生成器遇到保留名按重名处理（追加 `-2`）。路由分派也必须**先判 `/charts/active`**
  再判 `/charts/:slug`，否则状态接口会被当成一张叫 active 的图。

### 3.4 磁盘布局
```
.dsh-invest/
  charts/
    index.json                 { schemaVersion: 1, open: [slug...], active: slug|null }
    {slug}/
      chart.json
      chart.json.bak
    .trash/{slug}-{ISO}/       ← 删除不是 rm -rf，是搬进这里（点开头的目录不参与列举）
  legacy/
    chart.json                 ← 迁移后的旧文件（只读化石，永不改）
    chart.json.bak
  settings.json  watchlist.json  trading/  ...   （其余不变）
```

### 3.5 从文件到 Vela workspace（「树形遍历」到底遍历什么）

一条固定的链子，界面与 host 都只认它：

```
charts/                    目录树：每个子目录 = 一张图
  {slug}/chart.json        → 解析成 ChartDocument（shape.ts 验形状）
    .workspace             → Vela WorkspaceState：原样交给 Vela 恢复
    .symbol/.timeframe/.studies/.drawings
                           → 没有 workspace 的旧文档（朋友的老文件、迁移前的文件）
                             用它当**种子**搭出第一版 workspace
```

- **tab 列表 = workspace 列表**：一个 tab 恰好一个 `VelaWorkspace`，一对一，不合并。
- **一张图内部的 `workspace.charts[]`（多 cell）不是 tab**：它是同一张图里的 1/2/4/8 宫格
  （`chart-page.tsx:675` 的 `initialLayout: '1'`，Vela 侧 `layout` 语义见
  `@luxalgo/vela/dist/workspace.d.ts` 的 `VelaWorkspaceOptions.layout`）。切 tab 换的是
  「哪张图」，切宫格换的是「同一张图里看几个标的」。
- 解析是**逐文件独立**的：某一张读不出来只让那一张 `broken`，不影响其它 tab（区分
  `not-implemented` 与 malformed 的既有规矩不变，见 `host/document/shape.ts` 文件头）。

## 4 · 迁移

触发点：**`ChartsStore` 的第一次取用**，不是某条 HTTP 路由。apply 期间仍然不碰磁盘
（与今天「第一次 `/chart` 请求才建目录与文件」同一条纪律，`src/index.ts:1138-1151`），
但「第一次取用」必须包含 **host 侧工具**：`backtest.run` 可以在没人打开过界面的工作区里
跑（`src/index.ts:1198`）。所以 `ensure()` 放在 store 里、路由与工具共用；挂在
`GET /charts` 上会让「agent 先跑一次回测」的工作区永远不迁移。

步骤（全部幂等）：

1. **判据是「旧文件在不在」，不是「`charts/` 在不在」**：旧 `.dsh-invest/chart.json` 存在，
   且目标 `charts/{slug}/chart.json` 不存在 → 迁移。这条判据让「崩在 `mkdir` 之后、复制
   之前」和「用户手建了一个空 `charts/`」都能自愈（下次仍然复制），也直接守住反目标里
   那条「旧图消失」。
2. 迁移动作：
   - 宽松解析出 `symbol`/`timeframe`（解析失败也不中止，slug 用 `chart`）；
   - 建 `charts/{slug}/`，**复制** `chart.json` 与 `chart.json.bak`（复制而不是移动：
     移动是单点失败，复制成功后才动原件）；
   - 把原件**移动**到 `.dsh-invest/legacy/`（连同 `.bak`）。为什么不原地留着：旧版本
     插件会继续往 `chart.json` 写，于是同一份数据有两个「活的」副本，用户升级回来会看到
     一张过时的图。移走之后，降级的表现是「回到默认图」，而不是「看到旧图并以为它是当前」。
3. 旧文件不存在、且 `charts/` 里一张图都没有：建一个默认图
   （`DEFAULT_CHART_DOCUMENT`），名字 `未命名工作区 1`。有图就不建 —— 删除最后一张图之后
   的「空态」是用户自己造的，不该被下一次请求悄悄撤销。
4. 写 `index.json`：`open: [slug]`、`active: slug`。响应里带 `migrated: { from, slug }`，
   界面提示一句「已把旧的 chart.json 迁移为「BTC 1h」」。

崩溃窗口逐个看一遍：复制前崩 → 旧文件还在，下次照旧；复制后、移动前崩 → 旧文件还在、
`charts/{slug}/chart.json` 也在了，下次判据第 1 条不成立 → 跳过（旧文件成多余化石，
无害）；移动后、写索引前崩 → 索引缺失 → 列表 fail-open（全部打开），**没有数据被销毁**。

## 5 · Wire API

信封：**扁平** `{ code, message }`（与 `/chart` 一致）。`sendError` 的路径分支
（`src/index.ts:656`）要把 `/charts` 与 `/charts/...` 加进去，否则同一个接口会随机吐两种信封。

| 方法 | 路径 | 请求 | 成功 | 失败 |
|---|---|---|---|---|
| GET | `/charts` | 会话头 | `{ charts: Summary[], open: string[], active: string \| null, migrated?: {from,slug} }` | 503 `not-implemented`（这个部署没接存储） |
| POST | `/charts` | `{ name?, document?, origin? }` | 201 `{ slug }` | 400 `bad-args`、409 `not-implemented`（文件比我们新）、413 `payload-too-large`、500 |
| GET | `/charts/:slug` | — | 200 `{ document, revision, source }` | 404 `unknown-chart`、500 |
| POST | `/charts/:slug` | `{ patch, baseRevision }` | 200 `{ revision }` | 400、404、409 `stale-revision`/`superseded`、500 |
| PUT | `/charts/:slug` | `{ document, baseRevision }` | 200 `{ revision }` | 400、404、409、500 —— 整份替换（导入更新用；先备份到 `.trash`） |
| PATCH | `/charts/:slug` | `{ name }` | 200 `{ name }` | 400、404 |
| DELETE | `/charts/:slug` | — | 200 `{ slug }` | 404 |
| PUT | `/charts/active` | `{ active, open }` | 200 `{ active, open }` | 400（active 不在 open 里）、404 |

`Summary`：

```ts
{ slug, name, symbol, timeframe, revision, updatedAt, source: 'file'|'backup'|'default', broken?: string }
```

- `broken` = 「这份文件读不出来」的可读原因（`not-implemented` 或 malformed）。
  **读不出来的图仍然要出现在列表里**：否则用户没法删它、也没法看见它，而且会以为它
  「自己消失了」。界面在 tab 上打个警告点，点开走现有的降级路径。
- `updatedAt` 取 `chart.json` 的 mtime（不往文档里写时间戳：读不该产生写）。
- 列表实现 = 扫 `charts/` 下每个子目录（点开头跳过）→ 每个目录一次 `load()`。
  N 张图 = N 次小文件读，本地盘可接受；**不要**为它加缓存层（缓存会引入「列表与文件不一致」
  这一类新 bug，而它正是 D-17 否决 cache 的理由）。

`GET/POST /chart` **退役**，不保留别名：两份入口会带来「哪一张才是 /chart」的第二种真相，
而唯一的消费者（本仓库的客户端）在同一次改动里切过去。`scripts/verify.mjs:230-232` 的路由
断言与 `tests/client/shell.spec.tsx` 的 URL 断言一起改。

## 6 · Host 结构

新增 `src/host/charts/`：

- `slug.ts`：白名单、归一化、去重、目录围栏（纯函数，单测的主战场）。
- `index-store.ts`：`index.json` 的读/写（原子写复用 `document/store.ts` 的
  `临时文件 → fsync → rename` 写法；损坏 → 返回「没有索引」而不是抛错）。
- `store.ts`：`createChartsStore({ root })` —— `list()`、`create()`、`rename()`、
  `remove()`、`documentStore(slug)`、`setActive()`、迁移。内部的 `DocumentStore` 仍按
  `chart.json` 的绝对路径缓存（`Map<string, DocumentStore>`），这样同一份文件上的内存文档、
  队列与 CAS 落在同一个实例上 —— 与今天 `documentsByRoot` 的理由逐字相同
  （`src/index.ts:1142-1151`）。
- `src/index.ts` 只改接线：`documentsByRoot` → `chartsByRoot`；`InvestHandlerExtras.documents`
  → `charts`；`backtestFor(root)` 拿到的 `documents` 改成「按 slug 现取」。

**回测**（`src/host/backtest/index.ts:719`、`:813`）：`backtest.run` 现在把报告追加进
「那张 `chart.json`」。多图之后它必须明确目标：

- 参数加可选 `chart: slug`；
- 缺省 = 先 `ensure()`（见过旧文件就迁移），再 `index.active`，再第一张；
- **不做**「猜用户在看哪张」（host 不知道客户端 tab）；返回结果里带上实际写入的 slug，
  让调用方看得见报告落在哪；
- 目标 slug 不存在 → `bad-args`，不隐式新建。

## 7 · Client 结构

```
ChartTabsPage（新，登记为路径 'chart'）
├─ ChartsTabStrip    标签条：菜单按钮 / tab 列表 / + / 与底部状态线
├─ ChartsMenu        已打开的标签页（可搜索）/ 新建布局 / 复制当前布局 / 我的全部布局 / 探索布局
├─ ImportChartDialog 选文件或拖放 → 解析 → 确认（脚本指标数、画线数、来源）
├─ AllChartsDialog   「我的全部布局」：列出全部图（含 broken 标记）、打开/重命名/删除
└─ ChartPage key={slug} slug={slug} t locale     ← 现有组件，只多一个 slug 入参
```

页面入参只有 `{ t, locale }`（`src/client/components/invest-tab.tsx:182`），所以 slug 由
`ChartTabsPage` 自己持有，不经过路由。

客户端 API：

- `shell.charts`：`list/create/read/commit/replace/rename/remove/import/setActive`。
- `shell.documents` 改成 `shell.documentsFor(slug): DocumentsClient` —— 形状不变
  （`src/client/shell.ts:87-92`），`ChartPage` 内部所有 `documents.*` 调用因此逐字不动；
  变的是 URL 前缀与 slug。
- **每个 slug 一个 Vela 存储适配器**（`chart-page.tsx:463`）：适配器是闭包，天然按 slug
  隔离。⚠️ 但 Vela 自己的持久化键是常量 `'dsh-invest-workspace'`
  （`src/client/chart/vela-controller.ts:494`）—— 传了 `storage` 时键只被适配器忽略，
  所以今天安全；**这一条必须有测试钉住**（两个适配器各自只读自己那份文档），否则将来有人
  把 `storage` 去掉，Vela 会用 `localStorage` 的单键把两张图串成一张。

### 7.1 一次只活一张 Vela

切 tab = `flush` → `destroy` → 建下一张，**不**把所有 tab 都挂着（display:none）：
每张图有自己的 WebGL 上下文与每格一个脚本 worker，三张图就是三倍；而 Vela 的
ResizeObserver 在 0×0 容器里的行为不在我们的契约里。

`flush` 的语义：等两件事落盘 —— 画线同步（`createDrawingSync` 的 `flush()`）与 Vela
workspace 写入队列（`chart-page.tsx:447-470` 的 `queueWorkspaceWrite`）。上限沿用现有的
1 秒（`chart-page.tsx:120` 的 `FLUSH_TIMEOUT_MS` 理由逐字适用）；超时**不阻止切换**，
但要显示一条可读的失败说明（「切换前保存超时，刚才的改动可能没落盘」）—— 沉默地丢编辑
是最坏的一种失败。

实现取巧：`ChartTabsPage` 持一个 `flushRef`，`ChartPage` 在 `onReady` 时把 flush 交上来。
切换按钮：`await flushRef.current?.()` → `setActive(slug)` → 旧组件卸载（卸载路径自己还会
再 flush 一次，幂等）。

### 7.2 标签条的交互细则

| 动作 | 行为 | 数据后果 |
|---|---|---|
| `+` / 新建布局 | `POST /charts`（默认文档、名字「未命名工作区 N」）→ 追加进 open、设 active、切过去 | 新目录 |
| 点 tab | flush 后切换；active 写索引 | 只改索引 |
| `×` / 中键 | 从 open 移除；若是 active 则激活右邻居（没有则左） | **不删文件** |
| 双击标题 | 内联输入，Enter 提交 `PATCH {name}`，Esc 取消 | 只改 name |
| 菜单「复制当前布局」 | `POST /charts { document }`（当前文档深拷贝、名字加「副本」） | 新目录 |
| 菜单「删除」 | 确认框（写明「文件会移到 `.dsh-invest/charts/.trash`」）；**先 flush 并卸载当前 Vela，再 `DELETE`**，最后切到邻居 | 搬进回收站 |
| 菜单「我的全部布局」 | 列出全部图；打开 = 加进 open；重命名；删除 | 索引 / 回收站 |
| 菜单「导入 chart.json」 | 见 §7.3 | 新目录 |
| 菜单「探索布局」 | 如实说「需要云端服务（未接入）」 | 无 |
| 窄栏 | tab 只显示名字（隐藏 `标的 · 周期`）、横向滚动、改名走菜单 | 无 |

`标的 · 周期` 来自列表摘要，切换后由 `ChartPage` 的 `onActiveCellChange` 继续上报
（多 cell 图里换格也会改这条 meta，与截图里的行为一致）。

### 7.2.1 视觉目标（`docs/openchart/charts.png`）

参考图是这张界面要长成的样子，逐项对：

| 元素 | 参考图 | 我们怎么做 |
|---|---|---|
| 最左的触发器 | 一个「工作区」图标按钮 + chevron，点开菜单 | 同形：`.dsh-invest-chart-tabs-menu`，`aria-label` 用 `chartTabs.menu` |
| tab | 头像 + 名字（截断）+ `×`；当前 tab 有更亮的底、圆角，像一张凸起的卡片 | 同形；当前 tab `aria-selected="true"` + `data-active`，底色用 `--dsh-color-surface-raised` 一类已声明令牌 |
| tab 头像 | 币种圆形徽标（₿） | **不伪造交易所 logo**：`.dsh-invest-chart-tab-avatar` 里放 ticker 首字母，底色由 symbol 哈希到 6 个自声明色的一个（确定性：同一标的每次同色） |
| tab 右侧 `+` | 竖线分隔后一个 `+` | 同形：`.dsh-invest-chart-tabs-new` |
| 菜单 | 宽约 520、搜索框（占位「搜索布局」）+ 右侧一个 `.` 快捷键提示；「已打开的标签页」标题；每行头像 + 名字 + `标的 · 周期`，当前行高亮；再往下：新建布局 / 发布当前工作区 / 我的全部布局（右侧两个小按钮）/ 探索布局（右侧 chevron） | 同形；「发布当前工作区」按 §8 落成**复制当前布局**，其余文案照参考图，那个 `. ` 提示**不抄**：我们没有快捷键，画一个按不动的提示就是在骗人 |
| 顶部细分隔线 | tab 条下方一条 1px 线 | 同形，颜色用已声明的边框令牌 |

不做的事（参考图里有、我们不抄）：币种 logo、发布/探索的云端动作（未接入）、`T` 与上传小按钮
背后的云端语义。**界面不能显示一个按不动的假入口** —— 探索布局点了要如实说需要云端服务。

### 7.3 导入（v1 的「别人的图」）

1. 用户选文件（`<input type=file accept=".json">`）或把文件拖到标签条上。**只拿文件内容**，
   不做「粘贴一个服务器路径让 host 去读」—— 那等于给页面一个任意文件读取口。
   大小在选文件时就先拦：现有请求体上限是 1 MB（`src/index.ts:222` 的
   `MAX_BODY_BYTES`，超了回 413 `payload-too-large`）。朋友的图带着整份 workspace 状态
   很容易逼近这个量级，所以**先在客户端给一句「文件太大（>1 MB）」**，而不是让他等一次
   失败的 POST。上限要不要为导入单独放松，是 builder 的决定（放松就得同时决定是否分块）。
2. 客户端 `JSON.parse` → 失败就地报错（不进请求）。
3. 确认框：显示 `name`、`symbol · timeframe`、**脚本指标 N 个**、画线 M 条、来源（`origin`
   的作者/版本，若有），并明说「导入后这些脚本指标会在浏览器内的脚本引擎里运行」。
   这一句不是免责声明，是真实行为：Vela 恢复 `studies` 就会跑脚本。
4. `POST /charts { document, origin: { kind:'file', sourceName, importedAt, appliedRevision: 0 } }`；
   host 用 `parseDocument` 验形状：
   - malformed → 400，**不建目录**；
   - `not-implemented`（比我们新的 schema）→ 409，**不建目录**（一份读不懂的图不该变成
     一张每次打开都降级的图）。
5. 成功 → 打开成新 tab、设 active。`origin.appliedRevision` 由 host 在建好文件后回填为
   第一个真实 revision。

**再次导入同一个人更新过的文件**（【用户】明确要这个）：v1 按「新开一张」处理（最安全，
不会覆盖）。云端接入后再做「比对版本 → 提示更新」：见 §8。界面上给一条引导：「想替换
已有的图？用『我的全部布局』里的更新」（该入口在云端版才出现）。

## 8 · 云端与版本（字段现在有，服务以后再接）

**【用户】**：会做探索布局 dialog，允许下载 `chart.json` 并保持更新；`chart.json` 里记版本。

v1 只钉四件事，不发明协议：

1. **字段**：§3.1 的 `origin`（`kind/id/version/author/url/sourceName/importedAt/appliedRevision`）。
2. **不变量**：更新**永不静默覆盖**本地改动。允许自动套用的唯一情形是
   `doc.revision === origin.appliedRevision`（导入后用户没动过）；否则必须显式点
   「覆盖」并在覆盖前把旧文件搬进 `.trash`。
   ⚠️ 这条锚点必须把**我们自己**的写入排除在外：导入的老文档没有 `workspace`，一打开
   就会把 Vela 状态写回（`chart-page.tsx:811-827`），revision +1。因此**种子升级完成后由
   host 把 `appliedRevision` 追平到新 revision**（同一次 PUT 里带上新的 origin）。否则
   「刚导入、还没碰」的图会立刻被判成「本地改过」，更新功能恰恰在最常见的那批文件上永远
   不可用。判据最终写成：**本地改动 = `revision > origin.appliedRevision`，种子升级不算**。

   导入时若文件自带 `origin`：本次导入写 `kind: 'file'`，文件里那份原样挪进
   `origin.upstream`；确认框显示两行（来源：作者/版本；经由：文件名 + 时间）。
3. **缝**：新增 host 模块 `src/host/cloud/`，只定义接口
   `{ versions(ids): Promise<{id,version,updatedAt}[]>, fetch(id): Promise<ChartDocument> }`。
   没注册时 `/charts/explore` 回 503 `not-implemented`，菜单项显示「需要云端服务（未接入）」。
   **不写假数据、不装成能用**（这正是 `workspace-menu.tsx:4` 那条纪律的延续）。
4. **诚实边界**：v1 的「发布当前工作区」= **复制为新布局**（本地）。等云端接上，发布才是
   发布；在那之前把「复制」叫成「发布」是在骗人。

## 9 · 失败面

| 状态 | 界面 | 数据后果 |
|---|---|---|
| 列表请求失败 | 标签条区域一句可重试说明 + 重试按钮；图表区同一句（不画图） | 无。**不**用默认文档顶替：画错一张图比画不出来更坏 |
| 列表为空（首次） | host 已建默认图，正常画出；万一仍为空 → 空态 + 「新建布局」 | 新建一张 |
| 某张图 `broken` | tab 上警告点；点开后沿用今天的降级（默认文档 + 状态行说明），提交被 store 拒（`not-implemented`）或在备份坏字节后写（malformed，`store.ts:1-18`） | 坏文件永不覆盖 |
| `index.json` 坏/缺 | open = 全部、active = 第一张；不写回 | 只影响 tab 排布 |
| 切换时 flush 超时 | 一条可读提示，切换照常完成 | 改动可能没落盘（明说） |
| 删除当前唯一一张图 | 确认后允许；进入空态（**不**自动新建：静默新建会让人以为删除失败） | 文件进 `.trash` |
| 两个窗口同改一份图 | POST 撞 `stale-revision` → 现成的重读重试（`chart-page.tsx:447-456` 已有一次重试） | 无静默覆盖 |
| slug 非法/不存在 | 404 `unknown-chart`（不回落到「随便挑一张」） | 无 |

## 10 · 测试计划（按层分工，见 AGENTS「三条验证链的分工」）

- **host（vitest）**：`tests/host/charts/`
  - slug：白名单、归一化、中文名、重名、`..`/`/`/符号链接围栏；
  - 迁移：三种起点（只有旧文件 / 只有 charts / 都没有）、可重入、复制后移动、崩在中间；
  - 列表：broken 也出现、mtime 排序、点目录跳过、空 `charts/` 建默认图；
  - 删除：进 `.trash` 且从索引移除；
  - `PUT` 整份替换的 CAS 与备份。
- **路由**：`tests/host/handler.spec.ts` 扩：`/charts*` 的 400/404/405/413/503，
  **扁平信封**，方法门，epoch 门沿用 `/chart` 的。
- **客户端**：`tests/client/charts/`
  - 标签条渲染、切换（断言 `flush` 先于切换）、`×` **不发 DELETE**、改名、删除确认、
    导入确认里脚本指标计数正确、broken tab、列表失败的可重试说明、空态；
  - 两个 slug 的 Vela 存储适配器互不串味（§7 那条警告）。
- **壳**：`tests/client/shell.spec.tsx` 的 URL 断言改成 `/dsh-invest/charts/{slug}`（含
  `encodeURIComponent`）。
- **构建/产物**：`scripts/verify.mjs` 的路由清单断言；`styles.spec.ts` 命名空间 +
  类名覆盖（新增 `.dsh-invest-chart-tabs*`、`.dsh-invest-chart-tab*`）；i18n 两份字典的
  奇偶性由类型强制（新增 key 时英文那份会编译报错）。
- **e2e（真实 DSH 点击 + 截图）**：`e2e/charts/`，浏览器里新建 → 切回 → 改名 → 关掉再打开 →
  导入一份 fixture `chart.json` → 删除 → 刷新；文件层面用 `DSH_E2E_WORKSPACE` 读
  `.dsh-invest/charts/{slug}/chart.json` 与 `.trash/` 断言「关 tab 不删文件、删除真的进回收站」。
  截图存到 Playwright 的 `testInfo.outputPath`，并在 `e2e/charts/README.md` 的用户故事表里点名。

## 11 · i18n / 样式 / 文档

- 新 key（中文/英文各一份）：`chartTabs.new`、`chartTabs.close`、`chartTabs.rename`、
  `chartTabs.duplicate`、`chartTabs.delete`、`chartTabs.deleteConfirm`、`chartTabs.import`、
  `chartTabs.importConfirm`、`chartTabs.all`、`chartTabs.empty`、`chartTabs.listFailed`、
  `chartTabs.flushTimeout`、`chartTabs.broken`、`chartTabs.migrated`、`chartTabs.exploreCloud`。
  退役：`workspace.*` 里只服务「已保存布局」的那几条。
- 样式一律容器查询（面板宽度随侧栏变，视口不变）。窄到放不下 meta 时只有名字。
- 文档更新：`AGENTS.md` 的「布局(核心包内)」加 `src/host/charts/` 与
  `src/client/components/chart-tabs*`，并把「界面目前会发两类请求」那段的 `/chart` 改成
  `/charts`；`docs/architecture/` 里没有写 `chart.json` 路径的地方就不动。
  `docs/mvp/` 是生成物（`docs/mvp/specs/*.json`），要改得重跑生成器，**不在本次范围**。

## 12 · 我的判断（评审时可逐条否）

1. **索引不设 CAS**，last-write-wins（§3.2）。
2. **删除进 `.trash`** 而不是直接删；不做自动清理（回收站很小，自动删是不可逆的猜）。
3. **退役 `/chart`**，不留别名（§5）。
4. **只退役「文档内的已保存布局」，Vela 的网格布局全部保留。** 留：`LayoutDialog`、
   `chart/layout-presets.ts`、`OPEN_LAYOUT_EVENT`、`workspace.layout` 的 1/2/4/8 宫格。
   退役：`extensions.customLayout` 的**写入**（保持可读）、`chart-page.tsx:294`/`:995` 的
   `savedWorkspaces` 一整套、`WorkspaceMenu` 的保存/全部/重命名/删除 props（组件改成
   `ChartsMenu`，数据源从「保存的布局」换成「打开 / 全部图」）。删错会连带删掉 2×2 宫格 ——
   这条单独写出来就是为了让人别一把梭。
5. **迁移把旧文件移到 `legacy/`** 而不是原地留着（§4）。
6. **slug 创建后不变**，改名只改 `name`（§3.3）。
7. **新建图用默认文档**（BTCUSDT 60m），不继承当前图 —— 新建的意思是一张空白的图，
   想复制请用「复制当前布局」。
8. **`charts/` 只平铺一层**（不嵌套子目录）：slug 一旦变成路径，排序、重名、围栏全都要
   重写，而现在没有任何需求要它。
9. **关闭 tab ≠ 删除图**（§7.2）；删除只在「我的全部布局」与右键菜单里。
10. **迁移由 store 的 `ensure()` 触发**（路由与 host 工具共用），不挂在某条 HTTP 路由上（§4）。
11. **迁移判据是「旧文件在 + 目标缺失」**，不是「`charts/` 存在」；这样崩在中间与手建空目录
    都能自愈（§4）。
12. **导入保留溯源链**（本次导入写 `origin`，文件原有的挪进 `origin.upstream`），并在
    种子升级后把 `appliedRevision` 追平 —— 「刚导入没碰过」必须仍然算「没动过」（§8）。

## 13 · 留给 builder 的决定

- `.trash` 的保留策略（不清理 / 保留 N 天 / 保留最近 N 份）—— 我倾向不清理。
- 「我的全部布局」的排序（名字 / 最近更新 / 打开顺序）—— 我倾向最近更新倒序。
- 复制布局时名字后缀的文案（「副本」/「copy」/`(2)`）。
- `index.json` 的原子写要不要复制 `document/store.ts` 的 `.bak` 链 —— 我倾向不要
  （可重建的数据不值得两条备份纪律），但要在代码里写清这个不对称。
- 迁移提示的落点（状态行 / toast / 一次性横幅）。
- 分几个 PR：建议 ① host（charts + 迁移 + 路由 + 测试）② client（标签条 + 切 slug +
  退役 `/chart`）③ 导入与回收站 ④ 版本字段与 Explore 空态。


## 14 · 实现时的偏差（只写真发生了的）

1. **`/chart` 没有退役，而是变成「当前那张图」的长期别名**（原 §5 说删）。
   它解析 `index.active`（没有就第一张），与 `/charts/{slug}` 共用同一段
   `serveDocument`/`commitDocument`；404 清单里标了 `deprecated`。
   代价：多一个入口要维护；收益：跨任务的每个提交都还能单独验证。
2. **新建的图不写默认 `name`**（原计划写「未命名工作区 N」）。名字是要落盘的**用户
   数据**，写死中文等于给英文用户塞中文；摘要回退到 `symbol`。两张新图的 tab 会同名，
   改名即可。
3. **`DocumentStore` 增了 `replace`**（整份替换），放在文档存储里而不是 charts 层 ——
   临时文件 → fsync → rename、提交前复核、`not-implemented` 直拒这套纪律只该有一份。
4. **视觉参考图里的 `. ` 快捷键提示、币种 logo、发布/探索的云端动作都没有抄**：
   我们没有那些能力，画一个按不动的提示就是骗人。头像用 ticker 首字母 + 稳定色位。
5. **e2e 故事在 `e2e/charts/`**（`01-tabs.spec.ts`），用 `DSH_E2E_WORKSPACE` 读磁盘
   断言「关 tab 不删文件、删除进 `.trash`」。
