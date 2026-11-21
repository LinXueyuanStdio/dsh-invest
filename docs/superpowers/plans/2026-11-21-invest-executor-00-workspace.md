# Executor Workspace and Package Skeletons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the 13 new executor packages first-class pnpm workspace members without moving `packages/dsh-invest` or touching the five existing `dsh-invest-*` packages.

**Architecture:** Add one workspace glob for nested package groups, then create thin package skeletons (manifest + tsconfig + vitest config) under `packages/core`, `packages/session`, `packages/client`, and `packages/api`. Source code is added by later package plans; this plan only makes the packages discoverable and testable.

**Tech Stack:** pnpm 11 workspace globs, TypeScript 7 (`tsc --noEmit`), Vitest 3, Node `^22.19.0 || >=24.0.0`.

**Spec:** `docs/invest/index.html` §13.0/§13.1/§13.4.

## Global Constraints

- `packages/dsh-invest` stays at its current path; do not move it to `packages/core/`.
- Existing `packages/dsh-invest-{asset,home,market,pine,watchlist}` and all `integrations/dsh-invest-provider-*` packages stay where they are.
- Add `packages/*/*` while keeping `packages/*`; do not remove the existing glob.
- All new packages are `private: true`, `type: module`, version `0.1.0`; publish decisions are deferred.
- No payment/venue credentials, no network calls, no new host peer dependencies in this plan.
- New packages use `.ts` extension imports and `verbatimModuleSyntax`.
- Each package plan declares its own `dependencies`/`peerDependencies` in its first task; the 00 skeleton intentionally starts with none. A package that imports another workspace package must add it as `workspace:*` before the test can run.
- These packages are private workspace packages: export `./src/index.ts` (and `./contract` where noted) so Vitest can import package names without a build. A publishable `lib` build is out of scope for these plans.
- Do not install dependencies beyond `typescript`, `vitest`, and `@types/node` (client packages also need React devDeps); this plan creates manifests only.

## Review Focus

- A nested package must be visible to `pnpm -r list`; a package that is not a workspace member must fail the layout test, not silently disappear.
- Adding `packages/*/*` must not duplicate or hide the existing `packages/*` members.
- `packages/dsh-invest` must still resolve at its old path; a test must pin the path.
- Every skeleton must be runnable (`pnpm --filter <name> exec vitest run`) before it has source.
- The 13 names must be exactly the names the other plans import; a typo is a cross-plan dead reference.

---

### Task 1: Nested workspace glob

**Files:**
- Modify: `pnpm-workspace.yaml`
- Test: `packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts`

**Interfaces:**
- Consumes: existing root workspace config.
- Produces: `packages/*/*` glob; existing `packages/*`, `integrations/*`, `apps/*` unchanged.

- [ ] **Step 1: Write the failing test**

```ts
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../../..');

describe('executor workspace layout', () => {
  it('includes one nested package group and keeps the flat packages group', async () => {
    const yaml = await readFile(join(root, 'pnpm-workspace.yaml'), 'utf8');
    expect(yaml).toContain("- 'packages/*'");
    expect(yaml).toContain("- 'packages/*/*'");
  });

  it('keeps packages/dsh-invest at the flat path', async () => {
    const pkg = JSON.parse(await readFile(join(root, 'packages/dsh-invest/package.json'), 'utf8'));
    expect(pkg.name).toBe('dsh-invest');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-workspace-layout.spec.ts`
Expected: FAIL — `packages/*/*` is absent.

- [ ] **Step 3: Implement the glob**

