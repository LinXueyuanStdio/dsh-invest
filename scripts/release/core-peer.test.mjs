import assert from 'node:assert/strict';
import test from 'node:test';
import { rewriteWorkspaceSpecs } from '../e2e/versioned-packages.mjs';
import { corePeerRange } from './core-peer.mjs';
import { unchangedApps } from './independent-apps.mjs';
import { planRelease } from './plan.mjs';
import { readWorkspace } from './workspace.mjs';
import { resolve } from 'node:path';

const members = await readWorkspace(resolve(import.meta.dirname, '../..'));
const apps = members.filter(({ name }) => ['dsh-invest-app-world', 'dsh-invest-app-industry-chain'].includes(name));

test('应用支持正式核心和旧工作台，模拟升级的 tarball 不抬高下限', () => {
  assert.equal(apps.length, 2);
  for (const { manifest } of apps) {
    const spec = manifest.peerDependencies['dsh-invest'];
    for (const version of ['0.17.0', '0.18.0', '0.19.0', '0.20.0', '0.21.0', '0.21.1', '0.22.0', '1.0.0', '1.9.1']) {
      assert.ok(corePeerRange(spec, version));
    }
    for (const version of ['0.16.9', '0.23.0', '2.0.0']) assert.equal(corePeerRange(spec, version), undefined);
    const packed = structuredClone(manifest);
    const versions = new Map(members.map(({ name, version }) => [name, version]));
    versions.set('dsh-invest', '1.9.1');
    rewriteWorkspaceSpecs(packed, versions);
    assert.equal(packed.peerDependencies['dsh-invest'], '>=0.17.0 <0.23.0 || ^1.0.0');
    assert.equal(packed.devDependencies['dsh-invest'], '1.9.1');
    assert.equal(packed.dependencies?.['dsh-invest'], undefined);
  }
});

test('发布计划拒绝随打包漂移、无上界和不覆盖当前核心的 peer', () => {
  for (const spec of ['workspace:^', 'workspace:*', 'workspace:>=1.0.0', 'workspace:^2.0.0']) {
    const app = structuredClone(apps[0]);
    app.manifest.peerDependencies['dsh-invest'] = spec;
    const plan = planRelease(members.map((m) => m.name === app.name ? app : m));
    assert.ok(plan.failures.some((failure) => failure.includes('dsh-invest peer')));
  }
});

test('整批发布只跳过未变的独立应用，点包、next、缺历史和比较失败时保留', () => {
  const [unchanged, changed] = apps;
  const latest = { channel: 'latest' };
  const git = (args) => args[0] === 'tag'
    ? { status: 0, stdout: 'v0.21.1\nv0.22.0\nv99.0.0\n' }
    : { status: args.includes('v0.22.0') && args.includes(unchanged.directory) ? 0 : 1 };
  const skipped = unchangedApps('.', members, latest, git);
  const plan = planRelease(members, { ...latest, unchanged: skipped });
  assert.deepEqual(plan.failures, []);
  assert.ok(plan.excluded.includes(unchanged.name));
  assert.ok(plan.ordered.includes(changed));
  const sharedChange = unchangedApps('.', members, latest, (args) =>
    args.includes('packages/client/dsh-invest-ui-primitives/src/quote-colors.ts') ? { status: 1 } : git(args));
  assert.equal(sharedChange.has(unchanged.name), false);
  assert.equal(unchangedApps('.', members, { ...latest, only: [unchanged.name] }, git).size, 0);
  assert.equal(unchangedApps('.', members, { channel: 'next' }, git).size, 0);
  assert.equal(unchangedApps('.', members, latest, () => ({ status: 0, stdout: '' })).size, 0);
  assert.equal(unchangedApps('.', members, latest, (args) =>
    args[0] === 'tag' ? git(args) : { status: 128 }).size, 0);
});
