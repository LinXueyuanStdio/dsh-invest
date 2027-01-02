import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** 读仓库根的 `.env`（已 gitignore）：只把键值放进本次 e2e 的环境，不打印值。 */
export async function loadLocalEnv(root, env = process.env) {
  // 需要验证「没有 Token」的分支时，显式关掉 .env 注入，让启动环境决定。
  if (env.DSH_E2E_DISABLE_DOTENV === '1') return [];
  const envFile = join(root, '.env');
  let rawEnv;
  try {
    rawEnv = await readFile(envFile, 'utf8');
  } catch {
    return [];
  }
  const loadedKeys = [];
  for (const rawLine of rawEnv.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const assignment = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/u.exec(line);
    if (assignment === null) continue;
    const key = assignment[1];
    // e2e 自己的控制变量留给命令行；进程必需变量也不让 .env 误覆盖。
    if (key.startsWith('DSH_E2E_')) continue;
    if ([
      'PATH', 'HOME', 'SHELL', 'USER', 'LOGNAME', 'NODE_OPTIONS', 'LD_PRELOAD',
      // Windows 上 DSH 用 USERPROFILE 找 home，SystemRoot/COMSPEC 是系统必需项。
      'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SystemRoot', 'COMSPEC', 'PATHEXT',
    ].includes(key)) continue;
    let value = assignment[2].trim();
    if ((value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (value === '') continue;
    // 工作区 `.env` 的优先级高于启动环境；空值不覆盖已有值。
    env[key] = value;
    loadedKeys.push(key);
  }
  return loadedKeys;
}
