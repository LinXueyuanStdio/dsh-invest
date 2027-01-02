import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readWorkspace } from '../release/workspace.mjs';
import { planRelease } from '../release/plan.mjs';
import { createPlugin } from './index.mjs';

const root = new URL('../../', import.meta.url);
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'invest-starter-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const folder of ['apps', 'integrations', 'packages/dsh-invest']) {
    await mkdir(join(dir, folder), { recursive: true });
  }
  for (const file of ['LICENSE', 'pnpm-workspace.yaml', 'packages/dsh-invest/package.json']) {
    await copyFile(new URL(file, root), join(dir, file));
  }
  return dir;
}

test('三种生成包的路径、入口、依赖和发布边界', async (t) => {
  const dir = await fixture(t);
  for (const [kind, slug, path] of [
    ['app', 'my-app', 'apps/dsh-invest-app-my-app'],
    ['provider', 'my-feed', 'integrations/dsh-invest-provider-my-feed'],
    ['dataset', 'stats', 'integrations/dsh-invest-provider-stats'],
  ]) {
    const { directory, name } = await createPlugin(dir, kind, slug);
    assert.equal(directory, path);
    const file = (f) => readFile(join(dir, path, f), 'utf8');
    const pkg = JSON.parse(await file('package.json'));
    assert.equal(pkg.name, name);
    assert.equal(pkg.private, true);
    assert.equal(pkg.devDependencies['dsh-invest'], 'workspace:*');
    assert.equal(Boolean(pkg.dsh.client), kind === 'app');
    assert.equal(Boolean(pkg.exports['./client']), kind === 'app');
    assert.ok((await file(pkg.dsh.bundle.patch)).includes('id: ' + name));
    assert.ok((await file('src/index.ts')).includes(name));
    for (const lang of ['zh', 'en']) assert.ok(JSON.parse(await file('locale/' + lang + '.json')).meta.title);
    if (kind === 'provider') assert.ok((await file('src/shared/manifest.ts')).includes("'my_feed'"));
    if (kind === 'app') assert.ok((await file('src/shared/sentiment.ts')).includes("'my-app:sentiment'"));
    if (kind === 'dataset') assert.ok((await file('src/host/dataset.ts')).includes("'stats:sample'"));
    for (const entry of await readdir(join(dir, path), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const text = await readFile(join(entry.parentPath, entry.name), 'utf8');
      assert.doesNotMatch(text, /__(slug|venue|package)__/);
    }
  }
  const members = await readWorkspace(dir);
  assert.equal(members.length, 4);
  const plan = planRelease(members);
  assert.deepEqual(plan.failures, []);
  assert.deepEqual(plan.publishable.map(m => m.name), ['dsh-invest']);
});

test('拒绝越界路径、非法标识和重复入口，不覆盖现有文件', async (t) => {
  const dir = await fixture(t);
  for (const slug of [undefined, '', '.', '../other', 'a/b', 'a\\b', 'a--b', 'a-', '123', 'UP', 'a'.repeat(33)]) {
    await assert.rejects(createPlugin(dir, 'app', slug));
  }
  await assert.rejects(createPlugin(dir, 'other', 'demo'));
  await assert.rejects(createPlugin(dir, 'app', 'chart'));
  assert.deepEqual(await readdir(join(dir, 'apps')), []);
  const folder = join(dir, 'integrations/dsh-invest-provider-demo');
  await mkdir(folder);
  await writeFile(join(folder, 'README.md'), 'keep');
  await assert.rejects(createPlugin(dir, 'provider', 'demo'));
  assert.deepEqual(await readdir(folder), ['README.md']);
  assert.equal(await readFile(join(folder, 'README.md'), 'utf8'), 'keep');
  await createPlugin(dir, 'dataset', 'foo');
  await assert.rejects(createPlugin(dir, 'provider', 'foo'));
});
