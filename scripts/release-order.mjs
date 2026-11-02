/**
 * 发布顺序:谁必须先上 registry。
 *
 * 用户装 `dsh-invest-workbench` 时,pnpm 会去 registry 拿它 `dependencies` 里的
 * 九个包。workbench 若先于它们发布,那个版本对用户就是**装不上**的 —— 不是
 * "少一个功能",而是 `pnpm add` 直接失败,且报的是一个指不到病根的错。
 *
 * 判据照 references/deepseek-harness 的 `scripts/release/families.ts` 的
 * `publishOrder`(该 checkout 的 `@deepseek-ai/dsh-base` = 0.2.1-rc.3):
 *
 *   · 只按 **npm 安装时会解析的段**(`dependencies` / `optionalDependencies`)建边 ——
 *     这些边是硬的,环就是缺陷,必须报出来而不是绕过去;
 *   · `peerDependencies` 只"尽量"参与排序:逐字 *"npm never installs a peer on the
 *     package's behalf — an unmet peer is a warning, not a resolution failure"*,
 *     而兄弟包之间互当 peer 会让图成环,所以它与安装边冲突时**丢弃并列出**;
 *   · 平局按包名排,让顺序可复现、可评审。
 *
 * 不抄的部分:它的 pack / publish / 完整性校验 / dist-tag。那些要等我们真的有了
 * 上传通道再说;现在能钉住而且必须先钉住的只有顺序 —— 它是唯一"错了就在用户机器上
 * 炸"的静态事实。
 *
 * 用法:
 *   pnpm run release:order        # 打印顺序;有缺陷则退出码 1
 */
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

/** npm 装包时会解析的段。 */
const INSTALL_SECTIONS = ['dependencies', 'optionalDependencies'];

/** 只影响"尽量先发",不构成安装前提的段。 */
const PEER_SECTIONS = ['peerDependencies'];

const root = resolve(import.meta.dirname, '..');
const failures = [];

/**
 * 按 pnpm-workspace.yaml 的成员声明找包。
 *
 * 成员清单的唯一事实源是那份 yaml(见它的文件头),所以这里读它、不另立一份。
 * 只认 `dir/*` 与具体目录两种写法,别的写法直接报错 —— 猜过去的结果是漏掉一个包,
 * 而漏掉的包在发布顺序里"不存在",恰恰是这个脚本最不该犯的错。
 * @returns 每个成员的名字、版本、目录与清单。
 */
async function workspaceMembers() {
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

  const directories = [];
  for (const pattern of patterns) {
    if (pattern.endsWith('/*')) {
      const parent = join(root, pattern.slice(0, -2));
      for (const entry of await readdir(parent, { withFileTypes: true })) {
        if (entry.isDirectory()) directories.push(join(parent, entry.name));
      }
      continue;
    }
    if (pattern.includes('*')) throw new Error(`pnpm-workspace.yaml: 本脚本只认 dir/* 或具体目录 —— ${pattern}`);
    directories.push(join(root, pattern));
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
      directory: directory.slice(root.length + 1),
      name: manifest.name,
      version: manifest.version,
      private: manifest.private === true,
      manifest,
    });
  }
  return members;
}

/**
 * 一个成员在指定段里指向**本仓库其它成员**的依赖。
 * @param member - 声明方。
 * @param sections - 要读的段。
 * @param byName - 全部成员。
 * @returns 目标成员与原始 spec。
 */
function internalEdges(member, sections, byName) {
  const edges = [];
  for (const section of sections) {
    for (const [target, spec] of Object.entries(member.manifest[section] ?? {})) {
      const other = byName.get(target);
      if (other === undefined) continue;
      edges.push({ target: other, spec: String(spec), section });
    }
  }
  return edges;
}

/**
 * 排序:安装边绝对优先,peer 边在会与安装边矛盾或成环时丢弃。
 * @param members - 参与发布的成员。
 * @param byName - 同上,按名字索引。
 * @returns 顺序与被丢弃的 peer 边。
 */
