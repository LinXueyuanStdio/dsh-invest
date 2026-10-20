# Chart tabs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把「一个工作区一份 `.dsh-invest/chart.json`」改成「一份图一个目录 + 标签页切换」，并迁移旧文件、导入别人的 `chart.json`，全程不覆盖用户已有的图。

**Architecture:** Host 新增 `src/host/charts/`（slug 规则、索引、迁移、图库门面），在既有 `DocumentStore` 之上按 `chart.json` 绝对路径缓存实例；HTTP 从 `/chart` 换成 `/charts*`。Client 新增 `ChartTabsPage`（标签条 + 菜单 + 当前 `ChartPage`），每个 slug 一个文档客户端与一个 Vela 存储适配器，切 tab 时 flush → 销毁 → 新建，同一时刻只有一张 Vela 活着。

**Tech Stack:** TypeScript（Node ≥22.19 host / React 18 client）、vitest(jsdom)、esbuild、`@luxalgo/vela`、pnpm workspace。

**Spec:** `docs/superpowers/specs/2026-10-21-chart-tabs-design.md`

## Global Constraints

- 包管理器只能是 pnpm；单测从仓库根跑：`pnpm --filter dsh-invest exec vitest run <file>`。
- 不建 worktree/分支，直接在 `main` 提交；不丢弃别人的改动。
- 临时文件只放 `.tmp/`（已 gitignore）。
- 覆盖率是棘轮（100% 语句/行）：新增的每个分支都必须有用例，否则 `pnpm run coverage` 红。
- 测试只 import `src/**`，不 import `lib/**`。
- 每个顶层选择器必须以 `.dsh-invest-*` 开头；响应式只用 `@container`；主题令牌必须有 fallback；`src/client/styles.ts` 的模板字符串里不能出现游离反引号。
- i18n：`i18nZh.ts` 是 key 真源，`i18nEn.ts` 用 `satisfies Record<DictKey, string>`，少一条就是编译错误。
- 注释中文；只写「为什么」，不写「做什么」。
- 不新增运行时依赖。
- host 半改动必须重启 dsh 才生效；浏览器半刷新页面。
- 提交前统一跑 `pnpm run check:all`（本计划最后一条任务）。
- 错误信封：`/charts*` 用**扁平** `{ code, message }`（与退役前的 `/chart` 一致）；`/health`、`/stages` 保持 `{ error: { code, message } }`。
- 视觉目标是 `docs/openchart/charts.png`（spec §7.2.1）：tab 有头像/名字/`×`/当前态凸起、最左有菜单触发器、右侧 `+`、下方 1px 分隔线；**不伪造交易所 logo**（头像放 ticker 首字母）。
- e2e 故事放 `e2e/charts/`（`scripts/e2e.mjs` 注入 `DSH_E2E_URL` 与 `DSH_E2E_WORKSPACE`），断言点击结果、截图到 `testInfo.outputPath`、并在 `e2e/charts/README.md` 里登记故事。

## Review Focus

1. **两个 tab 串味**：A 图的 Vela 状态/画线被写进 B 图的 `chart.json`。用户期望每张图完全独立。→ Task 10、11 的用例钉住。
2. **迁移漏跑**：只有 host 工具（`backtest.run`）先动过的工作区，旧 `chart.json` 永远不迁。用户期望打开界面就看到自己那张图。→ Task 5、9 的用例钉住。
3. **切 tab 丢编辑**：先切后 flush，最后 1 秒内的画线/布局丢失。用户期望切过去再切回来东西还在。→ Task 13 的用例钉住（断言 flush 先于 active 改变）。
4. **读不出来的图被默认文档覆盖**：`not-implemented` 的图被当成损坏。用户期望那份文件一个字节都不动。→ Task 5、7 的用例钉住。
5. **导入失败留下半个目录**：malformed / 超 1 MB 的请求在磁盘上留下空目录，界面上多一张打不开的图。用户期望「没导成就什么都没发生」。→ Task 7、15 的用例钉住。

---

## 文件结构

| 文件 | 职责 |
|---|---|
| `src/host/charts/slug.ts` | slug 归一化/校验/去重/目录围栏（纯函数） |
| `src/host/charts/index-store.ts` | `charts/index.json` 的解析与原子写 |
| `src/host/charts/migrate.ts` | 旧 `chart.json` → `charts/{slug}/`，旧文件归档到 `legacy/` |
| `src/host/charts/store.ts` | `ChartsStore`：ensure/list/create/open/rename/remove/setActive |
| `src/host/charts/index.ts` | 该目录的 barrel（其余模块只从这里 import） |
| `src/index.ts` | `/charts*` 分派、`charts` extras、回测接线；删除 `/chart` |
| `src/client/charts-api.ts` | `ChartsClient`（list/create/rename/remove/setActive） |
| `src/client/shell.ts` | `shell.charts` + `documentsFor(slug)`（删除 `documents`） |
| `src/client/components/chart-page.tsx` | 多一个 `slug` 入参 + `registerFlush` |
| `src/client/components/charts-tab-strip.tsx` | 标签条（纯展示） |
| `src/client/components/charts-menu.tsx` | 由 `workspace-menu.tsx` 改造：打开/新建/复制/全部/探索 |
| `src/client/components/chart-tabs-page.tsx` | 组合标签条 + 菜单 + 当前 `ChartPage`，持有 open/active |
| `src/client/components/import-chart-dialog.tsx` | 选文件/拖放 → 确认 → 导入 |
| `src/client/components/all-charts-dialog.tsx` | 「我的全部布局」列表 |
| `src/host/cloud/index.ts` | 云端能力的空接口（v1 不实现） |

---

# Phase A · Host（PR 1）

## Task 1: 文档模型加 `name` / `origin`

**Files:**
- Modify: `packages/dsh-invest/src/shared/document.ts`
- Modify: `packages/dsh-invest/src/host/document/shape.ts`
- Test: `packages/dsh-invest/tests/host/document/shape.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface ChartOrigin {
    kind: 'file' | 'cloud';
    id?: string;
    version?: string;
    author?: string;
    url?: string;
    sourceName?: string;
    importedAt: number;
    appliedRevision: number;
    upstream?: { kind: 'cloud'; id?: string; version?: string; author?: string; url?: string };
  }
  // ChartDocument 追加：
  name?: string;
  origin?: ChartOrigin;
  ```

- [ ] **Step 1: 写失败的用例**

在 `tests/host/document/shape.spec.ts` 追加（沿用文件里既有的 `valid()` / `ok()` 辅助）：

```ts
test('name 与 origin：合法时原样保留（含 upstream 与未知字段）', () => {
  const origin = {
    kind: 'file', sourceName: 'fabio.json', importedAt: 1, appliedRevision: 0,
    upstream: { kind: 'cloud', author: 'fabio', version: '3' }, future: 'keep',
  };
  expect(ok(valid({ name: 'BTC Spot', origin }))).toMatchObject({ name: 'BTC Spot', origin });
});

test('name 不是字符串 → malformed-source', () => {
  expect(parseDocument(valid({ name: 7 }))).toMatchObject({ ok: false, code: 'malformed-source' });
});

test('origin.kind 不在枚举里 / 缺 importedAt → malformed-source', () => {
  expect(parseDocument(valid({ origin: { kind: 'oss', importedAt: 1, appliedRevision: 0 } })))
    .toMatchObject({ ok: false, code: 'malformed-source' });
  expect(parseDocument(valid({ origin: { kind: 'file', appliedRevision: 0 } })))
    .toMatchObject({ ok: false, code: 'malformed-source' });
});

test('origin 可以缺席（本地新建的图）', () => {
  expect(ok(DEFAULT_CHART_DOCUMENT).origin).toBeUndefined();
});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/document/shape.spec.ts`
Expected: FAIL —— `name`/`origin` 被当未知字段透传，`name: 7` 仍然 ok。

- [ ] **Step 3: 实现**

`shared/document.ts`：按 Interfaces 加 `ChartOrigin` 与两个可选字段（放在 `workspace?` 之后、索引签名之前）。
`host/document/shape.ts`：加 `parseOrigin(raw, path): Checked<ChartOrigin>`，规则：`kind` 必须是 `'file' | 'cloud'`；`importedAt`/`appliedRevision` 用 `countNumber`；其余字符串字段用 `optionalText`；`upstream` 若存在必须是对象且 `kind === 'cloud'`；**未知字段用 `{ ...源对象, 已验字段 }` 重建**（同文件既有纪律）。在 `parseDocument` 里：`name` 出现时用 `optionalText`；`origin` 出现时用 `parseOrigin`。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/document/shape.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/shared/document.ts packages/dsh-invest/src/host/document/shape.ts packages/dsh-invest/tests/host/document/shape.spec.ts
git commit -m "feat(document): carry name and origin on a chart document"
```

## Task 2: slug 规则

**Files:**
- Create: `packages/dsh-invest/src/host/charts/slug.ts`
- Test: `packages/dsh-invest/tests/host/charts/slug.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export const SLUG_PATTERN: RegExp;                     // /^[a-z0-9][a-z0-9-]{0,63}$/
  export const RESERVED_SLUGS: readonly string[];         // ['active', 'index']
  export function slugify(input: string): string;         // 可能返回 ''（纯中文/纯符号）
  export function isValidSlug(value: string): boolean;
  export function uniqueSlug(base: string, taken: Iterable<string>): string; // '' → 'chart'
  export function chartDir(chartsRoot: string, slug: string): string | undefined;
  ```

- [ ] **Step 1: 写失败的用例**

```ts
describe('slugify', () => {
  test('symbol + timeframe 变成 kebab', () => {
    expect(slugify('HYPERLIQUID.HOST:BTC 60')).toBe('hyperliquid-host-btc-60');
  });
  test('没有可用字符时返回空串（调用方自己兜底）', () => {
    expect(slugify('中文')).toBe('');
    expect(slugify('  ---  ')).toBe('');
  });
  test('长名字截到 64 且不以 - 结尾', () => {
    expect(slugify('a'.repeat(80))).toHaveLength(64);
    expect(slugify(`${'a'.repeat(63)} b`)).toBe('a'.repeat(63));
  });
});

