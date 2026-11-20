/**
 * 旧版工作区凭据的**一次性**读取面。
 *
 * 0.4.0 之前密钥写在 `<workspace>/.dsh-invest/credentials.json`
 * （`{accounts: { '<id>': { <mode>: { <field>: value } } }}`）；之后只写 DSH 官方
 * 凭据域。连接与派生账户本身还在 settings/accounts 里，于是升级后第一次「重新探测」
 * 会报 `connection credentials are missing` —— 重试永远不会好。
 *
 * 这里只做「旧文件里还有没有这条记录」的读取，供调用方迁移一次。它**不是**新的
 * 读路径：值不会被日志、HTTP 或界面读到；迁移成功后新旧两份都在，旧文件可自行删除。
 *
 * @module dsh-invest/host/trading/legacy-credentials
 */

import { readFile } from 'node:fs/promises';

/** 一条旧记录里的字段（键名由当时的 provider 声明，核心原样搬运）。 */
export type LegacyCredentialValues = Readonly<Record<string, string>>;

/**
 * 从旧版凭据文件里取一条记录。
 * @param file - `credentials.json` 的绝对路径。
 * @param id - 旧版的账户/连接键（连接是 `exchange:<connectionId>`）。
 * @param mode - `live` / `testnet`。
 * @returns 非空字段表；文件缺失、JSON 坏掉、形状不符或该条不存在时 undefined。
 */
export async function readLegacyCredentials(
  file: string,
  id: string,
  mode: string,
): Promise<LegacyCredentialValues | undefined> {
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8')) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined;
    const accounts = (parsed as Record<string, unknown>)['accounts'];
    if (typeof accounts !== 'object' || accounts === null || Array.isArray(accounts)) return undefined;
    const entry = (accounts as Record<string, unknown>)[id];
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return undefined;
    const values = (entry as Record<string, unknown>)[mode];
    if (typeof values !== 'object' || values === null || Array.isArray(values)) return undefined;
    const fields: Record<string, string> = {};
    for (const [key, value] of Object.entries(values as Record<string, unknown>)) {
      if (typeof value === 'string' && value.trim() !== '') fields[key] = value;
    }
    return Object.keys(fields).length === 0 ? undefined : fields;
  } catch {
    // 旧文件不存在/坏掉都只表示「没有可迁移的」,不是错误。
    return undefined;
  }
}
