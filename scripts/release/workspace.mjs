/**
 * workspace 成员发现。
 *
 * 成员清单的唯一事实源是根目录的 `pnpm-workspace.yaml`(见该文件头),所以这里读它、
 * 不另立一份。只认逐层的 `*` 和具体目录，别的写法直接报错，因为**猜过去就等于
 * 漏掉一个包**,而漏掉的包在发布顺序里"不存在"——发布脚本最不该犯的就是这个错。
 */
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export async function readWorkspacePatterns(root) {
  const text = await readFile(join(root, 'pnpm-workspace.yaml'), 'utf8');
  const patterns = [];
  let inPackages = false;
  for (const line of text.split(/\r?\n/u)) {
    if (/^packages:\s*$/u.test(line)) {
      inPackages = true;
      continue;
    }
    if (!inPackages) continue;
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (!/^\s/u.test(line)) break; // 回到顶层键,成员列表结束
    const match = /^\s*-\s*'?([^'#\s]+)'?\s*$/u.exec(line);
    if (match === null) throw new Error(`pnpm-workspace.yaml: 不认识的成员声明 —— ${line.trim()}`);
    patterns.push(match[1]);
  }
  if (patterns.length === 0) throw new Error('pnpm-workspace.yaml: 没读到 packages 成员');
  return patterns;
}

/**
 * 读一个 workspace 的成员。
 * @param root - 仓库根(绝对路径)。
 * @returns 按目录名排序的成员:目录(相对)、名字、版本、是否 private、完整清单。
 */
export async function readWorkspace(root) {
  const patterns = await readWorkspacePatterns(root);
  const directories = new Set();
  for (const pattern of patterns) {
    let parents = [root];
    for (const segment of pattern.split('/')) {
      if (segment !== '*') {
        if (segment.includes('*')) throw new Error(`pnpm-workspace.yaml: 不认识的成员声明 —— ${pattern}`);
        parents = parents.map((parent) => join(parent, segment));
        continue;
      }
      const children = [];
      for (const parent of parents) {
        for (const entry of await readdir(parent, { withFileTypes: true }).catch(() => [])) {
          if (entry.isDirectory() && entry.name !== 'node_modules') children.push(join(parent, entry.name));
        }
      }
      parents = children;
    }
    for (const directory of parents) directories.add(directory);
  }

  const members = [];
  for (const directory of directories) {
    let manifest;
    try {
      manifest = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
    } catch {
      continue; // 没有清单的目录不是 workspace 成员
    }
    if (directory === root) continue;
    members.push({
      directory: directory.slice(root.length + 1).split('\\').join('/'),
      name: manifest.name,
      version: manifest.version,
      private: manifest.private === true,
      manifest,
    });
  }
  return members.sort((left, right) => left.directory.localeCompare(right.directory));
}
