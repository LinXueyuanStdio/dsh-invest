import { createProviderExecutorUi, nameAndCodeIdentity, registerExecutorUi } from 'dsh-invest-executor-ui';

const components = createProviderExecutorUi({
  provider: 'infoway',
  mark: 'I',
  accent: '#5b9dff',
  name: (pluginId) => `Infoway ${pluginId.slice('infoway.'.length).toUpperCase()}`,
  symbolIdentity: nameAndCodeIdentity,
});

let activeRegistration: (() => void) | undefined;

/** 注册 `infoway.*` 的多市场 executor UI。 */
export function registerInfowayExecutorUI(ctx: { effect?: (fn: () => () => void, label?: string) => void }): void {
  const register = (): (() => void) => {
    if (activeRegistration !== undefined) return activeRegistration;
    const dispose = registerExecutorUi({
      pluginId: 'infoway.*',
      ...components,
    });
    activeRegistration = () => { activeRegistration = undefined; dispose(); };
    return activeRegistration;
  };
  if (typeof ctx.effect === 'function') { ctx.effect(register, 'infoway:executor-ui'); return; }
  register();
}
