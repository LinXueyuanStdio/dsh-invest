import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { pnpmCommand } from '../../../scripts/release/process.mjs';
import { clientBanner, CLIENT_FOOTER } from '../../../packages/dsh-invest/scripts/esbuild-config.mjs';
import { name, apply } from '../lib/index.js';

const pkg = JSON.parse(await readFile('package.json', 'utf8'));
assert.equal(name, pkg.name);
assert.equal(typeof apply, 'function');
const patch = await readFile(pkg.dsh.bundle.patch, 'utf8');
assert.ok(patch.includes('id: ' + name) && patch.includes('name: ' + name));
if (pkg.dsh.client) {
  const client = await readFile(pkg.exports['./client'], 'utf8');
  assert.ok(client.startsWith(clientBanner(pkg.name)) && client.trimEnd().endsWith(CLIENT_FOOTER));
}
const [exe, ...args] = pnpmCommand();
const output = execFileSync(exe, [...args, 'pack', '--dry-run', '--json'], { encoding: 'utf8' });
const result = JSON.parse(output);
const files = (Array.isArray(result) ? result[0] : result).files.map(f => f.path.replaceAll('\\', '/'));
const expected = ['package.json', 'lib/index.js', 'icon.svg', 'cordis.patch.yml', 'locale/zh.json',
  'locale/en.json', 'README.md', 'LICENSE', 'THIRD-PARTY-NOTICES.md', 'CHANGELOG.md'];
if (pkg.dsh.client) expected.push('lib/client.js');
for (const file of expected) assert.ok(files.includes(file), '缺少 ' + file);
assert.deepEqual(files.filter(f => /^(src|tests|scripts)\/|\.map$/.test(f)), []);
console.log(name + ' · ' + files.length + ' files');
