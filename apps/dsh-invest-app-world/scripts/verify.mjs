/**
 * 产物层验证：banner、两半非空、没有把核心打进来、页面与数据的稳定 id 在产物里。
 */
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const failures = [];
const check = (ok, label, detail = '') => {
  if (ok) {
    console.log(`  ✓ ${label}`);
    return;
  }
  console.error(`  ✗ ${label}${detail === '' ? '' : ` —— ${detail}`}`);
  failures.push(label);
};

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const indexJs = await readFile(new URL('../lib/index.js', import.meta.url), 'utf8');
const clientJs = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8');

console.log('产物:');
check(indexJs.trim() !== '', 'lib/index.js 非空');
check(clientJs.trim() !== '', 'lib/client.js 非空');
check(
  clientJs.startsWith(`window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)}, factory: (require) => {`),
  'ModuleLoader id 与包名一致',
);
check(clientJs.includes('dsh-invest-app-world'), 'client 产物带命名空间');
check(clientJs.includes('world:snapshot') && clientJs.includes('world:boundaries'), 'client 产物带世界页场景 id');
check(indexJs.includes('worldbank:snapshot') && indexJs.includes('natural-earth:countries'), 'host 产物带数据源 id');
check(clientJs.includes('world:focus') && clientJs.includes('world.focus') === false, 'client 产物带页面栈 kind');
check(indexJs.includes('world.focus') && indexJs.includes('world.compare'), 'host 产物带两条动作');
check(!/(?:from\s+|require\(\s*|import\s+)["']dsh-invest["']/.test(indexJs), 'host 产物没有运行期 import 核心');
check(!/(?:from\s+|require\(\s*|import\s+)["']dsh-invest["']/.test(clientJs), 'client 产物没有运行期 import 核心本体');
check(!/https?:\/\/[^"'\s]+\.(?:js|css)/.test(clientJs), '运行时零 CDN');

console.log('清单:');
check(existsSync(new URL(`../${pkg.main}`, import.meta.url)), `main 指向的文件存在（${pkg.main}）`);
check(existsSync(new URL('../cordis.patch.yml', import.meta.url)), 'cordis.patch.yml 存在');
check(pkg.exports?.['./client'] === './lib/client.js', 'exports["./client"] 指向客户端产物');
check((pkg.files ?? []).includes('lib/client.js'), 'files 含 lib/client.js');
check((pkg.files ?? []).includes('locale/*.json'), 'files 含 locale/*.json');
check(pkg.dsh?.client?.platform === 'web', 'dsh.client.platform = web');
check((pkg.dsh?.client?.inject ?? []).includes('dsh-invest'), 'dsh.client.inject 含 dsh-invest');

if (failures.length > 0) {
  console.error(`\n${pkg.name}: 产物验证失败 ${failures.length} 项。`);
  process.exit(1);
}
console.log(`\n${pkg.name}: 产物验证通过。`);