describe('isValidSlug', () => {
  test.each(['btc-1h', 'chart', 'a'.repeat(64)])('%s 合法', (value) => {
    expect(isValidSlug(value)).toBe(true);
  });
  test.each(['Active', 'a/b', '..', '', 'a'.repeat(65), '-btc', 'btc-'])('%s 不合法', (value) => {
    expect(isValidSlug(value)).toBe(false);
  });
  test('保留名不合法', () => {
    expect(isValidSlug('active')).toBe(false);
    expect(isValidSlug('index')).toBe(false);
  });
});

describe('uniqueSlug', () => {
  test('重名追加序号', () => {
    expect(uniqueSlug('btc', [])).toBe('btc');
    expect(uniqueSlug('btc', ['btc'])).toBe('btc-2');
    expect(uniqueSlug('btc', ['btc', 'btc-2'])).toBe('btc-3');
  });
  test('空 base 落到 chart', () => {
    expect(uniqueSlug('', [])).toBe('chart');
  });
});

describe('chartDir', () => {
  test('合法 slug 拼在 charts 根下', () => {
    expect(chartDir('/w/.dsh-invest/charts', 'btc')).toBe('/w/.dsh-invest/charts/btc');
  });
  test('非法 slug 一律 undefined（围栏第一道）', () => {
    expect(chartDir('/w/.dsh-invest/charts', '../x')).toBeUndefined();
    expect(chartDir('/w/.dsh-invest/charts', 'a/b')).toBeUndefined();
  });
});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts/slug.spec.ts`
Expected: FAIL —— 模块不存在。

- [ ] **Step 3: 实现**

`slugify`：`toLowerCase()` → 把不属于 `[a-z0-9]` 的连续字符替换成 `-` → 去掉首尾 `-` → `slice(0, 64)` → 再去一次尾 `-`。
`isValidSlug`：先判 `SLUG_PATTERN` 且不以 `-` 结尾，再排除 `RESERVED_SLUGS`。
`uniqueSlug`：`base === ''` → `'chart'`；被占用就 `-2`、`-3`，并在 64 字符上限内**先截 base 再拼后缀**。
`chartDir`：`isValidSlug` 不过 → `undefined`；否则 `join(chartsRoot, slug)`，并要求 `dirname(joined) === resolve(chartsRoot)`（第二道围栏；符号链接由调用方在落盘前再判）。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts/slug.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/charts/slug.ts packages/dsh-invest/tests/host/charts/slug.spec.ts
git commit -m "feat(charts): slug rules with a reserved-name and path fence"
```

## Task 3: `charts/index.json` 的读写

**Files:**
- Create: `packages/dsh-invest/src/host/charts/index-store.ts`
- Test: `packages/dsh-invest/tests/host/charts/index-store.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface ChartIndex { schemaVersion: 1; open: string[]; active: string | null }
  export const EMPTY_INDEX: ChartIndex;
  export function parseIndex(raw: unknown): ChartIndex | undefined;
  export async function readIndex(file: string): Promise<ChartIndex | undefined>;
  export async function writeIndex(file: string, index: ChartIndex): Promise<void>;
  ```

- [ ] **Step 1: 写失败的用例**

```ts
test('文件不存在 → undefined（不是空索引：调用方要能区分「第一次」）', async () => {
  expect(await readIndex(join(dir, 'charts', 'index.json'))).toBeUndefined();
});

test('坏 JSON / 版本不对 → undefined', async () => {
  const file = join(dir, 'index.json');
  await writeFile(file, '{');
  expect(await readIndex(file)).toBeUndefined();
  await writeFile(file, JSON.stringify({ schemaVersion: 2, open: [], active: null }));
  expect(await readIndex(file)).toBeUndefined();
});

test('open 过滤非法 slug 并去重；active 不在 open 里 → null', () => {
  expect(parseIndex({ schemaVersion: 1, open: ['btc', 'btc', '../x', 'active'], active: 'nope' }))
    .toEqual({ schemaVersion: 1, open: ['btc'], active: null });
});

test('写 → 读 往返一致，且不留临时文件', async () => {
  const file = join(dir, 'charts', 'index.json');
  await writeIndex(file, { schemaVersion: 1, open: ['btc'], active: 'btc' });
  expect(await readIndex(file)).toEqual({ schemaVersion: 1, open: ['btc'], active: 'btc' });
  expect((await readdir(join(dir, 'charts'))).filter((name) => name.includes('.tmp'))).toEqual([]);
});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts/index-store.spec.ts`
Expected: FAIL —— 模块不存在。

- [ ] **Step 3: 实现**

`parseIndex`：只认 `schemaVersion === 1`；`open` 用 `filter(isValidSlug)` 并去重（保持顺序）；`active` 必须在 `open` 里，否则 `null`。
`readIndex`：`readFile` → `ENOENT` 或其他异常都返回 `undefined`；`JSON.parse` 包在 try 里。
`writeIndex`：`mkdir(dirname, { recursive: true })` → 写 `${file}.tmp-${process.pid}-${随机}` → `fsync` → `rename`（照 `src/host/document/store.ts` 的写法，但**不做 `.bak`**：索引是可重建的投影，注释里写明这个不对称）。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts/index-store.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/charts/index-store.ts packages/dsh-invest/tests/host/charts/index-store.spec.ts
git commit -m "feat(charts): an atomic, rebuildable charts index"
```

## Task 4: 迁移旧 `chart.json`

**Files:**
- Create: `packages/dsh-invest/src/host/charts/migrate.ts`
- Test: `packages/dsh-invest/tests/host/charts/migrate.spec.ts`

**Interfaces:**
- Consumes: `slugify`/`uniqueSlug`（Task 2）、`parseDocument`（既有）。
- Produces:
  ```ts
  export interface Migration { slug: string; from: string }
  export async function migrateLegacy(options: {
    root: string; warn?: (message: string) => void;
  }): Promise<Migration | undefined>;
  ```
  路径常量（本任务导出，后续任务复用）：`chartsRoot(root)`, `legacyDir(root)`, `legacyFile(root)`。

- [ ] **Step 1: 写失败的用例**

```ts
test('有旧文件：复制进 charts/{slug}/，.bak 一起复制，旧文件移到 legacy/', async () => {
  await writeFile(join(dir, '.dsh-invest', 'chart.json'), JSON.stringify({
    ...DEFAULT_CHART_DOCUMENT, symbol: 'BINANCE:BTCUSDT', timeframe: '60',
  }), { flag: 'w' }); // 目录用 mkdir 先建
  await writeFile(join(dir, '.dsh-invest', 'chart.json.bak'), 'backup');

  const moved = await migrateLegacy({ root: dir });

  expect(moved?.slug).toBe('binance-btcusdt-60');
  expect(await readFile(join(dir, '.dsh-invest', 'charts', moved!.slug, 'chart.json'), 'utf8'))
    .toContain('BINANCE:BTCUSDT');
  expect(await readFile(join(dir, '.dsh-invest', 'charts', moved!.slug, 'chart.json.bak'), 'utf8'))
    .toBe('backup');
  expect(await exists(join(dir, '.dsh-invest', 'legacy', 'chart.json'))).toBe(true);
  expect(await exists(join(dir, '.dsh-invest', 'chart.json'))).toBe(false);
});

test('再跑一次 → undefined（幂等），legacy 里的归档不动', async () => { /* 连跑两次，第二次 undefined */ });

test('崩在中间：目标目录已建、chart.json 缺失 → 仍然复制（自愈）', async () => {
  await mkdir(join(dir, '.dsh-invest', 'charts', 'binance-btcusdt-60'), { recursive: true });
  // 旧文件仍在 → 迁移后 chart.json 存在
});

test('旧文件是坏 JSON → 不中止，slug 落 'chart'，内容原样复制', async () => {
  await writeFile(join(dir, '.dsh-invest', 'chart.json'), '{ oops');
  const moved = await migrateLegacy({ root: dir });
  expect(moved?.slug).toBe('chart');
  expect(await readFile(join(dir, '.dsh-invest', 'charts', 'chart', 'chart.json'), 'utf8')).toBe('{ oops');
});

test('没有旧文件 → undefined，且不建 charts/', async () => { /* exists(charts) === false */ });

test('旧文件没有 .bak → 只复制主文件，不报错', async () => { /* resolve 而不是 reject */ });
```

> 测试里建 `.dsh-invest/` 目录用 `mkdir(..., { recursive: true })` 再写文件；上面的 `{ flag: 'w' }` 只是提示，不要依赖它建目录。

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts/migrate.spec.ts`
Expected: FAIL —— 模块不存在。

- [ ] **Step 3: 实现**

