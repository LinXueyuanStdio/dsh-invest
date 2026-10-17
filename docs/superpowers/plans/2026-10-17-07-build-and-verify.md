# 07 · 构建、产物自检与发布实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: 用 `superpowers:subagent-driven-development` 逐 Task 执行。

**Goal:** 两个包都能构建、装得上、自检能拦住「esbuild 通过但运行时炸」的错。

**Architecture:** 构建配置集中在 `scripts/esbuild-config.mjs`；`dsh-invest-pine` 有自己的构建脚本但复用同一份 externals 清单；`verify.mjs` 加三组断言。

**Tech Stack:** esbuild、node:test 风格的 `scripts/verify*.mjs`、pnpm workspace。

**Spec:** [`docs/mvp/index.html`](../../mvp/index.html) §6.6（模块与许可证）。

## Global Constraints

- 浏览器产物的 externals 必须含 `react`、`react-dom`、`react/jsx-runtime`、`@deepseek-ai/*`。
- 两个包的 banner 都用各自包名（Desktop 校验 loader id）。
- `files` 是显式清单，`*.map` 不进 npm 包。
- 新包发布前必须过 `pnpm run check:all`。

## Review Focus

- 产物里 `require("react")` 存在（否则整份 react-dom 会被打进去）。
- `dsh-invest-pine/lib/client.js` 里**不出现** `dsh-invest/lib/client`（两半不互相引用）。
- `package.json` 的 `files` 与磁盘实际产物一致。
- AGPL 包被 MIT 包 `dependencies` 引用时报错。
- 构建时间戳在两端可对照。

---

### Task 1: 共享 externals 与构建配置

**Files:**
- Modify: `scripts/esbuild-config.mjs`
- Create: `packages/dsh-invest-pine/scripts/build.mjs`
- Test: `tests/build/config.spec.ts`

**Interfaces:**
- Produces: `CLIENT_EXTERNAL` 从核心包导出复用；`buildPine()` 产出 `packages/dsh-invest-pine/lib/{index,client}.js`。

- [ ] **Step 1: 写失败测试**：读配置断言 externals 四项齐全；banner 含 `dsh-invest-pine`。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现** 复用配置，避免复制粘贴。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "build(pine): reuse externals"`

---

### Task 2: 产物自检

**Files:**
- Modify: `scripts/verify.mjs`
- Test: `scripts/verify.mjs` 自身即测试（跑一次）

**Interfaces:**
- Produces: 三条新断言：核心产物含 `require("react")`；pine 产物不含核心路径；两包 `files` 与磁盘一致。

- [ ] **Step 1: 先让断言失败**（临时改 externals 去掉 react）
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 恢复并实现断言**
- [ ] **Step 4: 运行确认通过** — `pnpm --filter dsh-invest run verify`
- [ ] **Step 5: 提交** `git commit -m "verify: cross-package invariants"`

---

### Task 3: 许可证与发布清单

**Files:**
- Modify: `packages/dsh-invest-pine/package.json`、根 `README.md`
- Test: `tests/package.spec.ts`

**Interfaces:**
- Produces: 根 README 加一节「许可证边界」；pine 的 `files` 含 `LICENSE`。

- [ ] **Step 1: 写失败测试**：断言 pine 的 `files` 含 `LICENSE`，且核心 `dependencies` 不含 `dsh-invest-pine`。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "docs: license boundary"`

---

### Task 4: 全链路

**Files:**
- Modify: `.github/workflows/*.yml`
- Test: CI 本身

- [ ] **Step 1: 加 `pnpm --filter dsh-invest-pine run check:all`**
- [ ] **Step 2: 跑一次完整 CI**
- [ ] **Step 3: 提交** `git commit -m "ci: build both packages"`

## 完成定义

- `pnpm run check:all` + `pnpm --filter dsh-invest-pine run check:all` 全绿。
- `pnpm pack` 两个包，`tar -tzf` 里没有 `.map`、有 `LICENSE`。
