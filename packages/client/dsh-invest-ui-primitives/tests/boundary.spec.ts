import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

it('keeps the independently bundled source free of host, core and provider imports', () => {
  const source = resolve('src');
  const files = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file));
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const code = readFileSync(join(source, file), 'utf8');
    for (const [, dependency] of code.matchAll(/\b(?:from\s*|import\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      expect(dependency, file).toMatch(/^(?:\.\/|react$|clsx$|codemirror$|@codemirror\/|@lezer\/highlight$)/);
    }
  }
});
