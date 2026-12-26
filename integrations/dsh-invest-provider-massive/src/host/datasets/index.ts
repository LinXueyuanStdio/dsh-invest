/** dataset 汇总：各领域文件声明端点，这里统一生成 provider。 */

import type { DatasetProvider } from 'dsh-invest';
import { createMassiveDatasets, type MassiveDatasetOptions, type MassiveDatasetSpec } from './factory.ts';
import { futuresDatasets } from './futures.ts';
import { fxCryptoSymbolDatasets } from './fx-crypto.ts';
import { marketDatasets } from './market.ts';
import { macroDatasets } from './macro.ts';
import { optionDatasets } from './options.ts';
import { referenceDatasets } from './reference.ts';
import { stockDatasets } from './stocks.ts';

/** 当前接线的 dataset 声明。 */
export function datasetSpecs(): readonly MassiveDatasetSpec[] {
  return [
    ...referenceDatasets(),
    ...macroDatasets(),
    ...marketDatasets(),
    ...stockDatasets(),
    ...optionDatasets(),
    ...futuresDatasets(),
    ...fxCryptoSymbolDatasets(),
  ];
}

/**
 * 造 dataset 面。
 * @param options - 认证、令牌闸与 origin。
 * @returns dataset provider 列表。
 */
export function massiveDatasets(options: MassiveDatasetOptions): readonly DatasetProvider[] {
  return createMassiveDatasets(datasetSpecs(), options);
}
