# Executor Workspace and Package Skeletons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the 14 new executor packages first-class pnpm workspace members, with runnable manifests, TypeScript projects, Vitest projects, and a committed lockfile, without moving `packages/dsh-invest` or touching the five existing `dsh-invest-*` packages.

**Architecture:** Add one nested workspace glob (`packages/*/*`), then create thin package skeletons under `packages/core`, `packages/session`, `packages/client`, and `packages/api` — fourteen of them, including `packages/core/dsh-invest-executor-clock`. Every manifest exports `./src/index.ts` directly, so later plans and Vitest import package names without a build step. No source code is written here; this plan only makes the packages discoverable, typecheckable, and testable.

**Tech Stack:** pnpm 11.8.0 workspace globs, TypeScript 7.0.2 (`tsc --noEmit`), Vitest 3.2.4, Node `^22.19.0 || >=24.0.0`, React 18.3 for the three client packages.

**Spec:** `docs/invest/index.html` §06.1 (clock: one per session, `header.clock.schedule`, 16 event groups), §13.1 (14 new packages including `core/dsh-invest-executor-clock`), §13.4 (step 0). The 2026-11-21 changelog is explicit: "新建包总数 14；loop 依赖 core-clock，clock 先于 loop". The clock is an ordinary node package in every respect this plan covers; only its dependency edge is deferred to `08-core-clock`.

## Global Constraints

- `packages/dsh-invest` stays at its current path. Do not move it to `packages/core/`.
- `packages/dsh-invest-{asset,home,market,pine,watchlist}` and every `integrations/dsh-invest-provider-*` package stay where they are.
- Add `packages/*/*` while keeping `packages/*`; do not remove or reorder the existing entries.
- The root `package.json` must not gain a `workspaces` field; `pnpm-workspace.yaml` remains the only member list.
- All 14 new packages are `"private": true`, `"version": "0.1.0"`, `"type": "module"`, and export `./src/index.ts` (plus `./contract` for `dsh-invest-executor`). No `lib/` build or `files` list exists in these packages.
- A package that imports another workspace package declares it as `"workspace:*"` and imports it by package name; relative imports may not cross a package root.
- The clock skeleton is the same shape as the other node packages but declares **no** `dependencies` and no `peerDependencies`: its real edge is `dsh-invest-executor-session-format` + `@deepseek-ai/dsh-util-time` (spec §13.1), and `08-core-clock` declares it when that package is filled in. A skeleton that guesses here would become a second source of truth for that edge.
- Do not add runtime dependencies in this plan. The only devDependencies are `typescript ^7.0.2`, `vitest ^3.2.4`, `@types/node ^22.20.5`; client packages additionally get React devDeps.
- Run every command from the repository root. Tests are always run through `pnpm --filter <package-name> exec vitest run ...`; the root has no Vitest install and `npx vitest` would download a different one.
- After editing any manifest, run `pnpm install` at the root and commit the updated `pnpm-lock.yaml`. The lockfile is the evidence that each package is a workspace member with its own linked `node_modules`.
- Compiler flags are copied verbatim from `packages/dsh-invest/tsconfig.json`: `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noEmit`, `isolatedModules`, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `moduleResolution: "bundler"`, `module: "ESNext"`, `target: "ES2022"`.
- No payment or venue credentials, no network calls, and no product source code in this plan.

## Review Focus

- A nested package that is not a workspace member must fail the lockfile-importer test, not disappear silently.
- Adding `packages/*/*` must not hide or duplicate the existing flat `packages/*` members; `pnpm -r list` must show both groups.
- `packages/dsh-invest` must still resolve at its old path, and its package name must remain `dsh-invest`.
- A manifest whose `exports` points at `lib/` would make Vitest import a file that this plan never builds; every export must point at an existing `src/` file.
- The clock skeleton must ship no `dependencies`/`peerDependencies` at this stage; after `08-core-clock` it may add only `dsh-invest-executor-session-format` and `@deepseek-ai/dsh-util-time`. Its `exports` must still point at `src/index.ts` — plan 14 imports it by name, so a skeleton that guesses a dep or a `lib/` path breaks the first consumer.
- `dsh-invest-executor/contract` is imported by plan 14 and filled by plan 07; the subpath and its placeholder file must exist before either plan runs.
- A client package typechecked as a Node package would reject `jsx`/DOM code later; the three client skeletons must already declare `jsx: "react-jsx"` and the DOM libs.