1. `legacyFile` 不存在 → `undefined`（**判据是旧文件，不是 `charts/` 存在**）。
2. 读旧文件文本；`parseDocument` best-effort：ok 时取 `symbol`/`timeframe`，否则当 `''`。
3. `taken` = `charts/` 下现有子目录名（点开头跳过）；`slug = uniqueSlug(slugify(name || `${symbol} ${timeframe}`), taken)`。`name` 来自 best-effort 解析的 `document.name`。
4. `mkdir(chartsRoot)`；目标 `chart.json` **不存在**才 `copyFile`；`chart.json.bak` 存在才复制。
5. `mkdir(legacyDir, { recursive: true })`；`rename` 旧主文件与旧 `.bak` 进 `legacy/`（`rename` 覆盖同名）。
6. 任一步抛错：`warn()` 后把错误抛给调用方（迁移失败要响亮，不能静默返回 undefined 让界面以为「没有旧图」）。但**「旧文件不存在」是正常返回 undefined**，两者不要混。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts/migrate.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/charts/migrate.ts packages/dsh-invest/tests/host/charts/migrate.spec.ts
git commit -m "feat(charts): migrate the legacy single chart.json into charts/{slug}/"
```

## Task 5: `ChartsStore`

**Files:**
- Create: `packages/dsh-invest/src/host/charts/store.ts`
- Create: `packages/dsh-invest/src/host/charts/index.ts`
- Test: `packages/dsh-invest/tests/host/charts/store.spec.ts`

**Interfaces:**
- Consumes: `createDocumentStore`/`DocumentStore`（`src/host/document/`）、`readIndex`/`writeIndex`（Task 3）、`migrateLegacy`（Task 4）、`slugify`/`uniqueSlug`/`isValidSlug`/`chartDir`（Task 2）。
- Produces:
  ```ts
  export interface ChartSummary {
    slug: string; name: string; symbol: string; timeframe: string;
    revision: number; updatedAt: number;
    source: 'file' | 'backup' | 'default'; broken?: string;
  }
  export interface ChartsList {
    charts: ChartSummary[]; open: string[]; active: string | null;
    migrated?: Migration;
  }
  export interface CreateChartInput { name?: string; document?: ChartDocument; origin?: ChartOrigin }
  export class ChartsError extends Error { readonly code: 'bad-args' | 'not-implemented' }
  export interface ChartsStore {
    ensure(): Promise<void>;
    list(): Promise<ChartsList>;
    create(input?: CreateChartInput): Promise<{ slug: string }>;
    open(slug: string): Promise<DocumentStore | undefined>;
    rename(slug: string, name: string): Promise<{ name: string } | undefined>;
    remove(slug: string): Promise<boolean>;
    setActive(input: { active: string | null; open?: readonly string[] }): Promise<ChartIndex>;
  }
  export function createChartsStore(options: { root: string; warn?: (message: string) => void }): ChartsStore;
  ```
- 行为：`ensure()` 记住结果（单次 promise），任何公开方法开头都 `await ensure()`。`list()` 里 `open` 只保留存在的 slug；`charts` 按「open 顺序 → 其余按 `updatedAt` 倒序」；读不出来的图 `broken` 带可读原因但**仍然出现**。`create()` 的文档若来自导入先 `parseDocument`：malformed → `throw ChartsError('bad-args')`，`not-implemented` → `throw ChartsError('not-implemented')`，**都不建目录**；`revision` 不继承来源（本地从 1 起算；来源版本在 `origin.version`）。`remove()` 把目录 `rename` 到 `charts/.trash/{slug}-{ISO}`（`:` 换 `-`），并从索引里删掉。

- [ ] **Step 1: 写失败的用例**

```ts
test('ensure：没有旧文件、没有图 → 建一张默认图并设成 active', async () => {
  const store = createChartsStore({ root: dir });
  const list = await store.list();
  expect(list.charts).toHaveLength(1);
  expect(list.active).toBe(list.charts[0].slug);
  expect(list.open).toEqual([list.active]);
});

test('ensure：有旧文件 → 先迁移，旧图成为唯一 tab', async () => {
  // 写 .dsh-invest/chart.json（symbol: BINANCE:ETHUSDT, timeframe: 1D）
  const list = await createChartsStore({ root: dir }).list();
  expect(list.charts.map((chart) => chart.slug)).toEqual(['binance-ethusdt-1d']);
  expect(list.migrated?.slug).toBe('binance-ethusdt-1d');
});

test('list：读不出来的图仍然出现，并带 broken 原因', async () => {
  // charts/bad/chart.json 写 {"schemaVersion":2}
  const list = await store.list();
  expect(list.charts.find((chart) => chart.slug === 'bad')).toMatchObject({ broken: 'not-implemented' });
});

test('list：缺 chart.json 的目录当默认文档，不报错', async () => { /* charts/empty/ 目录 */ });

test('create：重名自动加序号，新图进 open 并成为 active', async () => {
  const first = await store.create({ name: 'btc' });
  const second = await store.create({ name: 'btc' });
  expect(first.slug).toBe('btc');
  expect(second.slug).toBe('btc-2');
  const list = await store.list();
  expect(list.open).toEqual(['btc', 'btc-2']);
  expect(list.active).toBe('btc-2');
});

test('create：导入 malformed 文档 → ChartsError(bad-args)，且 charts/ 里没多目录', async () => {
  await store.list();                                   // 先 ensure，得到既定目录
  const root = join(dir, '.dsh-invest', 'charts');
  const before = (await readdir(root)).sort();
  await expect(store.create({ document: { ...DEFAULT_CHART_DOCUMENT, symbol: 7 } as never }))
    .rejects.toMatchObject({ code: 'bad-args' });
  expect((await readdir(root)).sort()).toEqual(before);
});

test('create：不认识的 schemaVersion → ChartsError(not-implemented)，也不建目录', async () => {
  await expect(store.create({ document: { schemaVersion: 2 } as never }))
    .rejects.toMatchObject({ code: 'not-implemented' });
});

test('create：导入不继承来源的 revision（本地从 1 起算），name/origin 落盘', async () => {
  const { slug } = await store.create({
    name: 'BTC Spot', document: { ...DEFAULT_CHART_DOCUMENT, revision: 350 },
    origin: { kind: 'file', importedAt: 1, appliedRevision: 0 },
  });
  const loaded = await (await store.open(slug))!.load();
  // 第一次写入是 load 建默认文档（0），这次 create 的提交是 1；350 是别人那份文件的
  // 本地 CAS 计数，对我们没有意义。
  expect(loaded.ok && loaded.doc.revision).toBe(1);
  expect(loaded.ok && loaded.doc.name).toBe('BTC Spot');
  expect(loaded.ok && loaded.doc.origin).toMatchObject({ kind: 'file' });
});

test('open：非法/不存在的 slug → undefined（路由据此 404）', async () => {
  expect(await store.open('../x')).toBeUndefined();
  expect(await store.open('nope')).toBeUndefined();
});

test('rename：只改 name，不挪目录，slug 不变', async () => { /* open(slug) 后 name 变了，目录还在 */ });

test('remove：目录进 .trash、从 open 移除；不存在 → false', async () => {
  const { slug } = await store.create({ name: 'gone' });
  expect(await store.remove(slug)).toBe(true);
  expect(await exists(join(dir, '.dsh-invest', 'charts', slug))).toBe(false);
  const trash = await readdir(join(dir, '.dsh-invest', 'charts', '.trash'));
  expect(trash).toHaveLength(1);
  expect(trash[0]!.startsWith(`${slug}-`)).toBe(true);
  expect(await store.remove(slug)).toBe(false);
});

test('setActive：丢未知 slug、active 不在 open 里 → null', async () => {
  const index = await store.setActive({ active: 'nope', open: ['ghost'] });
  expect(index).toEqual({ schemaVersion: 1, open: [], active: null });
});

test('同一份 chart.json 只对应一个 DocumentStore 实例（CAS 不分裂）', async () => {
  const store = createChartsStore({ root: dir });
  const { slug } = await store.create({ name: 'one' });
  expect(await store.open(slug)).toBe(await store.open(slug));
});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts/store.spec.ts`
Expected: FAIL —— 模块不存在。

- [ ] **Step 3: 实现**

要点（其余照 Interfaces）：
- 内部 `Map<string, DocumentStore>`，键是 `chart.json` 的绝对路径。
- `ensure()`：`migrateLegacy` → 若 `charts/` 里一张图都没有 → `create()` 一张默认图（名字 `未命名工作区 1`）。把 `migrated` 存起来给 `list()` 带出去。
- `list()`：`readdir` → 跳过点开头的目录与 `index.json` → 每个 slug `load()`：ok 取字段；`not-implemented`/抛错 → `broken`；`source === 'backup'` 也标出来。`updatedAt` 用 `stat` 的 `mtimeMs`（失败用 0）。
- `create()`：`document ?? DEFAULT_CHART_DOCUMENT`；先 `parseDocument`（**只**在传了 document 时）；`documentStore(join(chartsRoot, slug, 'chart.json'))` → `load()`（缺文件得到默认文档）→ `commit({...doc, revision: 0, name, ...(origin ? { origin } : {})}, 0)`；把 slug 追加进 `open`，`active = slug`，`writeIndex`。
- `remove()`：`rename` 到 `.trash`；索引里过滤掉它；如果它是 `active` → `active = null`（**不**在这里替用户选邻居，那是界面的事）。
- `rename()`：`open()` → `load()` → `commit({ name }, revision)`；`stale-revision` 时重读重试一次。
- 所有公开方法先 `await ensure()`，但 `ensure()` 内部调 `create()` 会递归 —— 用一个 `ensuring` 标志或私有 `createUnlocked()` 避开。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts/store.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/charts packages/dsh-invest/tests/host/charts/store.spec.ts
git commit -m "feat(charts): a charts store over per-slug chart documents"
```

