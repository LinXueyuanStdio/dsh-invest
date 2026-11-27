import { readdir, rename, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { legacyProjectDirectory, sessionRoot } from './paths.ts';
import type { WarningSink } from './types.ts';

function detailOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 把分层化之前的 `<root>/_no-cwd/<id>` 原地搬成 `<root>/<id>`。
 *
 * 会话目录整目录改名，内容一个字节不动，所以旧会话照旧读得出来；不做「两套布局
 * 同时兼容」，否则 `list()` 与写入会长期分叉在两个树上。`_no-cwd` 不存在（新装）
 * 是常态，直接返回；单个目录搬不动只发诊断，不阻断其余会话。
 */
export async function adoptFlatLayout(root: string, onWarning?: WarningSink): Promise<void> {
  const base = sessionRoot(root);
  const legacy = legacyProjectDirectory(root);
  let entries;
  try {
    entries = await readdir(legacy, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    onWarning?.({ code: 'legacy-layout', file: legacy, detail: detailOf(error) });
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const from = join(legacy, entry.name);
    try {
      await rename(from, join(base, entry.name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      onWarning?.({ code: 'legacy-layout', file: from, detail: detailOf(error) });
    }
  }
  try {
    await rmdir(legacy);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT' && code !== 'ENOTEMPTY' && code !== 'EEXIST') {
      onWarning?.({ code: 'legacy-layout', file: legacy, detail: detailOf(error) });
    }
  }
}