---

## File Structure

| Path | Create / Modify | Responsibility | Public surface |
|---|---|---|---|
| `pnpm-workspace.yaml` | modify | Declare the nested `packages/*/*` member group while keeping the flat group | — |
| `pnpm-lock.yaml` | modify (generated) | Prove each new package is an installed importer | — |
| `packages/core/dsh-invest-executor/` | create | Package skeleton; plan 07 fills it | `.` → `src/index.ts`; `./contract` → `src/contract.ts` |
| `packages/core/dsh-invest-executor-loop/` | create | Package skeleton; plan 08 fills it | `.` → `src/index.ts` |
| `packages/core/dsh-invest-executor-clock/` | create | Package skeleton; `08-core-clock` fills it (spec §06.1) | `.` → `src/index.ts` |
| `packages/session/dsh-invest-executor-session/` | create | Package skeleton; plan 04 fills it | `.` → `src/index.ts` |
| `packages/session/dsh-invest-executor-session-format/` | create | Package skeleton; plan 01 fills it | `.` → `src/index.ts` |
| `packages/session/dsh-invest-executor-session-persistence/` | create | Package skeleton; plan 02 fills it | `.` → `src/index.ts` |
| `packages/session/dsh-invest-executor-session-persistence-jsonl/` | create | Package skeleton; plan 03 fills it | `.` → `src/index.ts` |
| `packages/session/dsh-invest-executor-session-projection/` | create | Package skeleton; plan 05 fills it | `.` → `src/index.ts` |
| `packages/session/dsh-invest-executor-session-title/` | create | Package skeleton; plan 06 fills it | `.` → `src/index.ts` |
| `packages/client/dsh-invest-executor-session-ui/` | create | Package skeleton; plan 13 fills it | `.` → `src/index.ts` |
| `packages/client/dsh-invest-executor-action-ui/` | create | Package skeleton; plan 12 fills it | `.` → `src/index.ts` |
| `packages/client/dsh-invest-executor-ticket/` | create | Package skeleton; plan 11 fills it | `.` → `src/index.ts` |
| `packages/api/dsh-invest-executor-bridge/` | create | Package skeleton; plan 09 fills it | `.` → `src/index.ts` |
| `packages/api/dsh-invest-executor-api/` | create | Package skeleton; plan 10 fills it | `.` → `src/index.ts` |
| `packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts` | create | Pin the workspace glob, all 14 manifests, tsconfig/Vitest configs, and lockfile importers | Vitest host project |
| `packages/session/dsh-invest-executor-session-format/tests/smoke.spec.ts` | create | Prove a nested package can run its own Vitest project | Vitest node project |

Each of the 14 package directories contains exactly: `package.json`, `tsconfig.json`, `tsconfig.tests.json`, `vitest.config.ts`, `src/index.ts` (plus `src/contract.ts` for `dsh-invest-executor`). Files are created by the task named below.

**Dependency direction after all plans land** (no cycle is allowed):

```
api        → core, session, bridge
client     → api (+ client siblings composed by plan 13)
core       → session/format, session/persistence, session/projection
core-loop  → core, session, clock
session    → session/format, session/persistence
persistence-jsonl → session/persistence, session/format
persistence → session/format (types only)
format     → nothing
clock      → session/format, @deepseek-ai/dsh-util-time (declared by 08-core-clock; the skeleton declares nothing)
```

`core-loop → clock` and `clock → session/format` follow spec §13.1 / §06.1 / the 2026-11-21 changelog ("loop 依赖 core-clock，clock 先于 loop"); plan 08 and `08-core-clock` must declare those edges themselves — this plan only creates the directory and must not pre-install them. The exact clock/loop/port contract that the host wiring consumes is quoted in plan 14's **Prerequisites** section.