## Task 6: 把 HTTP 测试替身抽成共享 harness

**Files:**
- Create: `packages/dsh-invest/tests/host/helpers/http.ts`
- Modify: `packages/dsh-invest/tests/host/document/routes.spec.ts`

**Interfaces:**
- Produces: `createHttpHarness()` 返回 `{ invoke(handler, options): Promise<FakeResponse>, readJson(path), exists(path) }`，其中 `invoke` 的 `options` 与 `document/routes.spec.ts` 现有的 `InvokeOptions` 同形（`method` / `url` / `address` / `body` / `session` / `epoch` / `chunks` / interrupt）。

- [ ] **Step 1: 抽出替身，不改任何断言**

把 `document/routes.spec.ts` 里 `FakeResponse`/`FakeRequest`/`call`/`invoke`/`readJson` 搬到 `tests/host/helpers/http.ts`，导出后由原文件 import。**断言一条都不改。**

- [ ] **Step 2: 跑原用例确认没被改坏**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/document/routes.spec.ts`
Expected: 与抽取前同样全绿。

- [ ] **Step 3: 提交**

```bash
git add packages/dsh-invest/tests/host/helpers/http.ts packages/dsh-invest/tests/host/document/routes.spec.ts
git commit -m "test(host): share the HTTP request/response harness"
```

## Task 7: `/charts` 与 `/charts/:slug` 的读与提交

**Files:**
- Modify: `packages/dsh-invest/src/index.ts`（保留处理器在本文件：`readBody`/`sendJson`/epoch 门都在这里，抽出去只会复制它们）
- Test: `packages/dsh-invest/tests/host/charts/routes.spec.ts`（新建，用 Task 6 的 harness）

**Interfaces:**
- Consumes: `ChartsStore`（Task 5）。
- Produces（handler extras 新增）：
  ```ts
  charts?: (hints: WorkspaceHints) => ChartsStore | undefined | Promise<ChartsStore | undefined>;
  ```
  （`documents` 在有 `charts` 时不再使用，Task 9 删除。）
  路由：`GET|HEAD /charts`、`POST /charts`、`GET|HEAD /charts/:slug`、`POST /charts/:slug`。
- 错误码：`unknown-chart`（404）、`bad-args`（400）、`not-implemented`（409/500，按现有语义）、`stale-revision`（409）、`superseded`（409）、`payload-too-large`（413）。

- [ ] **Step 1: 写失败的用例**

```ts
function handlerFor(store: ChartsStore) {
  return createInvestHandler(DEFAULT_PREFS, undefined, { charts: () => store });
}

test('GET /charts：列表带 open/active，首次会建默认图', async () => {
  const response = await invoke(handlerFor(createChartsStore({ root: dir })), { url: `${ROUTE_PREFIX}/charts` });
  expect(response.statusCode).toBe(200);
  const body = JSON.parse(response.body);
  expect(body.charts).toHaveLength(1);
  expect(body.open).toEqual([body.active]);
});

test('GET /charts：有旧 chart.json 时列表带 migrated（界面据此提示一句）', async () => {
  // 先写 .dsh-invest/chart.json
  const body = JSON.parse((await invoke(handlerFor(createChartsStore({ root: dir })), {
    url: `${ROUTE_PREFIX}/charts`,
  })).body);
  expect(body.migrated).toEqual({ slug: 'binance-ethusdt-1d', from: join(dir, '.dsh-invest', 'chart.json') });
  expect(body.charts.map((chart: { slug: string }) => chart.slug)).toEqual(['binance-ethusdt-1d']);
});

test('GET /charts/{slug}：404 unknown-chart（不回落、不新建）', async () => {
  const response = await invoke(handlerFor(store), { url: `${ROUTE_PREFIX}/charts/nope` });
  expect(response.statusCode).toBe(404);
  expect(JSON.parse(response.body).code).toBe('unknown-chart');
});

test('GET /charts/{slug}：版本不认识 → 500 not-implemented', async () => { /* charts/bad/chart.json 写 schemaVersion:2 */ });

test('POST /charts：新建返回 201 { slug }，并且出现在列表里', async () => {
  const response = await invoke(handlerFor(store), {
    method: 'POST', url: `${ROUTE_PREFIX}/charts`, body: JSON.stringify({ name: 'From test' }),
  });
  expect(response.statusCode).toBe(201);
  expect(JSON.parse(response.body).slug).toBe('from-test');
});

test('POST /charts：malformed 文档 → 400，且没有多出目录', async () => { /* code: bad-args */ });

test('POST /charts：超 1 MB → 413 payload-too-large，不建目录', async () => {
  const body = JSON.stringify({ document: { ...DEFAULT_CHART_DOCUMENT, blob: 'x'.repeat(1024 * 1024) } });
  // invoke 的 chunks 选项灌进去；断言 413 且 charts/ 目录数没变
});

test('POST /charts/{slug}：成功 → 200 { revision }，再 GET 看得到', async () => { /* baseRevision: 1 */ });

test('POST /charts/{slug}：stale revision → 409，带当前 revision', async () => { /* baseRevision: 0 */ });

test('POST /charts/{slug}：坏 JSON / 没 body → 400', async () => { /* 两种 */ });

test('POST /charts/{slug}：旧 epoch → 409 superseded（写门照旧）', async () => {
  const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
    charts: () => store, isCurrentEpoch: () => false,
  });
  // 带 x-dsh-invest-epoch: 1
});

test('方法门：PUT/PATCH/DELETE 在 /charts 上 → 405 扁平信封', async () => { /* /charts 只认 GET/POST */ });

test('没有 charts 存储 → 503 not-implemented', async () => {
  const response = await invoke(createInvestHandler(DEFAULT_PREFS), { url: `${ROUTE_PREFIX}/charts` });
  expect(response.statusCode).toBe(503);
});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts/routes.spec.ts`
Expected: FAIL —— `/charts` 落到 404。

- [ ] **Step 3: 实现**

1. 从 `commitChart` 里抽出 `checkEpoch(req, extras): { ok: true } | { ok: false; status: number; code: string; message: string }`（现有 400/409 文案逐字保留，`document/routes.spec` 的 epoch 用例必须继续绿）。
2. `serveCharts(req,res,extras)`：`charts` 缺席 → 503；`store.list()` → 200 `{ charts, open, active, ...(migrated ? { migrated } : {}) }`；抛错 → 500 + 日志。
3. `createChart(req,res,extras)`：`checkEpoch` → 读 body（`readBody` 的 413 分支照抄 `commitChart` 的处理：先回包再 `destroy`）→ 解析 `{ name?, document?, origin? }`（`name` 若存在必须非空字符串）→ `store.create()` → 201 `{ slug }`；`ChartsError` 的 `code` 映射：`bad-args` → 400、`not-implemented` → 409。
4. `serveChartOfSlug` / `commitChartOfSlug`：`store.open(slug)` 为 undefined → 404 `unknown-chart`；否则复用现有 `serveChart`/`commitChart` 的正文（把 store 作为参数传进去，不再从 extras 取）。
5. 分派：`if (route === '/charts' || route.startsWith('/charts/')) { ... }`，先判 `/charts` 精确，再判 `/charts/` 前缀；`/charts` 只认 GET/HEAD/POST，其余 405。**先判 `/charts/active`（Task 8）再判 `/charts/:slug`。**
6. `sendError` 的扁平信封分支加 `route === '/charts' || route.startsWith('/charts/')`。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts/routes.spec.ts tests/host/document/routes.spec.ts`
Expected: 两个文件都 PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/charts/routes.spec.ts
git commit -m "feat(charts): serve /charts and /charts/{slug} over HTTP"
```

## Task 8: `PATCH` / `DELETE` / `PUT /charts/active`

**Files:**
- Modify: `packages/dsh-invest/src/index.ts`
- Test: `packages/dsh-invest/tests/host/charts/routes.spec.ts`

**Interfaces:**
- Consumes: `ChartsStore.rename/remove/setActive`（Task 5）。
- Produces：`PATCH /charts/:slug { name }` → 200 `{ name }`；`DELETE /charts/:slug` → 200 `{ slug }`；`PUT /charts/active { active, open? }` → 200 `{ active, open }`。

- [ ] **Step 1: 写失败的用例**

```ts
test('PATCH 改名：200 { name }，目录不变', async () => { /* 断言 slug 目录还在 */ });
test('PATCH 空名字 / 非字符串 → 400 bad-args', async () => { /* 两种 */ });
test('PATCH 未知 slug → 404 unknown-chart', async () => {});

test('DELETE：200，目录进 .trash，列表里消失', async () => {});
test('DELETE 未知 slug → 404 unknown-chart', async () => {});
test('DELETE 不删别的图（同名前缀不算）', async () => { /* 建 btc 与 btc-2，删 btc 后 btc-2 仍在 */ });

test('PUT /charts/active：写 open/active 并回读一致', async () => {});
test('PUT /charts/active：active 不在 open 里 → 400 bad-args', async () => {});
test('PUT /charts/active：open 里的未知 slug 被丢掉（不是 400）', async () => {});
test('PUT /charts/active：不是 /charts/{slug}（路由顺序）', async () => {
  // 建一张叫 active 的图不可能（保留名），但请求必须落到状态接口而不是 404
});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts/routes.spec.ts`
Expected: FAIL —— 405 / 404。

- [ ] **Step 3: 实现**

沿用 Task 7 的 `checkEpoch` 与 body 读取；`PUT /charts/active` 必须排在任何 `/charts/:slug` 判断之前。`DELETE` 不要读 body。`setActive` 的 `open` 缺省时保留索引里的现状。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts/routes.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/charts/routes.spec.ts
git commit -m "feat(charts): rename, trash and active-tab endpoints"
```

