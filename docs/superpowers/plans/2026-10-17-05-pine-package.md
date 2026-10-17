# 05 · `dsh-invest-pine` 包实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: 用 `superpowers:subagent-driven-development` 逐 Task 执行。

**Goal:** 把 Pine 的两个适配器装进一个 **AGPL-3.0** 的独立包，让核心在没有它时照常工作。

**Architecture:** 这个包是一个完整的 DSH 插件（host + client 两半）。两半都只做一件事：往 `investEngines` 注册一个 `language: 'pine'` 的引擎。

**Tech Stack:** TypeScript、`@luxalgo/vela-pinets`（AGPL-3.0-only）、`pinets`（AGPL-3.0）、esbuild。

**Spec:** [`docs/mvp/index.html`](../../mvp/index.html) §10（脚本与引擎）、§5 的许可证边界。

## Global Constraints

- 包名 `dsh-invest-pine`；`license: "AGPL-3.0-only"`；仓库根仍是 MIT。
- **核心包永不 import 本包**；本包通过 `peerDependencies` 里的 `dsh-invest` 只取类型。
- `pinets` 是 peer（不 bundle），`@luxalgo/vela-pinets` 是 dependency。
- 本包的浏览器产物独立成 `lib/client.js`，与核心的产物互不引用。

## Review Focus

- 不装本包时，画布与画线照常，只有脚本动作回 `engine-missing`。
- 装了但 Pine 编译失败时，错误必须带行号。
- `PineWorkerEngine` 在 CSP 挡住 `blob:` 时退回主线程且不重复注册。
- 两个引擎对同一脚本、同一批 bar 输出的 `plots[].title` 与长度一致。
- 卸载本包后，注册表里不再有 `pine`。

---

### Task 1: 包骨架与许可证

**Files:**
- Create: `packages/dsh-invest-pine/package.json`, `LICENSE`, `README.md`, `tsconfig.json`
- Test: `tests/package.spec.ts`

**Interfaces:**
- Produces: `package.json` 关键字段：`name: dsh-invest-pine`、`license: AGPL-3.0-only`、`exports: { ".": …, "./client": … }`、`peerDependencies: { "dsh-invest": "…", "pinets": ">=0.11" }`、`dsh.client.platform: "web"`。

- [ ] **Step 1: 写失败测试**：读 `package.json`，断言 `license` 与 `peerDependencies` 存在且核心不在 `dependencies`。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现** 包骨架；`LICENSE` 放 AGPL-3.0 全文；`README` 第一行写明「本包是 AGPL-3.0，与 MIT 的核心分开分发」。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "feat(pine): package skeleton with AGPL license"`

---

### Task 2: 客户端引擎适配器

**Files:**
- Create: `packages/dsh-invest-pine/src/client/index.ts`, `src/client/engine.ts`
- Test: `packages/dsh-invest-pine/tests/engine.spec.ts`（stub 掉 vela-pinets）

**Interfaces:**
- Produces: `createPineEngine({ worker?: boolean }): InvestEngine`，`capabilities = { incremental: true, visibleRange: true, inputs: true }`；`run(script, bars, opts)` 返回 `EngineOutput`。

- [ ] **Step 1: 写失败测试**：`run` 把 vela-pinets 的 plots 映射成 `{ title, color, values }`；带 `signal` 时能中止。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现**：优先 `PineWorkerEngine`，构造失败（CSP/Blob）时回退 `PineEngine` 并 `warn` 一次。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "feat(pine): client engine adapter"`

---

### Task 3: 宿主引擎适配器

**Files:**
- Create: `packages/dsh-invest-pine/src/host/engine.ts`, `src/index.ts`
- Test: `packages/dsh-invest-pine/tests/host-engine.spec.ts`

**Interfaces:**
- Produces: `run(script, bars, opts)` 用 `pinets` 直接跑；`side: 'host'`。

- [ ] **Step 1: 写失败测试**：给定 10 根固定 bar 与 `plot(close)`，输出长度 10、最后一项等于最后一根收盘价。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现**：`new PineTS(bars)` → `run(source)`；把 `plots` 映射成同一形状。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "feat(pine): host batch engine"`

---

### Task 4: 注册与卸载

**Files:**
- Modify: `packages/dsh-invest-pine/src/client/index.ts`, `src/index.ts`
- Test: `packages/dsh-invest-pine/tests/register.spec.ts`

**Interfaces:**
- Produces: 两半都 `ctx.inject(['investEngines'], ctx => ctx.effect(() => ctx.investEngines.register(engine), 'pine:<side>'))`。

- [ ] **Step 1: 写失败测试**：`apply` 后注册表有 `pine`；`dispose` 后没有；服务缺席时不抛错、只 warn。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现** 动态 inject（不用静态 `inject`，避免挡住启动）。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "feat(pine): register into investEngines"`

## 完成定义

- `pnpm --filter dsh-invest-pine test` 全绿。
- 不装本包时跑核心的 `chart.apply_script`，得到 `engine-missing`。
