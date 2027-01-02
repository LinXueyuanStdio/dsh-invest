import { compareVersions } from './channels.mjs';

// 独立插件声明实际支持的最低版本。接受显式 caret 和有上下界的历史版本段，
// 避免 workspace:^ 在每次打包时把最低版本抬到当前 checkout。
export function corePeerRange(spec, version) {
  if (typeof spec !== 'string' || !spec.startsWith('workspace:')) return undefined;
  const range = spec.slice('workspace:'.length);
  const parts = range.split(' || ');
  const bounded = /^>=(\d+\.\d+\.\d+) <(\d+\.\d+\.\d+)$/u;
  if (!parts.every((part) => /^\^\d+\.\d+\.\d+$/u.test(part) || bounded.test(part))) return undefined;
  const current = version.split('-')[0];
  if (!/^\d+\.\d+\.\d+$/u.test(current)) return undefined;
  if (!parts.some((part) => {
    const bounds = bounded.exec(part);
    if (bounds) return compareVersions(current, bounds[1]) >= 0 && compareVersions(current, bounds[2]) < 0;
    const floor = part.slice(1);
    const [major, minor] = floor.split('.');
    const prefix = major !== '0' ? major + '.' : minor !== '0' ? '0.' + minor + '.' : undefined;
    return prefix === undefined ? current === floor : current.startsWith(prefix) && compareVersions(current, floor) >= 0;
  })) return undefined;
  return range;
}