## Task 9: 切到 charts 存储，退役 `/chart`，回测指定图

**Files:**
- Modify: `packages/dsh-invest/src/index.ts`（`chartsByRoot`、extras、删除 `serveChart`/`commitChart`/`/chart` 分派、`sendError`、404 路由清单）
- Modify: `packages/dsh-invest/src/host/backtest/index.ts`（`documents` 依赖与 `run` 参数）
- Modify: `packages/dsh-invest/scripts/verify.mjs`（路由断言）
- Modify: `packages/dsh-invest/tests/host/document/routes.spec.ts`（删掉 `/chart` 专属用例，其余已在 Task 7 迁到 charts/routes.spec）
- Modify: `packages/dsh-invest/tests/host/handler.spec.ts`（apply 接线用例改为 `/charts`）
- Test: `packages/dsh-invest/tests/host/backtest/*`（追加「指定 chart」用例）

**Interfaces:**
- `BacktestDeps.documents` 变成 `(slug?: string) => Promise<DocumentStore | undefined>`。
- `backtest.run` 参数加可选 `chart: string`；`BacktestResult` 加 `chart: string`。
- `InvestHandlerExtras.documents` 删除。

- [ ] **Step 1: 写失败的用例**

```ts
// tests/host/backtest/run.spec.ts（或既有文件）
test('backtest.run 不带 chart：写进 active 那张，结果里带 chart', async () => {
  // 两张图，索引 active = 第二张
  const result = await backtest.run({ name: 'smoke' });
  expect(result.chart).toBe(activeSlug);
  // reports 落在 active 的 chart.json
});

test('backtest.run 指定 chart：报告进指定那张', async () => { /* 断言另一张的 reports 仍为空 */ });

test('backtest.run 指定不存在的 chart → bad-args，不新建', async () => {
  await expect(backtest.run({ name: 'smoke', chart: 'ghost' })).rejects.toMatchObject({ code: 'bad-args' });
});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/backtest`
Expected: FAIL —— 参数被忽略 / 字段不存在。

- [ ] **Step 3: 实现**

1. `chartsByRoot` 替换 `documentsByRoot`：`createChartsStore({ root, warn })`；`charts = async (hints) => store`。
2. extras 用 `charts`；`GET|POST /chart` 分支整段删除；404 清单里去掉两条 `/chart`、加上 `/charts` 的六条。
3. `backtestFor(root)` 的 `documents` 改成：
   ```ts
   documents: async (slug) => {
     const store = chartsStoreFor(root);
     const list = await store.list();
     const target = slug ?? list.active ?? list.charts[0]?.slug;
     return target === undefined ? undefined : store.open(target);
   }
   ```
4. `backtest/index.ts`：`run` 解析 `chart`（非空字符串才认）；`resolveDocument` 返回 undefined → `actionError('bad-args', ...)`；`appendReport` 用解析出的 store；结果加 `chart`。
5. `index.ts` 里 `backtest.run` 的 args schema 加 `chart: { type: 'string' }`，title 改成「…追加进指定 chart.json（缺省是当前图）」。
6. `verify.mjs`：把 `GET/POST /dsh-invest/chart` 的断言换成 `/charts`，并加一条 `GET /dsh-invest/charts/:slug` 的存在性断言。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host && pnpm --filter dsh-invest run verify`
Expected: host 用例全绿；`verify` 打印产物断言通过。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src packages/dsh-invest/tests/host packages/dsh-invest/scripts/verify.mjs
git commit -m "feat(charts): cut host routing over to charts and retire /chart"
```

---

# Phase B · Client（PR 2）

## Task 10: `shell.charts` 与 `documentsFor(slug)`

**Files:**
- Create: `packages/dsh-invest/src/client/charts-api.ts`
- Modify: `packages/dsh-invest/src/client/shell.ts`（`Shell` 契约、`createDocumentsClient` 加 slug、删除 `documents`）
- Test: `packages/dsh-invest/tests/client/shell.spec.tsx`

**Interfaces:**
- Produces:
  ```ts
  export interface ChartsClient {
    list(): Promise<ChartsList>;
    create(input?: { name?: string; document?: ChartDocument; origin?: ChartOrigin }): Promise<{ slug: string }>;
    rename(slug: string, name: string): Promise<{ name: string }>;
    remove(slug: string): Promise<void>;
    setActive(input: { active: string | null; open?: string[] }): Promise<{ active: string | null; open: string[] }>;
  }
  // Shell:
  readonly charts: ChartsClient;
  documentsFor(slug: string): DocumentsClient;
  ```
- `charts-api.ts` 复用 `shell.ts` 里既有的错误信封读取（把 `errorCodeOf`/`errorMessageOf`/`jsonOf` 通过参数注入，或从 `shell.ts` 导出这几个小函数；二选一，**不要复制两份解析逻辑**）。

- [ ] **Step 1: 写失败的用例**

```ts
test('documentsFor(slug) 打 /dsh-invest/charts/{slug}，GET 与 POST 都是', async () => {
  await shell.documentsFor('btc-1h').read();
  await shell.documentsFor('btc-1h').commit({ symbol: 'ETH' }, 1);
  expect(calls.map((call) => call.input)).toEqual([
    '/dsh-invest/charts/btc-1h', '/dsh-invest/charts/btc-1h',
  ]);
});

test('documentsFor 对 slug 做 encodeURIComponent（不该有非法 slug，但别让路径拼接裸奔）', async () => {
  await shell.documentsFor('a b').read();
  expect(calls[0]!.input).toBe('/dsh-invest/charts/a%20b');
});

test('charts.list：把 charts/open/active 解析成稳定形状，缺字段当失败', async () => { /* 三种响应 */ });

test('charts.setActive：PUT /dsh-invest/charts/active，body 带 open/active', async () => {});

test('charts.remove：DELETE /dsh-invest/charts/{slug}', async () => {});

test('只读后 charts 的写方法直接 superseded，不发请求', async () => { /* 与 documents 同样的守卫 */ });
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/shell.spec.tsx`
Expected: FAIL —— `documentsFor` 不存在。

- [ ] **Step 3: 实现**

`createDocumentsClient` 增加 `slug: string` 参数，URL 用 `/dsh-invest/charts/${encodeURIComponent(slug)}`；`createChartsClient` 在同一文件或 `charts-api.ts`（推荐后者，`shell.ts` 只留 wiring）。`Shell` 删除 `documents`，加 `charts` 与 `documentsFor`（内部做 `Map<string, DocumentsClient>` 缓存，**同一 slug 只造一个实例**，否则每次调用都新造对象会让 `useEffect` 依赖抖动）。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/shell.spec.tsx`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client packages/dsh-invest/tests/client/shell.spec.tsx
git commit -m "feat(client): charts API client and per-slug document clients"
```

## Task 11: `ChartPage` 接受 `slug` 并交出自己的 flush

**Files:**
- Modify: `packages/dsh-invest/src/client/components/chart-page.tsx`
- Test: `packages/dsh-invest/tests/client/chart/page.spec.tsx`

**Interfaces:**
- Produces:
  ```ts
  export interface ChartPageProps {
    readonly slug: string;
    readonly t?: Translate;
    readonly locale?: LocaleId;
    /** 页面准备好后交出一个 flush；卸载时以 undefined 收回。 */
    readonly registerFlush?: (flush: (() => Promise<void>) | undefined) => void;
  }
  ```

- [ ] **Step 1: 写失败的用例**

```tsx
test('不同 slug 的页面各读自己那份文档（适配器不串味）', async () => {
  // 逐次挂载：同一时刻只有一张 Vela 活着是 ChartTabsPage 的纪律，这里只钉路径
  const first = mount(createElement(ChartPage, { slug: 'a', t }));
  await flush();
  first.unmount();
  mount(createElement(ChartPage, { slug: 'b', t }));
  await flush();
  expect(fetched('/dsh-invest/charts/a').length).toBeGreaterThan(0);
  expect(fetched('/dsh-invest/charts/b').length).toBeGreaterThan(0);
  expect(fetched('/dsh-invest/chart').length).toBe(0);   // 旧的单数路径一次都不该被请求
});

test('registerFlush：挂载后拿到函数，卸载后收到 undefined', async () => {
  const seen: Array<(() => Promise<void>) | undefined> = [];
  const mounted = mount(createElement(ChartPage, { slug: 'a', t, registerFlush: (fn) => seen.push(fn) }));
  await flush();
  expect(typeof seen.at(-1)).toBe('function');
  mounted.unmount();
  expect(seen.at(-1)).toBeUndefined();
});

test('flush 会把挂起的布局写入排空（不丢最后一次 state:changed）', async () => {
  // 触发 fake-vela 的 emit state:changed → 立刻 flush → 断言 POST 已发生
});

test('导入的旧文档没有 workspace：种子升级把 origin.appliedRevision 追平', async () => {
  // 文档带 origin{kind:'file', appliedRevision:0}、没有 workspace
  // 打开后：唯一一次提交里同时写 workspace 与 origin.appliedRevision === 新 revision
  expect(lastCommitBody().origin.appliedRevision).toBe(lastCommitBodyRevision());
});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/page.spec.tsx`
Expected: FAIL —— 缺 `slug`，请求打到旧路径。

