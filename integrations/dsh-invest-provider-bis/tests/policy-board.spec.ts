import { expect, it } from 'vitest';
import { policyRates, policyBoard } from '../src/host/datasets.ts';
import type { DatasetReadContext } from 'dsh-invest';

it('BIS 只取日值，跳过缺失日，变更日取本档首次观测', () => {
  expect(policyRates([
    'FREQ,Frequency,REF_AREA,Area,2026-02,2026-02-01,2026-02-02,2026-02-03,2026-02-04',
    'M,Monthly,JP,Japan,99,,,,',
    'D,Daily,JP,Japan,,-0.1,0,,0',
    'D,Daily,US,"United States, US",,,,4.25,4.25',
  ].join('\n'))).toEqual([
    { area: 'US', date: '2026-02-04', rate: 4.25 },
    { area: 'JP', date: '2026-02-04', rate: 0, previous: -0.1, changed: '2026-02-02' },
  ]);
});

it('缺损压缩档不可用', async () => {
  const ctx = { port: { fetchJson: async () => ({ status: 200, bytes: Buffer.alloc(30) }) } };
  await expect(policyBoard.read(ctx as unknown as DatasetReadContext)).rejects.toMatchObject({ code: 'upstream-error' });
});
