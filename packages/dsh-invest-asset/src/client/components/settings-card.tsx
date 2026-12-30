/**
 * 宿主机设置页里的偏好卡片。
 *
 * 数据态约定与核心一致:**编辑面**在没读到值时只说「正在读取」,不把默认值画成
 * 「当前设置」;读不到时给可重试说明(这里由 `configForms` 的快照状态表达)。
 *
 * @module dsh-invest-asset/client/components/settings-card
 */

import { useEffect, useState, type ReactElement } from 'react';
import { Button, IconChevronDownOutlineRegular, Menu, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import { useAssetKit, type LocaleSource } from '../viewkit.ts';
import { useAssetSettings, type AssetSettingsStore } from '../settings.ts';

/** 卡片 props。 */
export interface SettingsCardProps {
  readonly settings: AssetSettingsStore;
  readonly localeSource: LocaleSource;
}

/**
 * 造一张偏好卡片。
 * @param settings - 偏好 store。
 * @param localeSource - 语言面。
 * @returns 组件。
 */
export function makeSettingsCard(
  settings: AssetSettingsStore,
  localeSource: LocaleSource,
): () => ReactElement {
  return function AssetSettingsCard(): ReactElement {
    const { t } = useAssetKit(localeSource);
    const state = useAssetSettings(settings);
    const [menu, setMenu] = useState<'density' | 'defaultSlice'>();
    useEffect(() => {
      if (state.status !== 'ready' || !state.writable) setMenu(undefined);
    }, [state.status, state.writable]);
    if (state.status !== 'ready') {
      return <div role="status">{t(state.status === 'loading' ? 'settings.loading' : 'settings.unavailable')}</div>;
    }
    const choices = [
      {
        field: 'density', label: t('settings.density'),
        items: [
          { id: 'comfortable', label: t('settings.densityComfortable') },
          { id: 'compact', label: t('settings.densityCompact') },
        ],
      },
      {
        field: 'defaultSlice', label: t('settings.defaultSlice'),
        items: [
          { id: 'account', label: t('settings.sliceAccount') },
          { id: 'strategy', label: t('settings.sliceStrategy') },
        ],
      },
    ] as const;
    return (
      <div className="dsh-invest-asset-settings">
        <strong>{t('settings.title')}</strong>
        {choices.map(({ field, label, items }) => {
          const current = items.find((item) => item.id === state[field])?.label;
          const open = state.writable && menu === field;
          return (
            <div key={field} className="dsh-invest-asset-check">
              <span>{label}</span>
              <Menu
                open={open}
                align="end"
                portal
                items={[...items]}
                selectedId={state[field]}
                onClose={() => { setMenu(undefined); }}
                onSelect={(id) => {
                  setMenu(undefined);
                  if (state.writable && id !== state[field]) settings.set(field, id);
                }}
                anchor={(
                  <Button
                    type="button" variant="outline" size="sm"
                    aria-label={`${label}: ${current}`} aria-haspopup="menu" aria-expanded={open}
                    disabled={!state.writable}
                    onClick={() => { setMenu(open ? undefined : field); }}
                  >
                    {current}
                    <IconChevronDownOutlineRegular size={12} />
                  </Button>
                )}
              />
            </div>
          );
        })}
        <div className="dsh-invest-asset-check">
          <span>{t('settings.showReconciliation')}</span>
          <Switch
            label={t('settings.showReconciliation')}
            checked={state.showReconciliation}
            disabled={!state.writable}
            onChange={(checked) => { settings.set('showReconciliation', checked); }}
          />
        </div>
        <small>{t('settings.showReconciliationHint')}</small>
      </div>
    );
  };
}
