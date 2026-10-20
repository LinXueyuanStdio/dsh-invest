/**
 * 设置面（数据源 / 代理）的 agent 动作。
 *
 * 为什么单独一个文件、而不是塞进 `trading/actions.ts`：设置属于**工作区配置**，
 * 交易属于**工作区账本**，两者共用的只有「按调用方工作区解析」这条规则。混在
 * 一起会让 `trading/actions` 依赖 `InvestRuntime`，而交易层不该知道行情缓存怎么造。
 *
 * @module dsh-invest/host/actions/settings
 */

import type { ActionRunContext } from '../../shared/actions.ts';
import type { ActionRegistry } from '../../shared/actions/registry.ts';
import { BUILTIN_SOURCES } from '../../shared/sources.ts';
import type { PluginSourceInfo } from '../../shared/sources.ts';
import type { InvestRuntime } from '../settings/runtime.ts';

/** 注册选项。 */
export interface SettingsActionsOptions {
  /**
   * 插件注册的数据源（`investSources`）。
   *
   * 做成回调而不是数组:插件可以在 apply 之后才注册,拿一份快照就会把晚到的源
   * 永久漏掉。清单只用于「告诉 agent 有哪些 venue 可选」,不参与取数。
   */
  readonly pluginSources?: () => readonly Omit<PluginSourceInfo, 'venue'>[];
}

/** 会话线索 → 工作区解析入参。 */
function hintsOf(context: ActionRunContext | undefined): { cwd?: string; sessionId?: string } {
  return {
    ...(context?.cwd === undefined ? {} : { cwd: context.cwd }),
    ...(context?.sessionId === undefined ? {} : { sessionId: context.sessionId }),
  };
}

/**
 * 注册设置动作。
 * @param registry - 宿主动作注册表。
 * @param runtime - 设置/行情运行时。
 * @param options - 插件数据源清单（可选）。
 * @returns 幂等 disposer。
 */
export function registerSettingsActions(
  registry: ActionRegistry,
  runtime: InvestRuntime,
  options: SettingsActionsOptions = {},
): () => void {
  const disposers: Array<() => void> = [];
  const add = (action: Parameters<ActionRegistry['register']>[0]): void => {
    disposers.push(registry.register(action));
  };

  add({
    name: 'source.list', side: 'host', title: '列出可选的数据源（内置 + 插件）', idempotency: 'pure',
    args: { type: 'object' },
    run: async () => {
      const plugin = options.pluginSources?.() ?? [];
      // 内置在前、插件在后:与设置页的分组顺序一致,agent 读到的顺序和人看到的一样。
      return [...BUILTIN_SOURCES, ...plugin].map((source) => ({
        id: source.id, label: source.label, builtin: source.builtin === true,
        ...(source.assetClass === undefined ? {} : { assetClass: source.assetClass }),
        ...(source.marketType === undefined ? {} : { marketType: source.marketType }),
      }));
    },
  });

  /*
   * 数据源的单点开关。`settings.set` 已经能写，但 agent 要改「这一个源」时不该
   * 拼一份整表（拼错一次就把别的源关了）。这条是它真正会用的那个动作。
   */
  add({
    name: 'source.configure', side: 'host', title: '启用/停用一个数据源（并把它设为当前源）', idempotency: 'mutable',
    args: {
      type: 'object', required: ['id'],
      properties: {
        id: { type: 'string' }, enabled: { type: 'boolean' },
        /** 只对内置源有意义。 */
        baseUrl: { type: 'string' },
        /** 只对自定义源有意义（内置源用它取数会拼错地址）。 */
        urlTemplate: { type: 'string' },
        /** 只切当前源，不改开关。 */
        active: { type: 'boolean' },
      },
    },
    run: async (args, context) => {
      const value = args as { id: string; enabled?: boolean; baseUrl?: string; urlTemplate?: string; active?: boolean };
      const current = await runtime.read(hintsOf(context));
      const builtin = current.builtins.find((item) => item.id === value.id);
      const custom = current.custom.find((item) => item.id === value.id);
      if (builtin === undefined && custom === undefined) throw new Error(`unknown source: ${value.id}`);
      /*
       * 内置与自定义是两张表，但「改这一行」是同一件事：一个 apply，两份 patch。
       * 地址字段不同（内置是 baseUrl，自定义是 urlTemplate），把它们混成一个字段
       * 会让改自定义源的地址变成静默 no-op —— normalizeCustom 会把它丢掉。
       */
      const enabled = value.enabled === undefined ? {} : { enabled: value.enabled };
      const apply = <T extends { readonly id: string }>(items: readonly T[], patch: Record<string, unknown>): T[] =>
        Object.keys(patch).length === 0 ? [...items] : items.map((item) => (item.id === value.id ? { ...item, ...patch } : item));
      const next = {
        ...current,
        builtins: apply(current.builtins, { ...enabled, ...(value.baseUrl === undefined ? {} : { baseUrl: value.baseUrl }) }),
        custom: apply(current.custom, { ...enabled, ...(value.urlTemplate === undefined ? {} : { urlTemplate: value.urlTemplate }) }),
        // 启用一个源却不让它成为当前源，等于改了开关什么都没发生。
        ...(value.active === false ? {} : { activeProvider: value.id }),
      };
      const saved = await runtime.write(next, hintsOf(context));
      const savedBuiltin = saved.builtins.find((item) => item.id === value.id);
      const savedCustom = saved.custom.find((item) => item.id === value.id);
      return {
        settings: saved,
        source: savedBuiltin ?? savedCustom,
        activeProvider: saved.activeProvider,
      };
    },
  });
  add({
    name: 'update.check', side: 'host', title: '检查插件是否有新版本', idempotency: 'pure',
    args: { type: 'object' },
    /*
     * 界面上那个「检查更新」按钮的等价物。它不改任何状态，但**是**一个只在按钮里的
     * 能力 —— 用户问「你是不是最新版」时，agent 不该只能让他自己去点。
     */
    run: async (_args, context) => runtime.updateCheck(hintsOf(context)),
  });
  add({
    name: 'settings.get', side: 'host', title: '读当前工作区的设置（数据源/代理）', idempotency: 'pure',
    args: { type: 'object' },
    run: async (_args, context) => runtime.read(hintsOf(context)),
  });
  add({
    name: 'settings.set', side: 'host', title: '写设置（整份规整后落盘）', idempotency: 'mutable',
    args: {
      type: 'object', required: ['settings'],
      properties: {
        /**
         * 与 `GET /settings` 的形状一致。非法值会被 `normalizeSettings` 退回默认，
         * 而不是报错 —— 设置存储的契约是「永不抛错」。
         */
        settings: { type: 'object' },
      },
    },
    /*
     * 先读一次再合并：`write` 是**整份**规整，直接传半个对象会把没提到的字段
     * 打回出厂值。agent 改一项时不该顺手清掉用户刚配的代理。
     */
    run: async (args, context) => {
      const patch = (args as { settings: Record<string, unknown> }).settings;
      const current = await runtime.read(hintsOf(context));
      return runtime.write({ ...current, ...patch }, hintsOf(context));
    },
  });

  return () => {
    for (const dispose of disposers) dispose();
  };
}