---

### Task 1: Nested workspace glob

**Files:**
- Modify: `pnpm-workspace.yaml`
- Test: `packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts` (create)

**Interfaces:**
- Consumes: the existing root workspace config.
- Produces: the `packages/*/*` glob; `packages/*`, `integrations/*`, and `apps/*` remain unchanged.

- [ ] **Step 1: Write the failing test**

```ts
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const root = join(import.meta.dirname, '../../../..');

test('workspace includes the nested package group and keeps the flat group', async () => {
  const yaml = await readFile(join(root, 'pnpm-workspace.yaml'), 'utf8');
  expect(yaml).toContain("- 'packages/*'");
  expect(yaml).toContain("- 'packages/*/*'");
});

test('packages/dsh-invest stays at the flat path', async () => {
  const pkg = JSON.parse(
    await readFile(join(root, 'packages/dsh-invest/package.json'), 'utf8'),
  ) as { name?: string };
  expect(pkg.name).toBe('dsh-invest');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-workspace-layout.spec.ts`

Expected: FAIL — `expected '...' to contain "- 'packages/*/*'"`. The second test passes.

- [ ] **Step 3: Add the glob**

Insert `- 'packages/*/*'` immediately below `- 'packages/*'` in `pnpm-workspace.yaml`, with a short comment: nested layer groups (`core/`, `session/`, `client/`, `api/`). Keep the existing comments and the `integrations/*` / `apps/*` entries exactly as they are.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-workspace-layout.spec.ts`

Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add pnpm-workspace.yaml packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts
git commit -m "chore(executor): allow nested workspace packages"
```

---

### Task 2: Fourteen manifests and source placeholders

**Files:**
- Create: `packages/core/dsh-invest-executor/{package.json,src/index.ts,src/contract.ts}`
- Create: `packages/core/dsh-invest-executor-loop/{package.json,src/index.ts}`
- Create: `packages/core/dsh-invest-executor-clock/{package.json,src/index.ts}`
- Create: `packages/session/dsh-invest-executor-session/{package.json,src/index.ts}`
- Create: `packages/session/dsh-invest-executor-session-format/{package.json,src/index.ts}`
- Create: `packages/session/dsh-invest-executor-session-persistence/{package.json,src/index.ts}`
- Create: `packages/session/dsh-invest-executor-session-persistence-jsonl/{package.json,src/index.ts}`
- Create: `packages/session/dsh-invest-executor-session-projection/{package.json,src/index.ts}`
- Create: `packages/session/dsh-invest-executor-session-title/{package.json,src/index.ts}`
- Create: `packages/client/dsh-invest-executor-session-ui/{package.json,src/index.ts}`
- Create: `packages/client/dsh-invest-executor-action-ui/{package.json,src/index.ts}`
- Create: `packages/client/dsh-invest-executor-ticket/{package.json,src/index.ts}`
- Create: `packages/api/dsh-invest-executor-bridge/{package.json,src/index.ts}`
- Create: `packages/api/dsh-invest-executor-api/{package.json,src/index.ts}`
- Test: extend `packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts`

**Interfaces:**
- Consumes: Task 1's nested glob.
- Produces: exactly these 14 package names, each equal to its directory basename:
  `dsh-invest-executor`, `dsh-invest-executor-loop`, `dsh-invest-executor-clock`,
  `dsh-invest-executor-session`,
  `dsh-invest-executor-session-format`, `dsh-invest-executor-session-persistence`,
  `dsh-invest-executor-session-persistence-jsonl`, `dsh-invest-executor-session-projection`,
  `dsh-invest-executor-session-title`, `dsh-invest-executor-session-ui`,
  `dsh-invest-executor-action-ui`, `dsh-invest-executor-ticket`,
  `dsh-invest-executor-bridge`, `dsh-invest-executor-api`.

- [ ] **Step 1: Write the failing test**

Append to `executor-workspace-layout.spec.ts`:

```ts
const executorPackages = [
  'packages/core/dsh-invest-executor',
  'packages/core/dsh-invest-executor-loop',
  'packages/core/dsh-invest-executor-clock',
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

type Manifest = {
  name?: string;
  version?: string;
  private?: boolean;
  type?: string;
  exports?: Record<string, { types?: string; import?: string }>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

test('all 14 executor manifests are private source-exporting packages', async () => {
  const names = new Set<string>();
  for (const dir of executorPackages) {
    const pkg = JSON.parse(await readFile(join(root, dir, 'package.json'), 'utf8')) as Manifest;
    const expectedName = dir.split('/').at(-1);
    expect(pkg.name, dir).toBe(expectedName);
    expect(names.has(pkg.name!), dir).toBe(false);
    names.add(pkg.name!);
    expect(pkg.private, dir).toBe(true);
    expect(pkg.version, dir).toBe('0.1.0');
    expect(pkg.type, dir).toBe('module');
    expect(pkg.scripts?.test, dir).toBe('vitest run');
    expect(pkg.scripts?.typecheck, dir).toBe(
      'tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.tests.json',
    );
    expect(pkg.exports?.['.']?.import, dir).toBe('./src/index.ts');
    expect(pkg.exports?.['.']?.types, dir).toBe('./src/index.ts');
    await readFile(join(root, dir, 'src/index.ts'), 'utf8');
  }
  expect(names.size).toBe(14);
});

test('the clock skeleton only carries its two declared edges', async () => {
  const pkg = JSON.parse(
    await readFile(join(root, 'packages/core/dsh-invest-executor-clock/package.json'), 'utf8'),
  ) as Manifest;
  expect(pkg.exports?.['.']?.import).toBe('./src/index.ts');
  const allowed = new Set(['dsh-invest-executor-session-format', '@deepseek-ai/dsh-util-time']);
  for (const name of Object.keys(pkg.dependencies ?? {})) expect(allowed.has(name)).toBe(true);
  expect(pkg.peerDependencies ?? {}).toEqual({});
});

test('dsh-invest-executor exposes the contract-only subpath used by plan 14', async () => {
  const pkg = JSON.parse(
    await readFile(join(root, 'packages/core/dsh-invest-executor/package.json'), 'utf8'),
  ) as Manifest;
  expect(pkg.exports?.['./contract']?.import).toBe('./src/contract.ts');
  expect(pkg.exports?.['./contract']?.types).toBe('./src/contract.ts');
  await readFile(join(root, 'packages/core/dsh-invest-executor/src/contract.ts'), 'utf8');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-workspace-layout.spec.ts`

Expected: FAIL — `ENOENT: no such file or directory, open '.../packages/core/dsh-invest-executor/package.json'`.

- [ ] **Step 3: Create the manifests and placeholders**

Every non-client manifest is exactly this shape (replace `name`):

```json
{
  "name": "dsh-invest-executor-session-format",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": {
    ".": { "types": "./src/index.ts", "import": "./src/index.ts" }
  },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.tests.json"
  },
  "devDependencies": {
    "@types/node": "^22.20.5",
    "typescript": "^7.0.2",
    "vitest": "^3.2.4"
  }
}
```

`packages/core/dsh-invest-executor/package.json` additionally contains:

```json
"./contract": { "types": "./src/contract.ts", "import": "./src/contract.ts" }
```

inside `exports`. The three `packages/client/*` manifests add:

```json
"peerDependencies": { "react": "^18.3.1", "react-dom": "^18.3.1" },
"devDependencies": {
  "@types/node": "^22.20.5",
  "@types/react": "^18.3.12",
  "@types/react-dom": "^18.3.1",
  "jsdom": "^26.1.0",
  "react": "^18.3.1",
  "react-dom": "^18.3.1",
  "typescript": "^7.0.2",
  "vitest": "^3.2.4"
}
```

Every `src/index.ts` contains exactly `export {};`, and `packages/core/dsh-invest-executor/src/contract.ts` also contains `export {};`. Later plans replace these placeholder files; they are the only files this plan puts under `src/`.