function publishOrder(members, byName) {
  const installOf = (member) => internalEdges(member, INSTALL_SECTIONS, byName);

  // 安装边自己必须无环。先单独判它:一条 peer 边接进安装边时,混着判会把
  // "本来排得开"的图误报成环。
  const visiting = new Set();
  const done = new Set();
  const checkInstall = (member, path) => {
    if (done.has(member.name)) return;
    if (visiting.has(member.name)) {
      throw new Error(`安装依赖成环:${[...path, member.name].join(' -> ')}`);
    }
    visiting.add(member.name);
    for (const edge of installOf(member)) checkInstall(edge.target, [...path, member.name]);
    visiting.delete(member.name);
    done.add(member.name);
  };
  for (const member of members) checkInstall(member, []);

  const closureOf = (member) => {
    const reached = new Set();
    const walk = (current) => {
      for (const edge of installOf(current)) {
        if (reached.has(edge.target.name)) continue;
        reached.add(edge.target.name);
        walk(edge.target);
      }
    };
    walk(member);
    return reached;
  };

  const ordered = [];
  const dropped = [];
  const placed = new Set();
  const onStack = new Set();
  const visit = (member) => {
    if (placed.has(member.name) || onStack.has(member.name)) return;
    onStack.add(member.name);
    for (const edge of installOf(member)) visit(edge.target);
    for (const edge of internalEdges(member, PEER_SECTIONS, byName)) {
      // peer 要我装在它后面 —— 但安装边已经要求它在我后面,这条只能丢。
      if (closureOf(edge.target).has(member.name)) {
        dropped.push(`${edge.target.name} -> ${member.name}`);
        continue;
      }
      if (onStack.has(edge.target.name)) {
        dropped.push(`${edge.target.name} -> ${member.name}`);
        continue;
      }
      visit(edge.target);
    }
    onStack.delete(member.name);
    placed.add(member.name);
    ordered.push(member);
  };
  for (const member of members) visit(member);

  // 混着两种边时,一条 peer 边可能把安装边的目标按在栈上,于是消费者被排到它前面。
  // 下游发现不了这种错,只会在用户装包时炸 —— 所以按它存在的理由再验一遍。
  const position = new Map(ordered.map((member, index) => [member.name, index]));
  for (const member of ordered) {
    for (const edge of installOf(member)) {
      const target = position.get(edge.target.name);
      if (target !== undefined && target < position.get(member.name)) continue;
      throw new Error(`没有任何顺序能同时满足 ${edge.target.name} 先于 ${member.name}(peer 与安装边混成的环)`);
    }
  }
  return { ordered, dropped };
}

const all = await workspaceMembers();
const byName = new Map(all.map((member) => [member.name, member]));

for (const member of all) {
  if (member.version === undefined) failures.push(`${member.directory} 没有 version,无法发布`);
  for (const section of [...INSTALL_SECTIONS, ...PEER_SECTIONS]) {
    for (const [target, spec] of Object.entries(member.manifest[section] ?? {})) {
      if (!byName.has(target)) continue;
      if (!String(spec).startsWith('workspace:')) {
        // 写成普通 semver 时 pnpm 会去 registry 找 —— 找到的是已发布的旧版,
        // 于是同一个进程里跑起两份实现(两份注册表、两套状态)。
        failures.push(`${member.name} 的 ${section}.${target} 没写 workspace: 协议(${spec})`);
      }
    }
  }
  if (member.private) {
    const consumers = all.filter((other) => other.name !== member.name
      && [...INSTALL_SECTIONS, ...PEER_SECTIONS].some((section) => member.name in (other.manifest[section] ?? {})));
    if (consumers.length > 0) {
      failures.push(`${member.name} 是 private,却仍被 ${consumers.map((one) => one.name).join('、')} 依赖`);
    }
  }
}

console.log(`workspace 成员 ${all.length} 个,其中可发布 ${all.filter((member) => !member.private).length} 个:`);
for (const member of [...all].sort((left, right) => left.name.localeCompare(right.name))) {
  console.log(`  ${member.private ? '·' : '✓'} ${member.name}@${member.version ?? '(无版本)'}  ${member.directory}`);
}
console.log('');

if (failures.length > 0) {
  console.error(`发布顺序:${failures.length} 项缺陷,顺序不可信。`);
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  process.exitCode = 1;
} else {
  const publishable = all.filter((member) => !member.private)
    .sort((left, right) => left.name.localeCompare(right.name));
  try {
    const { ordered, dropped } = publishOrder(publishable, byName);
    const width = String(ordered.length).length;
    console.log(`发布顺序(${ordered.length} 个包)—— 严格按这个次序上传:`);
    for (const [index, member] of ordered.entries()) {
      console.log(`  ${String(index + 1).padStart(width, ' ')}  ${member.name}@${member.version}`);
    }
    if (dropped.length > 0) {
      console.log(`\n  ${dropped.length} 条 peer 声明不参与排序(npm 装包时不代装 peer,不满足只是警告):`);
      for (const edge of dropped) console.log(`    ${edge}`);
    }
    console.log('\n发布顺序:已解析,安装边全部满足。');
  } catch (error) {
    console.error(`发布顺序:${error.message}`);
    process.exitCode = 1;
  }
}
