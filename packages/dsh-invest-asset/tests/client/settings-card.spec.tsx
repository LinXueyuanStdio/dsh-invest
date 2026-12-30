import { expect, it } from 'vitest';
import { makeSettingsCard } from '../../src/client/components/settings-card.tsx';
import { createLocaleSource } from '../../src/client/i18n.ts';
import { createAssetSettings, DEFAULT_PREFS } from '../../src/client/settings.ts';
import { flush, mount } from './helpers/kit.ts';

it('keeps unread values hidden and applies choices to the asset preferences only when writable', async () => {
  const settings = createAssetSettings();
  const Card = makeSettingsCard(settings, createLocaleSource());
  const view = mount(<Card />);
  try {
    expect(view.query('button')).toBeNull();
    const attach = (writable: boolean) => settings.attach({
      getSnapshot: () => ({ status: 'ready', writable, value: DEFAULT_PREFS }),
      subscribe: () => () => undefined,
      set: async () => undefined,
    });
    await flush(() => { attach(false); });
    expect(view.queryAll('[aria-haspopup="menu"]:disabled')).toHaveLength(2);
    expect(view.query('[role="switch"]:disabled')).not.toBeNull();
    await flush(() => { attach(true); });
    await flush(() => { (view.query('[aria-haspopup="menu"]') as HTMLElement).click(); });
    await flush(() => { attach(false); });
    await flush(() => { attach(true); });
    expect(view.query('[aria-expanded="true"]')).toBeNull();
    await flush(() => { (view.query('[aria-haspopup="menu"]') as HTMLElement).click(); });
    const options = document.querySelectorAll<HTMLElement>('[role="menuitem"]');
    await flush(() => { options[1]!.click(); });
    expect(settings.getSnapshot().density).toBe('compact');
    expect(view.query('[aria-expanded="true"]')).toBeNull();
    await flush(() => { (view.query('[role="switch"]') as HTMLElement).click(); });
    expect(settings.getSnapshot().showReconciliation).toBe(!DEFAULT_PREFS.showReconciliation);
  } finally {
    view.unmount();
  }
});
