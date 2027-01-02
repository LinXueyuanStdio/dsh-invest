/**
 * e2e 的行情缓存：把临时 HOME 的 `invest/cache` 与 `invest/lake` 接到一个跨次
 * 运行的目录。两者都是公开行情、可删可重建；`invest/` 下的设置、自选、日志、
 * 凭据仍留在临时 HOME，不跨次复用。
 *
 * 台账的缺段会被旧分片填平，下载预算也可能因命中缓存而读不到新请求。
 * 这两类故事用独立 lake。其余下载和执行会话故事可以复用完整的湖。
 * 其他套件只共享数据与索引，避免历史 Intent 继续占用出站队列。
 *
 * 默认 `<repo>/.tmp/e2e-cache`；`DSH_E2E_CACHE_DIR` 换位置（CI 指向 actions/cache
 * 的路径），`DSH_E2E_NO_CACHE=1` 关掉，回到干净机器判据。
 *
 * @module scripts/e2e/market-cache
 */
import { mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

/** 另一个 e2e 持有缓存时的互斥目录。 */
const LOCK_DIR = '.lock';
/** 锁超过这个年纪就当它留下了：进程可能被 kill -9，/tmp 也可能被清。 */
const LOCK_STALE_MS = 12 * 60 * 60 * 1000;

/** 缓存目录；空字符串按缺省处理。 */
function cacheDir(env, root) {
  const configured = env.DSH_E2E_CACHE_DIR;
  return resolve(root, configured === undefined || configured.trim() === '' ? join('.tmp', 'e2e-cache') : configured);
}

/** 进程还在不在（EPERM 表示存在但无权发信号）。 */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

/**
 * 抢缓存锁。
 * @returns 释放函数；另一个活动的 e2e 占着时 undefined。
 */
async function acquireLock(dir) {
  const lock = join(dir, LOCK_DIR);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await mkdir(lock);
      await writeFile(join(lock, 'pid'), String(process.pid), 'utf8');
      return async () => { await rm(lock, { recursive: true, force: true }); };
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const [raw, stats] = await Promise.all([
        readFile(join(lock, 'pid'), 'utf8').catch(() => ''),
        stat(lock).catch(() => undefined),
      ]);
      const pid = Number(raw.trim());
      const stale = stats === undefined || Date.now() - stats.mtimeMs > LOCK_STALE_MS;
      if (!stale && Number.isInteger(pid) && pid > 0 && alive(pid)) return undefined;
      await rm(lock, { recursive: true, force: true });
    }
  }
  return undefined;
}

/**
 * 把行情缓存接到临时 HOME，并返回释放函数。
 * @param dshHome - 本次运行的临时 DSH_HOME。
 * @param options - 仓库根、环境与日志出口。
 * @returns 释放函数；缓存不可用时是空操作。
 */
export async function attachMarketCache(dshHome, { root = process.cwd(), env = process.env, log = () => {}, freshLake = false } = {}) {
  if (env.DSH_E2E_NO_CACHE === '1') return async () => {};
  const dir = cacheDir(env, root);
  let release;
  try {
    await mkdir(dir, { recursive: true });
    release = await acquireLock(dir);
    if (release === undefined) {
      log(`[e2e] 行情缓存 ${dir} 正被另一个 e2e 使用，本次冷启动`);
      return async () => {};
    }
    await mkdir(join(dshHome, 'invest'), { recursive: true });
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    const suites = (env.DSH_E2E_PATH ?? '').split(',').map((one) => one.trim()).filter((one) => one !== '');
    const shareLakeState = suites.length === 0
      || suites.some((one) => one.includes('packages/download') || one.includes('packages/executor-session'));
    for (const name of freshLake ? ['cache'] : ['cache', 'lake']) {
      await mkdir(join(dir, name), { recursive: true });
      if (name === 'cache' || shareLakeState) {
        await symlink(join(dir, name), join(dshHome, 'invest', name), linkType);
        continue;
      }
      // 只共享湖的数据子目录与索引；`_state`（Intent / 结算）和锁文件留在临时 HOME。
      await mkdir(join(dshHome, 'invest', name), { recursive: true });
      for (const entry of await readdir(join(dir, name), { withFileTypes: true })) {
        if (entry.name === '_state' || !entry.isDirectory()) continue;
        await symlink(join(dir, name, entry.name), join(dshHome, 'invest', name, entry.name), linkType);
      }
    }
    const scope = freshLake ? 'cache，独立 lake' : shareLakeState ? 'cache + lake' : 'cache + lake，lake/_state 隔离';
    log(`[e2e] 行情缓存: ${dir}（${scope}；DSH_E2E_NO_CACHE=1 关闭）`);
    return release;
  } catch (error) {
    await release?.();
    log(`[e2e] 行情缓存不可用，本次冷启动: ${error instanceof Error ? error.message : String(error)}`);
    return async () => {};
  }
}