- [ ] **Step 3: 实现**

- `documents = shell.documentsFor(props.slug)`；effect 依赖数组加 `props.slug`。
- 把现有卸载路径里的「等 1 秒 flush」抽成 `flushAll(): Promise<void>`（`sync?.flush()` 与 `workspaceWrite` 链），卸载时 `Promise.race([flushAll(), timeout])` 逻辑不变；在 workspace 建好后 `props.registerFlush?.(flushAll)`，cleanup 里 `props.registerFlush?.(undefined)`。
- **种子升级的同一次提交里追平 `origin.appliedRevision`**：`!hasWorkspace` 分支现在是一次 `queueWorkspaceWrite(state)`；改成先 `documents.read()`，再 `documents.commit({ workspace: state, ...(origin ? { origin: { ...origin, appliedRevision: current.revision + 1 } } : {}) }, current.revision)`，一次写完（不要写两次：写两次会让锚点又差一格）。
- 其余一行不改（页面行为已由既有用例钉住）。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/page.spec.tsx`
Expected: PASS（含既有的全部页面用例）。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/components/chart-page.tsx packages/dsh-invest/tests/client/chart/page.spec.tsx
git commit -m "feat(client): chart page is per-slug and exposes a flush handle"
```

## Task 12: 标签条

**Files:**
- Create: `packages/dsh-invest/src/client/components/charts-tab-strip.tsx`
- Modify: `packages/dsh-invest/src/client/styles.ts`（新段落，放在文件末尾的 chart 段之后）
- Modify: `packages/dsh-invest/src/client/i18nZh.ts`、`i18nEn.ts`
- Test: `packages/dsh-invest/tests/client/charts/tab-strip.spec.tsx`（新建目录）

**Interfaces:**
- Produces:
  ```ts
  export interface ChartsTabStripProps {
    readonly t: Translate;
    /** 只含「打开着的」图，顺序即 tab 顺序。 */
    readonly charts: readonly ChartSummary[];
    readonly active: string | null;
    readonly onSelect: (slug: string) => void;
    readonly onClose: (slug: string) => void;
    readonly onCreate: () => void;
    readonly onOpenMenu: () => void;
  }
  export function ChartsTabStrip(props: ChartsTabStripProps): ReactElement;
  ```
- DOM 契约（测试与样式都依赖它）：`role="tablist"` 的 `.dsh-invest-chart-tabs`；每个 tab `role="tab"` + `aria-selected` + `data-slug` + `data-active`；**头像** `.dsh-invest-chart-tab-avatar`（ticker 首字母 + `data-tone="0..5"`，tone 由 symbol 稳定哈希）；关闭按钮 `aria-label={t('chartTabs.close')}`；新建按钮 `aria-label={t('chartTabs.new')}`；最左的菜单触发器 `aria-label={t('chartTabs.menu')}`，`aria-expanded` 跟随菜单；元信息 `.dsh-invest-chart-tab-meta`；坏图 `data-broken` 与小圆点。

- [ ] **Step 1: 写失败的用例**

```tsx
test('按传入顺序渲染 tab，active 带 aria-selected', () => {});
test('点 tab 只回调 onSelect，不回调 onClose', () => {});
test('点关闭按钮只回调 onClose（阻止冒泡，不会同时切 tab）', () => {});
test('新建与菜单按钮各自回调', () => {});
test('broken 的图带 data-broken 与小圆点（不能静默消失）', () => {});
test('窄栏：tab 上仍渲染 meta（可见性由 CSS 容器查询决定，DOM 不分支）', () => {});
test('头像：ticker 首字母 + 稳定 tone（同一标的两次渲染同色）', () => {
  const { container } = render(createElement(ChartsTabStrip, { ...props, charts: [chart('binance-btcusdt-60', 'BINANCE:BTCUSDT')] }));
  const avatar = container.querySelector('.dsh-invest-chart-tab-avatar')!;
  expect(avatar.textContent).toBe('B');
  expect(avatar.getAttribute('data-tone')).toBe(avatar.getAttribute('data-tone'));
});
test('菜单触发器带 aria-expanded（点开菜单由父组件告诉它）', () => {});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/charts/tab-strip.spec.tsx`
Expected: FAIL —— 组件不存在。

- [ ] **Step 3: 实现**

横向滚动交给 CSS，不引入箭头按钮。按钮类名清单（构建期的类名覆盖检查会核对）：`.dsh-invest-chart-tabs`、`.dsh-invest-chart-tabs-new`、`.dsh-invest-chart-tab`、`.dsh-invest-chart-tab-label`、`.dsh-invest-chart-tab-meta`、`.dsh-invest-chart-tab-close`、`.dsh-invest-chart-tab-dot`。样式：`display:flex; overflow-x:auto; scrollbar-width:none;`，tab 上 `min-width:0`，label `text-overflow:ellipsis`，容器查询 `@container (max-width: 520px)` 里隐藏 `.dsh-invest-chart-tab-meta`。i18n 加：`chartTabs.new/close/untitled/menu`。样式按参考图：tab 是高 40px 的圆角片，当前 tab 底色更亮并盖住下方 1px 分隔线（`box-shadow: 0 1px 0 var(--dsh-color-border)` 之类，只用已声明令牌），头像 22px 圆。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/charts/tab-strip.spec.tsx tests/client/i18n.spec.ts tests/client/styles.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client packages/dsh-invest/tests/client/charts
git commit -m "feat(chart): a chart tab strip"
```

## Task 13: `ChartTabsPage`（列表、切换、新建、关闭、改名）

**Files:**
- Create: `packages/dsh-invest/src/client/components/chart-tabs-page.tsx`
- Modify: `packages/dsh-invest/src/client/index.ts`（`shell.setPage('chart', ChartTabsPage)`）
- Test: `packages/dsh-invest/tests/client/charts/page.spec.tsx`

**Interfaces:**
- Consumes: `ChartsTabStrip`（Task 12）、`ChartPage`（Task 11）、`shell.charts`（Task 10）。
- Produces：
  ```ts
  export function ChartTabsPage(props: { t: Translate; locale?: LocaleId }): ReactElement;
  /** 切换的顺序契约单独一个纯函数：先 flush、再改 active；flush 超时不阻断。 */
  export async function switchToChart(deps: {
    flush?: () => Promise<void>;
    activate: (slug: string) => Promise<void>;
    onFlushTimeout: () => void;
    timeoutMs: number;
  }, slug: string): Promise<void>;
  ```
- 状态机：`{ status: 'loading' | 'ready' | 'error'; charts: ChartSummary[]; open: string[]; active: string | null; error?: string }`。

- [ ] **Step 1: 写失败的用例**

```tsx
test('加载后渲染 open 里的 tab 与当前图；没图时给出空态与新建', async () => {});
test('切换：先 flush 再改 active（顺序断言，直接测 switchToChart）', async () => {
  const order: string[] = [];
  await switchToChart({
    flush: async () => { order.push('flush'); },
    activate: async () => { order.push('activate'); },
    onFlushTimeout: () => order.push('timeout'),
    timeoutMs: 1000,
  }, 'b');
  expect(order).toEqual(['flush', 'activate']);
});

