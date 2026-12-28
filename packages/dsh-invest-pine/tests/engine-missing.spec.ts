/**
 * pinets 缺失时,host 半必须**还能加载** —— 失败要推迟到第一次运行脚本,
 * 并给出动作层认识的 `engine-missing`,而不是模块解析栈。
 *
 * 这里把 `pinets` 的模块工厂换成抛错,模拟依赖损坏或安装不完整。
 */
import { describe, expect, it, vi } from 'vitest';
import { createHostPineEngine } from '../src/host/engine.ts';

vi.mock('pinets', () => {
  throw new Error('Cannot find package "pinets"');
});

describe('pinets 缺失', () => {
  it('默认 runner 抛 code=engine-missing,保留 cause 与安装提示', async () => {
    const error = await createHostPineEngine().prepare('//@version=6\nindicator("t")\nplot(close)')
      .then(
        () => { throw new Error('缺少 pinets 时不应成功'); },
        (reason: unknown) => reason,
      );

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ code: 'engine-missing' });
    expect(String((error as Error).message)).toContain('pnpm add pinets');
    expect((error as Error & { cause?: unknown }).cause).toBeInstanceOf(Error);
  });
});
