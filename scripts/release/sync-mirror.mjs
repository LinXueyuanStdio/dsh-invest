/**
 * 发布后让 npmmirror 同步这一批版本。
 *
 * npmmirror 的版本清单是按需同步的:发到 npmjs 的新版本不会自动出现在镜像里。
 * 2026-12-17 的 `dsh-invest-provider-chinamoney@0.5.5` 就是这样 —— 六天后镜像
 * 的最高版本仍是 0.5.4,用镜像装 `dsh-invest-workbench@1.0.3` 的 pnpm 在依赖边上
 * 直接 `ERR_PNPM_NO_MATCHING_VERSION`。发布链自己触发同步并等清单就绪,用户那边
 * 才不会拿到一个装不上的新版本。
 *
 * 同步接口在镜像自己身上:`PUT /-/package/<name>/syncs` 返回任务 id,轮询同一个
 * 任务的状态。任务成功不代表 CDN 已经换掉缓存的旧清单(缓存 5 分钟),所以最后
 * 还要等普通清单里真的出现这个版本。
 */
import { packedMembers } from './tarball.mjs';

/** 国内用户最常见的镜像;`--registry` 可换。 */
export const DEFAULT_MIRROR = 'https://registry.npmmirror.com';

/** 一次同步最多等多久(含 CDN 的 5 分钟清单缓存)。 */
export const SYNC_TIMEOUT_MS = 15 * 60_000;

/** 两次轮询之间等多久。 */
export const SYNC_POLL_MS = 15_000;

/** 镜像的同步任务成功状态。 */
const SYNC_SUCCESS = 'success';

/**
 * 读镜像上的包清单。
 * @param fetchImpl - fetch 实现。
 * @param url - 清单地址。
 * @param member - 报错用的包名与版本。
 * @returns 清单 JSON。
 */
async function readManifest(fetchImpl, url, member) {
  const response = await fetchImpl(url, { headers: { accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`读镜像上的 ${member.name} 失败:HTTP ${response.status}`);
  }
  return response.json();
}

/**
 * 让镜像同步一批成员,并等到每个版本都出现在普通清单里。
 * @param options.directory - 含 `publish-order.txt` 的打包目录。
 * @param options.members - 成员列表(测试注入);缺省从目录里读。
 * @param options.registry - 镜像地址。
 * @param options.fetchImpl - fetch 实现(测试注入)。
 * @param options.sleep - 等待函数(测试注入)。
 * @param options.now - 当前时间(测试注入)。
 * @param options.timeoutMs - 总等待上限。
 * @param options.pollMs - 轮询间隔。
 * @param options.log - 输出。
 * @returns 触发了同步的成员名,没触发时为空表。
 */
export async function syncMirrorRelease({
  directory,
  members: givenMembers,
  registry = DEFAULT_MIRROR,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolveSleep) => { setTimeout(resolveSleep, ms); }),
  now = Date.now,
  timeoutMs = SYNC_TIMEOUT_MS,
  pollMs = SYNC_POLL_MS,
  log = console.log,
}) {
  const base = registry.replace(/\/$/u, '');
  const members = (givenMembers ?? packedMembers(directory)).map(({ name, version }) => ({ name, version }));
  const manifestUrl = (name) => `${base}/${encodeURIComponent(name)}`;
  const taskUrl = (name, id) => `${base}/-/package/${encodeURIComponent(name)}/syncs/${id}`;
  const syncUrl = (name) => `${base}/-/package/${encodeURIComponent(name)}/syncs`;

  const pending = new Map();
  for (const member of members) {
    const manifest = await readManifest(fetchImpl, manifestUrl(member.name), member);
    if (manifest?.versions?.[member.version] !== undefined) {
      log(`${member.name}@${member.version}: 镜像已有,跳过`);
      continue;
    }
    const response = await fetchImpl(syncUrl(member.name), { method: 'PUT' });
    if (!response.ok) {
      throw new Error(`触发 ${member.name} 的镜像同步失败:HTTP ${response.status}`);
    }
    const task = await response.json();
    if (task?.ok !== true || typeof task.id !== 'string') {
      throw new Error(`触发 ${member.name} 的镜像同步失败:${JSON.stringify(task)}`);
    }
    pending.set(member.name, { member, id: task.id, state: 'waiting' });
    log(`${member.name}@${member.version}: 已触发镜像同步(${task.id})`);
  }

  const triggered = [...pending.keys()];
  const deadline = now() + timeoutMs;
  while (pending.size > 0) {
    for (const [name, entry] of [...pending.entries()]) {
      if (entry.state !== SYNC_SUCCESS) {
        const response = await fetchImpl(taskUrl(name, entry.id));
        if (!response.ok) {
          throw new Error(`读 ${name} 的镜像同步任务失败:HTTP ${response.status}`);
        }
        const task = await response.json();
        if (task?.state === 'failed' || task?.state === 'error') {
          throw new Error(`${name} 的镜像同步失败:${JSON.stringify(task)}`);
        }
        entry.state = String(task?.state ?? '');
      }
      if (entry.state !== SYNC_SUCCESS) continue;
      const manifest = await readManifest(fetchImpl, manifestUrl(name), entry.member);
      if (manifest?.versions?.[entry.member.version] !== undefined) {
        pending.delete(name);
        log(`${name}@${entry.member.version}: 镜像已就绪`);
      }
    }
    if (pending.size === 0) break;
    if (now() >= deadline) {
      const waiting = [...pending.values()].map((entry) => entry.member.name).join(', ');
      throw new Error(`等镜像同步超时(${Math.round(timeoutMs / 1000)} 秒):${waiting}`);
    }
    await sleep(pollMs);
  }
  return triggered;
}
