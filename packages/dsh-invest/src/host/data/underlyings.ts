import { codedError, type ActionRunContext } from '../../shared/actions.ts';
import { recordOf } from '../actions/inputs.ts';
import type { CatalogUnderlying } from '../catalog/actions.ts';
import { assertResourceAccess, type ResourceDeps } from './resources.ts';
import { instrumentOf } from './instrument-ref.ts';

/** 合约目录只由声明该能力的 venue 提供，不能根据代码相似度猜底层资产。 */
export async function readUnderlyings(
  { runtime, reader }: ResourceDeps,
  venue: string,
  context?: ActionRunContext,
): Promise<CatalogUnderlying[]> {
  const provider = runtime.datasetOf(venue + ':underlyings');
  if (!provider) throw codedError('not-implemented', '该来源未提供底层资产分类');
  assertResourceAccess(runtime, 'dataset', provider.id);
  const result = await reader.read(provider, {}, { workspace: context?.cwd, signal: context?.signal });
  if (!result.ok || result.stale) throw codedError('data-unavailable', result.error?.code ?? 'stale');
  const items = recordOf(result.data)?.items;
  if (!Array.isArray(items)) throw codedError('data-unavailable', '底层资产目录缺少 items');
  return items.map((item) => {
    const row = recordOf(item);
    if (!row || typeof row.underlyingType !== 'string')
      throw codedError('data-unavailable', '底层资产缺少分类');
    return { ...row, underlyingType: row.underlyingType, instrument: instrumentOf(row.instrument) };
  });
}