`packages/core/dsh-invest-executor-clock/package.json` is the same non-client manifest, with `"name": "dsh-invest-executor-clock"`, `exports["."]` pointing at `./src/index.ts`, and **no** `dependencies` or `peerDependencies` key at all (the two clock edges arrive only with `08-core-clock`). Its real dependency edge per spec §13.1 — `dsh-invest-executor-session-format` and `@deepseek-ai/dsh-util-time`, with the clock's event sink typed from the format package (see plan 14's **Prerequisites**) — is declared by `08-core-clock` when that package is filled in. Do not pre-install it here, and do not add a `./contract` subpath to this package.

Do not run `pnpm add`; these manifests are hand-written so the version ranges match the rest of the repository.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-workspace-layout.spec.ts`

Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/core packages/session packages/client packages/api packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts
git commit -m "chore(executor): scaffold nested workspace packages"
```

---

### Task 3: TypeScript and Vitest projects

**Files:**
- Create: `packages/core/dsh-invest-executor/tsconfig.json`
- Create: `packages/core/dsh-invest-executor/tsconfig.tests.json`
- Create: `packages/core/dsh-invest-executor/vitest.config.ts`
- Create: the same three files in the other 13 package directories
- Create: `packages/session/dsh-invest-executor-session-format/tests/smoke.spec.ts`
- Test: extend `packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts`

**Interfaces:**
- Consumes: Task 2's manifests and `src/index.ts` placeholders.
- Produces: per-package `typecheck` and `test` scripts that run without a build:
  - node packages: `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.tests.json`, `vitest run`
  - client packages: the same scripts, with `jsx` and DOM libs enabled.

- [ ] **Step 1: Write the failing test**

Append to `executor-workspace-layout.spec.ts`:

```ts
type TsConfig = {
  compilerOptions?: Record<string, unknown>;
  include?: string[];
};

test('every node executor package has a strict tsconfig and a matching tests project', async () => {
  for (const dir of executorPackages.filter((path) => !path.startsWith('packages/client/'))) {
    const nodeConfig = JSON.parse(await readFile(join(root, dir, 'tsconfig.json'), 'utf8')) as TsConfig;
    expect(nodeConfig.compilerOptions?.strict, dir).toBe(true);
    expect(nodeConfig.compilerOptions?.noEmit, dir).toBe(true);
    expect(nodeConfig.compilerOptions?.allowImportingTsExtensions, dir).toBe(true);
    expect(nodeConfig.compilerOptions?.moduleResolution, dir).toBe('bundler');
    expect(nodeConfig.include, dir).toEqual(['src/**/*.ts']);

    const testsConfig = JSON.parse(
      await readFile(join(root, dir, 'tsconfig.tests.json'), 'utf8'),
    ) as TsConfig & { extends?: string };
    expect(testsConfig.extends, dir).toBe('./tsconfig.json');
    expect(testsConfig.include, dir).toContain('tests/**/*.ts');
    expect(testsConfig.include, dir).toContain('vitest.config.ts');

    const vitestConfig = await readFile(join(root, dir, 'vitest.config.ts'), 'utf8');
    expect(vitestConfig, dir).toContain("include: ['tests/**/*.spec.ts']");
    expect(vitestConfig, dir).toContain("environment: 'node'");
  }
});

test('client packages typecheck JSX and run under jsdom', async () => {
  for (const dir of executorPackages.filter((path) => path.startsWith('packages/client/'))) {
    const config = JSON.parse(await readFile(join(root, dir, 'tsconfig.json'), 'utf8')) as TsConfig;
    expect(config.compilerOptions?.jsx, dir).toBe('react-jsx');
    expect(config.compilerOptions?.lib, dir).toEqual(['ES2022', 'DOM', 'DOM.Iterable']);
    expect(config.include, dir).toEqual(['src/**/*.ts', 'src/**/*.tsx']);
    const vitestConfig = await readFile(join(root, dir, 'vitest.config.ts'), 'utf8');
    expect(vitestConfig, dir).toContain("environment: 'jsdom'");
    expect(vitestConfig, dir).toContain("include: ['tests/**/*.spec.{ts,tsx}']");
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-workspace-layout.spec.ts`

