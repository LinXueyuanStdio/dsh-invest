/**
 * host 项目的全局 setup。
 *
 * 出站闸门是**进程级**的(配额属于本机出口 IP,不属于某个运行时),所以它会在
 * 用例之间留下冷却与计数。每个用例前换一份新的:测试要证明的是单次行为,不是
 * 「上一个用例把哪台主机打红过」。
 *
 * @module tests/host/setup
 */

import { beforeEach } from 'vitest';
import { resetHostGate } from '../../src/host/feed/host-gate.ts';

beforeEach(() => {
  resetHostGate();
});