Add `- 'packages/*/*'` next to the existing `- 'packages/*'` in `pnpm-workspace.yaml`; keep the comments about integrations/apps.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-workspace-layout.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add pnpm-workspace.yaml packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts
git commit -m "chore(executor): allow nested workspace packages"
```

---

### Task 2: Thirteen package skeletons

**Files:**
- Create: `packages/core/dsh-invest-executor/package.json`
- Create: `packages/core/dsh-invest-executor-loop/package.json`
- Create: `packages/session/dsh-invest-executor-session/package.json`
- Create: `packages/session/dsh-invest-executor-session-format/package.json`
- Create: `packages/session/dsh-invest-executor-session-persistence/package.json`
- Create: `packages/session/dsh-invest-executor-session-persistence-jsonl/package.json`
- Create: `packages/session/dsh-invest-executor-session-projection/package.json`
- Create: `packages/session/dsh-invest-executor-session-title/package.json`
- Create: `packages/client/dsh-invest-executor-session-ui/package.json`
- Create: `packages/client/dsh-invest-executor-action-ui/package.json`
- Create: `packages/client/dsh-invest-executor-ticket/package.json`
- Create: `packages/api/dsh-invest-executor-bridge/package.json`
- Create: `packages/api/dsh-invest-executor-api/package.json`
- Create: one `src/index.ts` per package (`export {};` until the owning plan)
- Create: one `tsconfig.json` per package (Node packages: no `jsx`; client packages: `jsx: react-jsx`, DOM libs)
- Create: one `vitest.config.ts` per package (`test.include: ['tests/**/*.spec.ts']`; client packages add `environment: 'jsdom'`)
- Test: extend `packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts`

**Interfaces:**
- Produces: 13 package names exactly:
  - `dsh-invest-executor`
  - `dsh-invest-executor-loop`
  - `dsh-invest-executor-session`
  - `dsh-invest-executor-session-format`
  - `dsh-invest-executor-session-persistence`
  - `dsh-invest-executor-session-persistence-jsonl`
  - `dsh-invest-executor-session-projection`
  - `dsh-invest-executor-session-title`
  - `dsh-invest-executor-session-ui`
  - `dsh-invest-executor-action-ui`
  - `dsh-invest-executor-ticket`
  - `dsh-invest-executor-bridge`
  - `dsh-invest-executor-api`
- Each manifest has `private: true`, `version: "0.1.0"`, `type: "module"`, `scripts.test: "vitest run"`, `scripts.typecheck: "tsc --noEmit -p tsconfig.json"`, and a `src/index.ts` placeholder exporting `{}`.

- [ ] **Step 1: Write the failing test**

Add a table-driven case:

```ts
const newPackages = [
  'packages/core/dsh-invest-executor',
  'packages/core/dsh-invest-executor-loop',
  'packages/session/dsh-invest-executor-session',
  'packages/session/dsh-invest-executor-session-format',
  'packages/session/dsh-invest-executor-session-persistence',
  'packages/session/dsh-invest-executor-session-persistence-jsonl',
  'packages/session/dsh-invest-executor-session-projection',
  'packages/session/dsh-invest-executor-session-title',
  'packages/client/dsh-invest-executor-session-ui',
  'packages/client/dsh-invest-executor-action-ui',
  'packages/client/dsh-invest-executor-ticket',
  'packages/api/dsh-invest-executor-bridge',
  'packages/api/dsh-invest-executor-api',
] as const;

it('discovers all executor packages with runnable manifests', async () => {
  for (const dir of newPackages) {
    const pkg = JSON.parse(await readFile(join(root, dir, 'package.json'), 'utf8'));
    expect(pkg.private).toBe(true);
    expect(pkg.scripts.test).toBe('vitest run');
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-workspace-layout.spec.ts`
Expected: FAIL — package manifests do not exist.

- [ ] **Step 3: Create the skeletons**

Each manifest follows:

```json
{
  "name": "dsh-invest-executor",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": { ".": { "types": "./src/index.ts", "import": "./src/index.ts" } },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit -p tsconfig.json"
  },
  "devDependencies": {
    "@types/node": "^22.20.5",
    "typescript": "^7.0.2",
    "vitest": "^3.2.4"
  }
}
```

Client packages additionally get `"peerDependencies": { "react": "^18.3.1", "react-dom": "^18.3.1" }` and devDeps `@types/react`, `@types/react-dom`, `jsdom`. Each `src/index.ts` is `export {};` until its package plan.

- [ ] **Step 4: Run test and workspace listing**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-workspace-layout.spec.ts`
Expected: PASS.
Run: `pnpm -r list --depth -1`
Expected: the 13 names appear; `dsh-invest` stays present.

- [ ] **Step 5: Commit**

```bash
git add pnpm-workspace.yaml packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts packages/core packages/session packages/client packages/api
git commit -m "chore(executor): scaffold nested workspace packages"
```