Expected: FAIL — `ENOENT ... tsconfig.json`.

- [ ] **Step 3: Create the configs**

Node-package `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "exactOptionalPropertyTypes": false,
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "types": ["node"]
  },
  "include": ["src/**/*.ts"]
}
```

Client-package `tsconfig.json` is the same with `"lib": ["ES2022", "DOM", "DOM.Iterable"]`, `"jsx": "react-jsx"` after `"moduleResolution"`, and `"include": ["src/**/*.ts", "src/**/*.tsx"]`.

Every `tsconfig.tests.json`:

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": { "types": ["node"] },
  "include": ["tests/**/*.ts", "tests/**/*.tsx", "vitest.config.ts"]
}
```

Node-package `vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.spec.ts'],
    environment: 'node',
  },
});
```

Client-package `vitest.config.ts`: same with `include: ['tests/**/*.spec.{ts,tsx}']` and `environment: 'jsdom'`.

`packages/core/dsh-invest-executor-clock` takes the node config like the other `packages/core` members — no `jsx`, no DOM libs, `include: ["src/**/*.ts"]`. Nothing about its TypeScript setup is special; the task test iterates over every non-client package, so the clock is covered without a separate branch.

Create `packages/session/dsh-invest-executor-session-format/tests/smoke.spec.ts`:

```ts
import { expect, test } from 'vitest';
import * as format from '../src/index.ts';

test('the skeleton package loads through its own Vitest project', () => {
  expect(format).toBeTypeOf('object');
});
```

- [ ] **Step 4: Run the layout test and commit**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-workspace-layout.spec.ts`

Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/core packages/session packages/client packages/api packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts
git commit -m "chore(executor): add strict tsconfig and vitest projects"
```

---

### Task 4: Install, pin the lockfile importers, and prove the toolchain

**Files:**
- Modify: `pnpm-lock.yaml` (generated by `pnpm install`)
- Test: extend `packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces: `node_modules` links for all 14 packages; each package runs `vitest` and `tsc` on its own.

- [ ] **Step 1: Write the failing test**

Append to `executor-workspace-layout.spec.ts`:

```ts
test('the lockfile records every executor package as an importer', async () => {
  const lockfile = await readFile(join(root, 'pnpm-lock.yaml'), 'utf8');
  for (const dir of executorPackages) {
    expect(lockfile, dir).toContain(`\n  ${dir}:\n`);
  }
  expect(lockfile).toContain("\n  packages/dsh-invest:\n");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-workspace-layout.spec.ts`

Expected: FAIL — `expected '...' to contain "\n  packages/core/dsh-invest-executor:\n"`.

- [ ] **Step 3: Install the workspace**

Run: `pnpm install` from the repository root.

Expected: the command exits 0 and modifies `pnpm-lock.yaml` by adding 14 new `importers:` entries. It creates `node_modules` inside each new package. Do not pass `--filter`; pnpm must resolve the whole workspace once.

- [ ] **Step 4: Run the tests and the toolchain**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-workspace-layout.spec.ts`

Expected: PASS (8 tests).

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/smoke.spec.ts`

Expected: PASS (1 test), from the nested package's own Vitest install.

Run: `pnpm --filter dsh-invest-executor-session-format exec tsc --noEmit -p tsconfig.json`

Expected: exit 0, no output.

- [ ] **Step 5: Verify workspace discovery**

Run: `pnpm -r list --depth -1`

Expected: output contains all 14 executor names (including `dsh-invest-executor-clock`) plus `dsh-invest`, `dsh-invest-asset`, `dsh-invest-home`, `dsh-invest-market`, `dsh-invest-pine`, `dsh-invest-watchlist`, and every provider. If a name is missing, the manifest name and directory basename disagree — fix the manifest, do not add a second glob.

- [ ] **Step 6: Commit**

```bash
git add pnpm-lock.yaml
git commit -m "chore(executor): install nested workspace packages"
```
