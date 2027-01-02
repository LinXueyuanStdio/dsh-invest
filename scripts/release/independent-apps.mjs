import { attempt } from './process.mjs';
import { compareVersions } from './channels.mjs';

// 只在整批正式发布时省去未变的独立应用。没有历史、显式点包、下游依赖
// 该应用或无法确认差异时，保留原有打包和 registry 完整性检查。
export function unchangedApps(root, members, { channel, only }, git = (args) => attempt('git', args, { cwd: root })) {
  const skipped = new Set();
  const core = members.find((member) => member.name === 'dsh-invest');
  if (!core || channel !== 'latest' || only !== undefined) return skipped;
  const tags = git(['tag', '--merged', 'HEAD', '--list', 'v*']);
  if (tags.status !== 0) return skipped;
  const previous = tags.stdout.split(/\r?\n/u)
    .filter((tag) => /^v\d+\.\d+\.\d+$/u.test(tag) && compareVersions(tag, core.version) < 0)
    .sort(compareVersions).at(-1);
  if (!previous) return skipped;
  for (const { directory, name, manifest: app } of members) {
    if (!directory.startsWith('apps/dsh-invest-app-')) continue;
    if (members.some(({ manifest }) => manifest.dependencies?.[name] || manifest.optionalDependencies?.[name]
      || manifest.peerDependencies?.[name])) continue;
    // 独立应用会内联这个私有子入口。其他 UI 组件改动不应触发应用发版。
    const inputs = [directory];
    if (app.devDependencies?.['dsh-invest-ui-primitives']) {
      inputs.push('packages/client/dsh-invest-ui-primitives/src/quote-colors.ts');
    }
    if (git(['diff', '--quiet', previous, '--', ...inputs]).status === 0) skipped.add(name);
  }
  return skipped;
}
