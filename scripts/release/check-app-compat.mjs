/**
 * 在同一套注册、收帧和卸载用例中交换核心与应用的源码版本。
 * 快照只含 src，放在所属包下以复用该包已安装的依赖。无需切换分支。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const core = join(root, 'packages/dsh-invest');
const apps = ['apps/dsh-invest-app-world', 'apps/dsh-invest-app-industry-chain'];

function check(tag, directories) {
  const scratch = [];
  const probes = [];
  try {
    const imports = directories.map((directory) => {
      const dir = mkdtempSync(join(root, directory, '.compat-'));
      scratch.push(dir);
      const archive = execFileSync('git', ['archive', '--format=tar', tag + ':' + directory, 'src'], {
        cwd: root, maxBuffer: 64 * 1024 * 1024,
      });
      execFileSync('tar', ['-xf', '-', '-C', dir], { input: archive });
      const prefix = directory === 'packages/dsh-invest' ? '../../' : '../../../../' + directory + '/';
      return [prefix + 'src/', prefix + basename(dir) + '/src/'];
    });
    const name = `compat-${process.pid}.spec.ts`;
    for (const project of ['host', 'client']) {
      const suite = join(core, 'tests', project);
      let test = readFileSync(join(suite, 'independent-apps.spec.ts'), 'utf8');
      for (const [from, to] of imports) {
        if (!test.includes("'" + from)) throw new Error(`兼容用例没有引用 ${from}`);
        test = test.replaceAll("'" + from, "'" + to);
      }
      const probe = join(suite, name);
      writeFileSync(probe, test, { flag: 'wx' });
      probes.push(probe);
    }
    console.log(`验证 ${tag} 的 ${directories.join('、')}`);
    execFileSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', name], { cwd: core, stdio: 'inherit' });
  } finally {
    for (const probe of probes) rmSync(probe, { force: true });
    for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
  }
}

for (const tag of ['v0.17.0', 'v0.22.0']) {
  check(tag, ['packages/dsh-invest']);
  check(tag, apps);
}
