import type { DatasetProvider } from 'dsh-invest';

// 固定的虚构月度指数，便于在没有网络和账户的环境中验证读取契约。
const samples = Array.from({ length: 12 }, (_, i) => ({
  month: '2025-' + String(i + 1).padStart(2, '0'),
  value: 101 + i,
}));

export const dataset: DatasetProvider = {
  id: '__slug__:sample',
  title: { zh: '示例月度指数', en: 'Sample monthly index' },
  description: {
    zh: '离线虚构数据，按月升序，单位为点。',
    en: 'Synthetic offline data in index points, oldest month first.',
  },
  // 宿主管理读缓存与订阅间隔。接入真实上游时还要单独处理共享配额。
  cacheTtlMs: 60_000,
  minIntervalMs: 60_000,
  params: {
    limit: { type: 'integer', minimum: 1, maximum: samples.length, description: '最近几个月，默认 3' },
  },
  async read({ params, signal }) {
    signal.throwIfAborted();
    // params 只声明参数形状，值域仍由 provider 验证。
    const { limit = 3 } = params;
    if (Object.keys(params).some(key => key !== 'limit')
      || typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > samples.length) {
      throw Object.assign(new Error('Expected only limit (integer 1–12)'), { code: 'bad-args' });
    }
    return { unit: 'points', rows: samples.slice(-limit).map(row => ({ ...row })) };
  },
};