test('切换：flush 超时 → 仍然切过去，并回调 onFlushTimeout 一次', async () => {
  const order: string[] = [];
  await switchToChart({
    flush: () => new Promise(() => {}),                       // 永不 resolve
    activate: async () => { order.push('activate'); },
    onFlushTimeout: () => order.push('timeout'),
    timeoutMs: 5,
  }, 'b');
  expect(order).toEqual(['timeout', 'activate']);
});
test('关闭当前 tab：不调用 DELETE，active 落到右邻居（没有则左）', async () => {});
test('关闭非当前 tab：active 不变', async () => {});
test('新建：POST /charts → 重新取列表 → 新 tab 成为 active', async () => {});
test('改名：PATCH → 条上的名字变了，slug 不变', async () => {});
test('列表请求失败：可重试说明 + 重试按钮，重试成功后正常渲染', async () => {});
test('页面卸载时回收 flush（registerFlush(undefined)）', async () => {});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/charts/page.spec.tsx`
Expected: FAIL —— 组件不存在。

- [ ] **Step 3: 实现**

- 首帧画标签条骨架 + 一句 `chartTabs.loading`，不画图（**列表失败不 fail open 到默认图**：画错一张图比画不出来更坏，见 spec §9）。
- `switchToChart()` 的调用点：`flush: () => flushRef.current?.() ?? Promise.resolve()`、`activate: (slug) => { 改本地 active（乐观）; await charts.setActive({ active: slug, open }) }`、`timeoutMs: 1000`；`onFlushTimeout` 用 `chartTabs.flushTimeout` 提示。`charts.setActive` 失败只提示不回滚界面（索引丢一次只影响下次打开）。
- `close(slug)`：从 open 移除；若是 active，取右邻居否则左邻居；随后 `setActive`。**绝不调用 `remove`。**
- `create()`：`charts.create()` → `reload()`。
- `duplicate()`：读当前图的文档（`shell.documentsFor(active).read()`）→ `charts.create({ document: read.document, name: `${name} 副本` })` → `reload()` 并选中新 slug。**不清空 `origin`**（副本是从别人的图复制来的，溯源仍成立）。
- 同一时刻只渲染一个 `ChartPage`（`key={slug}`），所以也就只有一个 Vela。
- `rename(slug, name)`：`charts.rename` → 本地更新（乐观 + 失败回滚）。
- `registerFlush` 从 `ChartPage` 收，存 `useRef`；`key={slug}` 保证换图时重建。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/charts/page.spec.tsx`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client packages/dsh-invest/tests/client/charts
git commit -m "feat(chart): a tabs page that owns open charts and the active one"
```

## Task 14: 菜单改造，退役「已保存布局」

**Files:**
- Create: `packages/dsh-invest/src/client/components/charts-menu.tsx`（由 `workspace-menu.tsx` 改写；**沿用现有的 `.dsh-invest-workspace-*` 类名**，不重命名 CSS）
- Delete: `packages/dsh-invest/src/client/components/workspace-menu.tsx` 与 `packages/dsh-invest/tests/client/chart/workspace-menu.spec.tsx`
- Modify: `packages/dsh-invest/src/client/components/chart-page.tsx`（删 `savedWorkspaces`、`saveWorkspace`/`applyWorkspace`/`deleteWorkspace` 与 `extensions.customLayout` 的**写入**）
- Modify: `packages/dsh-invest/src/client/i18nZh.ts`、`i18nEn.ts`（删只服务旧布局的 key，加 `chartTabs.*` 余下几条）
- Test: `packages/dsh-invest/tests/client/charts/menu.spec.tsx`

**Interfaces:**
- Produces:
  ```ts
  export interface ChartsMenuProps {
    readonly t: Translate;
    readonly open: readonly ChartSummary[];
    readonly active: string | null;
    readonly onSelect: (slug: string) => void;
    readonly onCreate: () => void;
    readonly onDuplicate: () => void;
    readonly onAll: () => void;
    readonly onImport: () => void;
    readonly onExplore: () => void;
    readonly onClose: () => void;
  }
  export function ChartsMenu(props: ChartsMenuProps): ReactElement;
  ```
- **保留**：`LayoutDialog`、`chart/layout-presets.ts`、`OPEN_LAYOUT_EVENT`、`workspace.layout`（1/2/4/8 宫格）—— 它们不是「已保存布局」。

- [ ] **Step 1: 写失败的用例**

```tsx
test('列出已打开的图并高亮 active；点行回调 onSelect', () => {});
test('新建 / 复制 / 全部 / 导入 / 探索 各自回调', () => {});
test('探索：文案明说需要云端服务，且不是禁用态（可点，弹出说明）', () => {});
test('搜索框能过滤 tab 列表', () => {});
test('Esc / 点外部关闭', () => {});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/charts/menu.spec.tsx`
Expected: FAIL —— 组件不存在。

- [ ] **Step 3: 实现**

改写组件壳与样式都复用；条目顺序照参考图：搜索框（占位 `chartTabs.search`）→ 「已打开的标签页」（头像 + 名字 + `标的 · 周期`，当前行高亮）→ 新建布局 → 复制当前布局 → 导入 chart.json → 我的全部布局 → 探索布局（副标题「需要云端服务（未接入）」）。**不做**参考图里的 `. ` 快捷键提示。
`chart-page.tsx`：删 `savedWorkspaces` state 与三个 handler、删 `WorkspaceMenu` import；`dshExtensionsOf(document).customLayout` 的**读取**保留（旧文档还认得），写入删除。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/charts tests/client/chart`
Expected: PASS（旧 workspace-menu 用例随之删除）。

- [ ] **Step 5: 提交**

```bash
git add -A packages/dsh-invest/src/client packages/dsh-invest/tests/client
git commit -m "feat(chart): replace the saved-layout menu with the charts menu"
```

---

# Phase C · 导入与回收站（PR 3）

## Task 15: 导入别人的 `chart.json`

**Files:**
- Create: `packages/dsh-invest/src/client/components/import-chart-dialog.tsx`
- Modify: `packages/dsh-invest/src/client/components/chart-tabs-page.tsx`（接线：菜单 → 对话框 → 成功后打开新 tab）
- Modify: `i18nZh.ts` / `i18nEn.ts`
- Test: `packages/dsh-invest/tests/client/charts/import.spec.tsx`

**Interfaces:**
- Produces:
  ```ts
  export interface ImportChartDialogProps {
    readonly t: Translate;
    readonly onCancel: () => void;
    readonly onImported: (slug: string) => void;
  }
  ```
- 行为：`<input type=file accept=".json,application/json">` + 拖放；`file.size > 1024 * 1024` → `chartTabs.importTooLarge`；`JSON.parse` 失败 → `chartTabs.importBadJson`；成功解析 → 确认视图（`name`、`symbol · timeframe`、脚本指标 N、画线 M、来源两行）；确认 → `shell.charts.create({ name, document, origin: { kind: 'file', sourceName: file.name, importedAt: Date.now(), appliedRevision: 0 } })` → `onImported(slug)`。

- [ ] **Step 1: 写失败的用例**

```ts
test('超过 1 MB：当场说明，不发请求', async () => {});
test('不是 JSON：说明「文件不是 JSON」，不发请求', async () => {});
test('确认页显示脚本指标数与画线数', async () => {
  // studies 里 language !== 'native' 的计数
});
test('确认后 POST 带 document + origin.sourceName，成功后回调 slug', async () => {});
test('取消不发请求', async () => {});
test('source 自带的 origin 被放进 upstream（溯源链不断）', async () => {});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/charts/import.spec.tsx`
Expected: FAIL —— 组件不存在。

- [ ] **Step 3: 实现**

用 `file.text()` 读内容（jsdom 支持）。确认页的「会在浏览器内运行」那句用字典 key `chartTabs.importRuns`，**不能省**（spec §7.3）。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/charts/import.spec.tsx`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client packages/dsh-invest/tests/client/charts
git commit -m "feat(chart): import a shared chart.json as a new tab"
```

## Task 16: 「我的全部布局」与删除

**Files:**
- Create: `packages/dsh-invest/src/client/components/all-charts-dialog.tsx`
- Modify: `chart-tabs-page.tsx`（接线 + 删除确认）
- Test: `packages/dsh-invest/tests/client/charts/all-charts.spec.tsx`

**Interfaces:**
- Produces：
  ```ts
  export interface AllChartsDialogProps {
    readonly t: Translate;
    readonly charts: readonly ChartSummary[];
    readonly open: readonly string[];
    readonly active: string | null;
    readonly onOpen: (slug: string) => void;
    readonly onRename: (slug: string, name: string) => void;
    /** 对话框只发起意图；flush/卸载/DELETE/重取列表都由 ChartTabsPage 负责。 */
    readonly onDelete: (slug: string) => void;
    readonly onImport: () => void;
    readonly onClose: () => void;
  }
  ```
- 删除流程（在 `ChartTabsPage.deleteChart(slug)` 里）：确认框文案含 `.dsh-invest/charts/.trash` → 若是 active：`await flush` 后把 `active` 置为邻居（触发 `ChartPage` 卸载）→ `await charts.remove(slug)` → 重新取列表。`AllChartsDialog` 不做 IO。

- [ ] **Step 1: 写失败的用例**

```ts
test('列出全部图（含未打开的），broken 的带说明且可删', async () => {});
test('打开未打开的图：加进 open', async () => {});
test('删除要二次确认；确认后调 DELETE，取消不发', async () => {});
test('删除当前图：先 flush 再 DELETE，之后 active 落到邻居', async () => {});
test('删除最后一张：进入空态（不自动新建）', async () => {});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/charts/all-charts.spec.tsx`
Expected: FAIL。

- [ ] **Step 3: 实现**

按 Interfaces。删除确认用现有的模态面（`Modal`/`useModalLayer`，与 `settings-dialog.tsx` 同一条路）。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/charts/all-charts.spec.tsx`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client packages/dsh-invest/tests/client/charts
git commit -m "feat(chart): all-charts dialog with a recoverable delete"
```

---

# Phase D · 版本与云端缝（PR 4）

## Task 17: `PUT /charts/:slug`（整份替换，更新用）

**Files:**
- Modify: `packages/dsh-invest/src/host/document/store.ts`（`DocumentStore` 增 `replace`）
- Modify: `packages/dsh-invest/src/host/charts/store.ts`（转发 + 写前备份进 `.trash`）
- Modify: `packages/dsh-invest/src/index.ts`（`PUT /charts/:slug`）
- Test: `packages/dsh-invest/tests/host/document/store.spec.ts`、`tests/host/charts/store.spec.ts`、`tests/host/charts/routes.spec.ts`

**Interfaces:**
- Produces：
  ```ts
  // DocumentStore 新增（与 commit 同一条写入纪律，但整份替换而不是浅合并）：
  replace(doc: ChartDocument, baseRevision: number): Promise<CommitResult>;
  // ChartsStore 新增：写前把旧 chart.json 复制进 .trash/{slug}-{ISO}/chart.json
  replace(slug: string, document: ChartDocument, baseRevision: number): Promise<CommitResult | undefined>;
  ```

- [ ] **Step 1: 写失败的用例**

```ts
test('replace：整份替换（旧字段不残留）、revision +1、旧文件进 .trash', async () => {});
test('replace：baseRevision 不对 → stale-revision，文件不动', async () => {});
test('replace：malformed / 版本不认识 → ChartsError，文件不动', async () => {});
test('PUT /charts/{slug}：200 { revision } / 409 / 404', async () => {});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`commit` 是浅合并，**不能**用来做整份替换。`replace` 与 `commit` 共用同一套私有写入路径（临时文件 → fsync → rename、写前重读目标对 revision、`not-implemented` 直接拒），只是把「基准文档 + 补丁」换成「传入的整份文档」，成功后 `revision = baseRevision + 1`。未知字段跟传入文档走（替换就是替换）；`.bak` 的既有纪律不变（覆盖前先备份），`.trash` 里那份是给用户看的「覆盖前的样子」。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src packages/dsh-invest/tests/host/charts
git commit -m "feat(charts): whole-document replace with a trash backup"
```

