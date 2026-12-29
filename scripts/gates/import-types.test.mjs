import { describe, it } from 'node:test';
import { RuleTester } from 'oxlint/plugins-dev';
import plugin from './import-types.mjs';

RuleTester.describe = describe;
RuleTester.it = it;

const rule = 'no-inline-import-type';
new RuleTester().run(rule, plugin.rules[rule], {
  valid: [
    "import type { Foo } from './foo.ts'; export type T = Foo;",
    "export type T = typeof import('pinets');",
    "export type T = typeof import('pkg').factory;",
    "export const load = () => import('pkg').then(m => m.factory);",
    "export type T = import('pkg', { with: { 'resolution-mode': 'require' } }).Foo;",
    "export {}; declare module 'pkg' { interface Foo { other: import('other').Bar } }",
  ].map((code) => ({ code, filename: 'module.ts' })),
  invalid: [
    { code: "export type T = import('./foo.ts').Foo;", filename: 'module.ts', errors: 1 },
    { code: "export type T = Readonly<import('pkg').Bar<string>>;", filename: 'view.tsx', errors: 1 },
  ],
});
