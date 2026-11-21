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
