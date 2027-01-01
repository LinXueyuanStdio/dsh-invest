import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, inject, vi } from 'vitest';
import { returnError } from './contract.ts';

const { dir, contracts } = inject('resultContracts');
const seen = new Set();
const errors = new Set();

// run 抛错可能被业务层捕获并翻译为失败码。独立报告，既不改变调用结果也不会吞掉断言。
afterEach(() => {
  if (!errors.size) return;
  const message = [...errors].join('\n');
  errors.clear();
  throw Error(message);
});
afterAll(() => {
  // 每个测试文件单独记录覆盖的动作名，不保存输入、凭据或返回值。
  writeFileSync(join(dir, randomUUID()), JSON.stringify([...seen]));
});

function record(name, value) {
  if (!Object.hasOwn(contracts, name) || value?.ok === false) return;
  const error = returnError(name, contracts[name].schema, value);
  if (error) errors.add(error);
  else seen.add(name);
}

function observe(action) {
  // 工具协议用例会把同名的 echo 替身放进注册表，不能拿它充当业务实现的成功样本。
  if (contracts[action.name]?.title !== action.title) return action;
  return {
    ...action,
    async run(...args) {
      const value = await action.run(...args);
      record(action.name, value);
      return value;
    },
  };
}

function wrapRegistry(registry) {
  return { ...registry, register: action => registry.register(observe(action)) };
}

function wrap(id, key, decorate) {
  vi.doMock(id, async original => {
    const module = await original();
    return { ...module, [key]: decorate(module[key]) };
  });
}

wrap('../../src/shared/actions/registry.ts', 'createActionRegistry', create => (...args) => wrapRegistry(create(...args)));
// 元操作不经过业务注册表。截图另有一步在工具侧把 dataUrl 物化为文件。
vi.doMock('../../src/host/actions/tool.ts', async original => {
  const tool = await original();
  return {
    ...tool,
    async invoke(broker, input, ...rest) {
      const reply = await tool.invoke(broker, input, ...rest);
      if (reply.ok && Object.hasOwn(tool.META_ACTION_ARGS, input.name)) record(input.name, reply.result);
      return reply;
    },
    registerInvestActionTool(tools, ...rest) {
      return tool.registerInvestActionTool({
        register: definition => tools.register({
          ...definition,
          async execute(input, context) {
            const reply = await definition.execute(input, context);
            if (reply.ok && input.name === 'chart.screenshot') record(input.name, reply.result);
            return reply;
          },
        }),
      }, ...rest);
    },
  };
});

// 一部分插件单测通过本地注册表或直接构造动作来运行，保留实际工厂及其依赖。
const register = fn => (registry, ...args) => fn(wrapRegistry(registry), ...args);
const factory = fn => (...args) => fn(...args).map(observe);
const single = fn => (...args) => observe(fn(...args));
wrap('../../src/client/detail-chart-actions.ts', 'registerDetailChartActions', register);
wrap('../../../dsh-invest-canvas/src/host/actions.ts', 'registerCanvasActions', register);
wrap('../../../dsh-invest-home/src/host/actions.ts', 'registerHomeCardActions', register);
wrap('../../../dsh-invest-schedule/src/host/actions.ts', 'registerScheduleActions', register);
wrap('../../../dsh-invest-schedule/src/host/price-alert-actions.ts', 'registerPriceAlertActions', register);
wrap('../../../dsh-invest-indicator/src/host/actions.ts', 'registerIndicatorActions', register);
wrap('../../../dsh-invest-indicator/src/client/actions.ts', 'indicatorChartActions', factory);
wrap('../../../dsh-invest-watchlist/src/host/actions.ts', 'createWatchlistActions', factory);
wrap('../../../dsh-invest-watchlist/src/host/ai/actions.ts', 'createAiActions', factory);
wrap('../../../dsh-invest-watchlist/src/host/dynamic-actions.ts', 'createDynamicActions', factory);
wrap('../../../dsh-invest-ai/src/host/actions.ts', 'createAiActions', factory);
wrap('../../../../apps/dsh-invest-app-world/src/host/actions.ts', 'registerWorldActions', register);
wrap('../../../../integrations/dsh-invest-provider-eastmoney/src/host/actions.ts', 'researchPdfAction', single);
wrap('../../../../integrations/dsh-invest-provider-finnhub/src/host/actions.ts', 'finnhubDownloadAction', single);
