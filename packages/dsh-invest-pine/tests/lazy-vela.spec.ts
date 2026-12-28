/**
 * 惰性 Vela 引擎:模块求值时不碰 Vela,第一次 prepare 才加载。
 *
 * 这一条钉的是**加载时机**,不是 Pine 语法:子插件的 client bundle 如果在顶层
 * import `@luxalgo/vela-pinets`,会抢在核心 workspace 之前注入 Vela 样式,图表
 * 界面会塌。这里把模块替身成可观测的构造器,证明默认路径确实延迟到 prepare。
 *
 * @module tests/lazy-vela
 */
import { describe, expect, it, vi } from 'vitest';

const ledger = vi.hoisted(() => ({
  created: [] as string[],
  prepared: [] as Array<{ source: string; id: string }>,
}));

vi.mock('@luxalgo/vela-pinets', () => {
  class Base {
    prepare(source: string, id: string): Promise<unknown> {
      ledger.prepared.push({ source, id });
      return Promise.resolve({ props: {}, inputs: [] });
    }
    execute(req: unknown): unknown {
      return { req };
    }
  }
  return {
    PineEngine: class extends Base {
      constructor() {
        super();
        ledger.created.push('main');
      }
    },
    PineWorkerEngine: class extends Base {
      constructor() {
        super();
        ledger.created.push('worker');
      }
    },
  };
});

import { createPineEngine } from '../src/client/engine.ts';

describe('惰性 Vela 引擎', () => {
  it('构造时不加载;第一次 prepare 才建主线程引擎,execute 随后委托', async () => {
    ledger.created.length = 0;
    ledger.prepared.length = 0;
    const engine = createPineEngine({ worker: false });
    expect(ledger.created).toEqual([]);
    const source = '//@version=6\nindicator("test")\nplot(close)';
    await engine.prepare(source, 'i1');
    await engine.prepare(source, 'i2');
    expect(ledger.created).toEqual(['main']);
    expect(ledger.prepared).toEqual([{ source, id: 'i1' }, { source, id: 'i2' }]);
  });
});