## Task 18: 云端缝与诚实的「探索布局」

**Files:**
- Create: `packages/dsh-invest/src/host/cloud/index.ts`
- Modify: `packages/dsh-invest/src/index.ts`（`cloud` extra + `GET /charts/explore`）
- Modify: `charts-menu.tsx` / `chart-tabs-page.tsx`（探索：点开后如实说明）
- Test: `tests/host/charts/routes.spec.ts`、`tests/client/charts/menu.spec.tsx`

**Interfaces:**
- Produces:
  ```ts
  export interface CloudProvider {
    versions(ids: readonly string[]): Promise<ReadonlyArray<{ id: string; version: string; updatedAt: number }>>;
    fetch(id: string): Promise<ChartDocument>;
  }
  export interface InvestHandlerExtras { cloud?: () => CloudProvider | undefined }
  ```
  `GET /charts/explore`：没有 `cloud` → 503 `not-implemented`，message 逐字：`探索布局需要云端服务（未接入）。`

- [ ] **Step 1: 写失败的用例**

```ts
test('没有云端：/charts/explore → 503 且 message 明说未接入', async () => {});
test('接上云端：/charts/explore 只投影 id/version/updatedAt（不泄露别的）', async () => {});
test('菜单里的「探索布局」点开显示同一句诚实说明，不假装在加载', async () => {});
```

- [ ] **Step 2: 跑用例确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts/routes.spec.ts tests/client/charts/menu.spec.tsx`
Expected: FAIL。

- [ ] **Step 3: 实现**

按 Interfaces；`cloud` 只定义接口，不做网络实现，不写假数据（`workspace-menu.tsx:4` 那条纪律的延续）。

- [ ] **Step 4: 跑用例确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/charts tests/client/charts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src packages/dsh-invest/tests
git commit -m "feat(charts): a cloud seam and an honest explore placeholder"
```

---

## Task 19: 收尾（文档 + 全链验证）

**Files:**
- Modify: `AGENTS.md`（布局小节加 `src/host/charts/`、`src/client/charts-api.ts`、`chart-tabs-page.tsx` 等；「界面目前会发两类请求」里的 `/chart` 改成 `/charts`）
- Modify: `docs/superpowers/specs/2026-10-21-chart-tabs-design.md`（状态从「待评审」改成「已实现」并追加一节「实现时的偏差」—— 只写真的发生了的偏差）

- [ ] **Step 1: 更新文档**

按上面两处改；不发散。

- [ ] **Step 2: 跑全链**

Run: `pnpm run check:all`
Expected: 全绿（pine 构建 → 核心 check:all → pine check:all）。若 `coverage` 因新增分支掉下来，补用例，不要调阈值。

- [ ] **Step 3: 验收自查（对着 spec §2 逐条打勾）**

手动过一遍：旧工作区首次打开（迁移+提示）；新建/切换/关闭/改名/复制/删除；导入朋友的图（含超 1 MB 与坏 JSON）；关掉重开 active 还在；`/chart` 已 404。

- [ ] **Step 4: 提交**

```bash
git add AGENTS.md docs/superpowers/specs/2026-10-21-chart-tabs-design.md
git commit -m "docs(charts): record the multi-chart layout and the shipped deviations"
```

---

## Task 20: e2e 点击、截图与文件级验证

**Files:**
- Create: `e2e/charts/helpers.ts`
- Create: `e2e/charts/01-tabs.spec.ts`
- Create: `e2e/charts/README.md`
- Create: `e2e/charts/fixtures/friend-chart.json`（一份带 `name`/`origin`/2 个指标/1 条画线的合法 `chart.json`）

**Interfaces:**
- Consumes: 已完成的前 19 个任务；`process.env.DSH_E2E_URL`、`process.env.DSH_E2E_WORKSPACE`（由 `scripts/e2e.mjs` 注入）。
- 行为轨道（一条故事，按顺序）：打开右栏 → 「投资」tab → 看到标签条（至少一张图，`+` 在）→ 点 `+` 新建 → 标签数 +1 且新 tab 是 active → 点回第一张（`aria-selected` 跟随、图表标题变回）→ 双击改名 → 点 `×` 关掉它（标签数 -1，**磁盘上目录还在**）→ 菜单「我的全部布局」里重新打开 → 导入 fixture → 新 tab 出现且确认页显示「脚本指标 2」→ 删除它 → 磁盘上进 `.trash` → 刷新页面 → active 仍是刚才那张。

- [ ] **Step 1: 写故事（先跑，预期红）**

`e2e/charts/01-tabs.spec.ts` 的断言骨架（选择器沿用 Task 12/13/14/16 的 DOM 契约）：

```ts
test('建/切/改/关/重开/导入/删除，刷新后 active 还在', async ({ page }, testInfo) => {
  await openChartTabs(page);                       // helpers：右栏 → 投资 tab
  const tabs = page.locator('.dsh-invest-chart-tabs [role="tab"]');
  const before = await tabs.count();
  expect(before).toBeGreaterThanOrEqual(1);

  await page.getByRole('button', { name: /新建布局|New layout/ }).first().click();
  await expect(tabs).toHaveCount(before + 1);
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  await page.screenshot({ path: testInfo.outputPath('tabs-created.png') });

  await tabs.first().click();
  await expect(page.locator('.dsh-invest-chart-tabs')).toContainText(/BTC|BINANCE/);
  await page.screenshot({ path: testInfo.outputPath('tabs-switched.png') });

  // 改名（双击 → 输入 → Enter）
  // 关闭：tabs 计数 -1；磁盘目录仍在（见下方文件断言）

  // 导入 fixture：setInputFiles → 确认页出现「脚本指标 2」→ 确认 → 新 tab

  // 删除：菜单 → 我的全部布局 → 删除 → 二次确认 → tabs 里消失

  // 刷新后 active 不变
  await page.reload();
  await expect(page.locator('.dsh-invest-chart-tabs [role="tab"][aria-selected="true"]')).toHaveCount(1);
});

test('关 tab 不删文件，删除真的进 .trash', async ({ page }) => {
  const root = join(process.env.DSH_E2E_WORKSPACE!, '.dsh-invest', 'charts');
  // 关 tab 后：readdir(root) 里仍有该 slug
  // 删除后：readdir(join(root, '.trash')) 里有以该 slug 开头的目录
});
```

- [ ] **Step 2: 跑，确认红**

Run: `pnpm run build:all && DSH_E2E_PATH=e2e/charts/01-tabs.spec.ts node scripts/e2e.mjs`
Expected: FAIL —— 标签条还不存在 / 选择器找不到（此时前 19 个任务应已完成，**若已绿说明测试没真的断言**）。

- [ ] **Step 3: 修到绿（只改测试与 helper，不改产品代码）**

如果一条断言需要产品改动才能过，那说明前 19 个任务有一处与参考图/DOM 契约不符：回到对应任务补用例再改代码，**不要**在这里改产品代码绕过。`helpers.ts` 只放「人真的会做的那几步」：打开右栏、切到投资 tab、等标签条出现。

- [ ] **Step 4: 跑绿并留下截图**

Run: `pnpm run build:all && DSH_E2E_PATH=e2e/charts/01-tabs.spec.ts node scripts/e2e.mjs`
Expected: PASS；`artifacts/e2e/html` 里能看到 `tabs-created.png` / `tabs-switched.png`。

- [ ] **Step 5: README 与提交**

`e2e/charts/README.md` 按 `e2e/watchlist/README.md` 的格式加一节用户故事表（行为轨迹 + 关键断言 + 截图名）。

```bash
git add e2e/charts
git commit -m "test(e2e): click through chart tabs, screenshots and file effects"
```

---

## Self-Review 记录（作者自查）

- **Spec coverage**：§7.2.1 视觉→T12/T14/T20；§10 e2e→T20；§3.1→T1；§3.2（索引不设 CAS）→T3/T5；§3.3 slug→T2；§3.4 布局→T4/T5；§3.5 映射→T5/T11；§4 迁移→T4/T5/T9；§5 Wire→T7/T8/T17；§6 Host→T5/T9；§7 Client→T10–T13；§7.1 一次一张 Vela→T13（key + 单挂载）；§7.2 交互→T12–T14/T16；§7.3 导入→T15；§8 云端→T18；§9 失败面→T5/T7/T13/T16；§10 测试→各任务 Step 1；§11 i18n/样式/文档→T12/T14/T19。
- **Step scan**：每个实现步骤都给了签名或行为约束；没有「处理好边界情况」这类空话。
- **Type consistency**：`ChartsStore.open` 在 T5 定义、T7/T9 使用；`documentsFor` 在 T10 定义、T11 使用；`ChartSummary` 在 T5 定义、T12/T13/T14/T16 使用；`registerFlush` 在 T11 定义、T13 使用。
- **Review Focus**：5 条各自落到 Task 用例（1→T10/T11，2→T5/T9，3→T13，4→T5/T7，5→T7/T15）。
- **Proportion**：本计划约为 spec 的 3 倍 —— 多出来的全部是 19 个任务的测试断言与签名（spec 刻意不写测试）。代码块只有两类：签名、测试；没有一段是实现体的转录。按 skill 的标准这是可接受的上限，若评审嫌长，先砍 Task 16 的用例（它的行为已被 Task 5/13 覆盖大半）。
