/**
 * host 侧用例的公共前置。
 *
 * 生产默认的按主机配额（3 发突发、0.8 发/秒）对单测只有坏处：每个用例都在毫秒内
 * 连发十几枪，真等下去只是在测 `setTimeout`。配额本身由 `tests/pacing.spec.ts`
 * 用注入的时钟单独钉住。
 */

import { configurePacing } from '../src/host/pacing.ts';

configurePacing({ perSecond: Number.POSITIVE_INFINITY });
