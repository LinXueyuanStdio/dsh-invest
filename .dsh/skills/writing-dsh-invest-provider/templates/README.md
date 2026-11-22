# 模板：一个可跑起来的 provider

`provider/` 是**能通过 `check:all` 的最小包**，抄自仓库里 10–14 份几乎逐字相同的文件
（`scripts/build.mjs`、`verify-pack.mjs`、`tsconfig*.json`、`vitest.config.ts`、
`locale/*.json`、`index.ts` 骨架、`tests/conformance.spec.ts`）。

```bash
cp -R .dsh/skills/writing-dsh-invest-provider/templates/provider/. \
      integrations/dsh-invest-provider-acme/
```

## 1 · 复制后必须改的 5 处

| # | 改什么 | 在哪 |
|---|---|---|
| 1 | `__slug__` → 你的 slug（小写、`[a-z0-9-]`，同时是包名后缀） | 全部文件 |
| 2 | `__display_zh__` / `__display_en__` → 双语展示名 | `locale/*.json`、`src/shared/manifest.ts` |
| 3 | `MARKERS` → **每个数据面至少一个**上游标记（域名 + 关键路径 + 上游字段名） | `scripts/build.mjs` |
| 4 | manifest 的 TODO：market family、`symbols.matches`、`clock`、`pageSize`、真实端点与解析 | `src/shared/manifest.ts` |
| 5 | 删掉 `src/index.guarded.ts`（或删掉 `index.ts` 并把它改名）—— 两个入口只留一个 | `src/` |

```bash
# 机械替换（逐处核对 diff，不要盲信）
grep -rln '__slug__\|__display_zh__\|__display_en__\|__MARKER_' . \
  | xargs sed -i '' -e 's/__slug__/acme/g' -e 's/__display_zh__/Acme 行情/g' -e 's/__display_en__/Acme quotes/g'
```

## 2 · 还要从现有包拷四份文件

模板不放它们，因为它们是**每个包自己的事**：

- `LICENSE`（provider 默认 MIT 全文）
- `THIRD-PARTY-NOTICES.md`（上游数据来源、许可、ToS；公开端点要写「借用」）
- `README.md`（源、市场、周期、复权、凭据、限速、已知限制）
- `CHANGELOG.md`（写用户能感知的行为）

`verify-pack.mjs` 会检查 `LICENSE` 与 `README.md`/`CHANGELOG.md`/`THIRD-PARTY-NOTICES.md`
在包里 —— 少了会红。

## 3 · 文件清单与它的判据

| 文件 | 判据 |
|---|---|
| `package.json` | 核心是 `workspace:^` peer；无运行期 `dependencies`；`files` 不含 `*.map`/`src`/`tests`/`scripts` |
| `cordis.patch.yml` | `id` === `name` === 包名；形状只有 `- insert:` / `- id:` / `name:` |
| `tsconfig.json` | 三条 paths；`types: []`；`verbatimModuleSyntax` |
| `tsconfig.tests.json` | 只补 `types: ["node"]` |
| `vitest.config.ts` | `dsh-invest/testing` 的 **alias**（不含它时测试会去读未构建的 `lib/`） |
| `scripts/build.mjs` | 四类自检：产物非空/包名/`.map`、无运行期核心 import、核心标记没被打进来、`MARKERS` 全在 |
| `scripts/verify-pack.mjs` | `pnpm pack --dry-run` 核对清单与包内容 |
| `locale/{zh,en}.json` | `{ meta: { title, description } }` |
| `src/index.ts` | `name` / `inject = ['invest']` / `apply` 里 `ctx.effect(provideVenues)` |
| `src/index.guarded.ts` | 同上 + logger 探测 + 注册失败降级（二选一） |
| `src/shared/manifest.ts` | 一个真能跑的 history 切面：取尾分页、空页合法、日线 `00:00 UTC` |
| `tests/conformance.spec.ts` | `describeVenue` 的 12 条检查 |

**模板刻意不含**：catalog、snapshot、detail、stream、lake、execution、dataset、
providerConfig、客户端半、执行会话页签。每一个都是「按需加」，规则在各 reference 篇里 ——
一次给你一个七切面的空壳只会诱导你声明没实现的能力。执行会话页签见 [`../references/10-client.md`](../references/10-client.md) §11 与 `packages/dsh-invest-executor-context`。

## 4 · 复制之后还要接线（漏了就是「装上了像没装」）

1. 根 `package.json`：把包名加进 **`build:all` 和 `check:all` 两条**过滤链。
2. `apps/dsh-invest-workbench`：`dependencies` 一行 + `cordis.patch.yml` 一行（双向）。
3. `pnpm install`（更新锁文件）。
4. 要 e2e 就再加故事 + `scripts/e2e.mjs` 常量 + CI 的 `SUITES`。

细节与「为什么」见 [`../references/02-package.md`](../references/02-package.md)。

## 5 · 验证顺序

```bash
pnpm --filter dsh-invest-provider-<slug> exec vitest run tests/conformance.spec.ts
pnpm --filter dsh-invest-provider-<slug> run check:all
DSH_E2E_PATH=e2e/providers pnpm run e2e     # 真实页面
```

## 6 · 一个提醒

模板里的 `src/shared/manifest.ts` 有一个**返回空数组的解析器**和一个**假端点**。
它存在的意义是让包先跑通，不是让你只改字符串就发布。发布前把
[`../references/03-venue.md`](../references/03-venue.md) §5 的校验清单和
[`../references/checklists/01-data-source.md`](../references/checklists/01-data-source.md)
逐条过一遍。
