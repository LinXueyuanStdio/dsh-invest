import { useContext, useEffect, useState } from 'react';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { KeyRound } from 'lucide-react';
import type { Translate } from '../i18n.ts';
import type { DatasetState } from '../use-dataset.ts';
import { FrameSources } from './card-sources.tsx';
import { CardMenuContext, sourceName } from './card-menu.tsx';

type Provider = { id: string; source: string };

/** 同一张卡的多组参数合并查询，避免每个指数都给出一份相同的配置入口。 */
function groupsOf(states: readonly DatasetState<unknown>[]) {
  const groups = new Map<string, Set<string>>();
  for (const state of states) {
    if (state.status !== 'unconfigured') continue;
    for (const { scene, key } of state.requests ?? []) {
      const keys = groups.get(scene) ?? new Set();
      keys.add(key);
      groups.set(scene, keys);
    }
  }
  return [...groups].map(([scene, keys]) => ({ scene, keys: [...keys] }));
}

/** 保留原有订阅，保存凭据后由宿主 refreshScenes 推来新帧。 */
export function SourceSetup({ states, t, label }: {
  states: readonly DatasetState<unknown>[];
  t: Translate;
  /** 有独立名称的行或行情格保留名称，用紧凑的配置入口代替空报价。 */
  label?: string;
}) {
  const { sceneSelection, preferences, seat } = useContext(CardMenuContext) ?? {};
  const key = JSON.stringify(groupsOf(states));
  const [result, setResult] = useState<{ key: string; providers: Provider[] }>();
  useEffect(() => {
    if (!preferences || !sceneSelection) return;
    let live = true;
    const groups: ReturnType<typeof groupsOf> = JSON.parse(key);
    void Promise.all(groups.map(({ scene, keys }) =>
      sceneSelection.choices(scene, keys.map(params => JSON.parse(params))).catch(() => undefined)))
      .then(options => {
        if (!live) return;
        const providers = new Map<string, Provider>();
        for (const choice of options) {
          if (!choice) continue;
          for (const { status, providerId, source } of choice.candidates) {
            if (choice.mode === 'auto' && choice.pinned && source !== choice.pinned) continue;
            if (status === 'unconfigured' && providerId) providers.set(providerId, { id: providerId, source });
          }
        }
        setResult({ key, providers: [...providers.values()] });
      });
    return () => { live = false; };
  }, [key, preferences, sceneSelection]);

  const providers = result?.key === key ? result.providers : [];
  const loading = sceneSelection && result?.key !== key;
  return <div className="dsh-invest-market-source-setup" data-compact={label ? true : undefined}>
    <FrameSources states={states} t={t} />
    <strong><KeyRound size={15} aria-hidden="true" />{label ?? t('state.unconfigured')}</strong>
    <span role="status" className={label ? 'dsh-invest-market-sr-only' : undefined}>{t('state.unconfiguredHint')}</span>
    {preferences && <div>
      {loading ? <Button size="sm" variant="outline" disabled>{t('state.loading')}</Button>
        : providers.length ? providers.map(provider => (
        <Button key={provider.id} size="sm" variant="outline"
          onClick={() => preferences.open('providers', seat, provider.id)}>
          {t('source.configure', { name: sourceName(provider.source, t) })}
        </Button>
      )) : <Button size="sm" variant="outline" onClick={() => preferences.open('providers', seat)}>
        {t('source.settings')}
      </Button>}
    </div>}
  </div>;
}
