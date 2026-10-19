/**
 * 数据源偏好对话框(代理 / 金融数据 / 关于)。
 *
 * ## 为什么自己写,不用宿主原语
 *
 * 宿主的对话框与表单原语在 `@deepseek-ai/dsh-client-ui-primitives` 里,而一旦
 * 依赖一个 `@deepseek-ai/dsh-*` 包,harness 的插件兼容预检就会开始审查本插件
 * (见 COMPATIBILITY.md)。这里的需要很小:一个遮罩、一个居中的面板、三个 tab ——
 * 用仓库自己的 `dsh-invest-*` 样式就能说完。
 *
 * ## 为什么 portal 到 body
 *
 * 图表页的根开了 `container-type`(容器查询的前提)。尺寸 containment 会让该元素
 * 成为其 `position: fixed` 后代的**包含块** —— 覆盖层如果留在原地,会只盖住右侧栏
 * 那一块而不是整个页面。所以这个组件 portal 到 `document.body`,样式表里那条
 * 关于 fixed 的注意事项才不适用。
 *
 * ## 状态归属
 *
 * 对话框只改**草稿**:真正的保存由页面交给 `shell.settings.write`(宿主规整后的
 * 那份才是准),所以取消是零成本的,而保存后界面一定与磁盘一致。读取失败时这里
 * 只画一行错误 + 重试,不去猜默认值 —— 那是「把默认值画成当前设置」的老问题。
 *
 * @module dsh-invest/client/components/preferences-dialog
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Database, History, Info, Network, SlidersHorizontal, Wallet, X } from 'lucide-react';
import type { UpdateCheckResult } from '../../shared/about.ts';
import type { PluginSourceInfo } from '../../shared/sources.ts';
import {
  PLUGIN_AUTHOR,
  PLUGIN_CHANGELOG,
  PLUGIN_GITHUB,
  PLUGIN_HOME,
  PLUGIN_ISSUES,
  PLUGIN_LICENSE,
  PLUGIN_LICENSE_URL,
} from '../../shared/about.ts';
import { describeError } from '../../shared/errors.ts';
import {
  DEFAULT_PROVIDER_PROXY,
  DEFAULT_SETTINGS,
  DIRECT_PREFIX,
  DIRECT_PROVIDERS,
  isCustomProviderId,
  isHttpUrl,
  MAX_CUSTOM_PROVIDERS,
  type BuiltinProviderSettings,
  type CustomProviderSettings,
  type DirectProviderSettings,
  type InvestSettings,
  type ProviderProxySettings,
} from '../../shared/settings.ts';
import type { Translate } from '../i18n.ts';
import type { TradingApi } from '../trading-api.ts';
import { TradingAccounts } from './trading-accounts.tsx';

/** 三个 tab;顺序即渲染顺序。 */
const TABS = [
  { id: 'general', label: 'prefs.tab.general', Icon: SlidersHorizontal },
  { id: 'replay', label: 'prefs.tab.replay', Icon: History },
  { id: 'proxy', label: 'prefs.tab.proxy', Icon: Network },
  { id: 'data', label: 'prefs.tab.data', Icon: Database },
  { id: 'trading', label: 'prefs.tab.trading', Icon: Wallet },
  { id: 'about', label: 'prefs.tab.about', Icon: Info },
] as const;

/** tab id。 */
export type SettingsTabId = (typeof TABS)[number]['id'];
type TabId = SettingsTabId;

/** 「添加自定义数据源」表单的草稿。 */
interface AddDraft {
  id: string;
  label: string;
  urlTemplate: string;
  enabled: boolean;
}

/** 空表单;默认启用(新加一个源通常就是想用)。 */
const EMPTY_ADD: AddDraft = { id: '', label: '', urlTemplate: '', enabled: true };

/** 更新检查的界面状态。 */
type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'done'; result: UpdateCheckResult }
  | { kind: 'failed'; message: string };

/** 对话框入参。 */
export interface PreferencesDialogProps {
  /** 翻译函数。 */
  readonly t: Translate;
  /** 已读到的设置;未读到(加载中/失败)时缺席。 */
  readonly settings?: InvestSettings;
  /** 读取失败的说明(与 `settings` 互斥)。 */
  readonly error?: string;
  /** 重新读取(失败时的重试入口)。 */
  readonly onRetry: () => void;
  /** 关闭(Esc / 遮罩 / 取消)。 */
  readonly onClose: () => void;
  /** 保存;resolve 宿主规整后的设置,reject 时对话框留在原地显示原因。 */
  readonly onSave: (next: InvestSettings) => Promise<InvestSettings>;
  /** 检查更新;网络失败会 reject。 */
  readonly checkUpdate: () => Promise<UpdateCheckResult>;
  /** 读取其他 DSH 插件注册的数据源。 */
  readonly loadSources: () => Promise<readonly PluginSourceInfo[]>;
  /** 交易运行时；没有时交易账户页只显示不可用。 */
  readonly trading?: TradingApi;
  /** 打开时选中的 tab;缺省通用。 */
  readonly initialTab?: SettingsTabId;
  /** 插件版本(构建注入)。 */
  readonly version: string;
  /** 构建时间戳(构建注入)。 */
  readonly build: string;
}

/**
 * 数据源偏好对话框。
 * @param props - 见 {@link PreferencesDialogProps}。
 * @returns portal 到 body 的覆盖层。
 */
export function PreferencesDialog({
  t,
  settings,
  error,
  onRetry,
  onClose,
  onSave,
  checkUpdate,
  loadSources,
  trading,
  initialTab,
  version,
  build,
}: PreferencesDialogProps): ReactElement {
  const [tab, setTab] = useState<TabId>(initialTab ?? 'general');
  const [draft, setDraft] = useState<InvestSettings | undefined>(settings);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | undefined>(undefined);
  const [update, setUpdate] = useState<UpdateState>({ kind: 'idle' });
  const [add, setAdd] = useState<AddDraft>(EMPTY_ADD);
  const [addError, setAddError] = useState<string | undefined>(undefined);
  const [pluginSources, setPluginSources] = useState<readonly PluginSourceInfo[]>([]);
  const [pluginError, setPluginError] = useState<string | undefined>(undefined);
  const [pluginReload, setPluginReload] = useState(0);
  const firstControl = useRef<HTMLButtonElement | null>(null);

  // 重新读取成功后把草稿换成宿主给的那份(失败时不会走到这里)。
  useEffect(() => { setDraft(settings); }, [settings]);

  // 插件数据源由别的插件异步注册:打开对话框时读一次,失败给可重试说明。
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const sources = await loadSources();
        if (cancelled) return;
        // 内置源已经在「数据源」列表里;插件区只列真正的插件源。
        setPluginSources(sources.filter((source) => source.builtin !== true));
        setPluginError(undefined);
      } catch (failure) {
        if (cancelled) return;
        setPluginError(describeError(failure));
      }
    })();
    return () => { cancelled = true; };
  }, [loadSources, pluginReload]);

  // 打开即聚焦第一个控件(键盘用户不必先 Tab 一圈才能离开 Esc 之外的路径)。
  useEffect(() => { firstControl.current?.focus(); }, []);

  // Esc 关;挂在 document 上是因为 portal 的焦点可能在任意子元素上。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('keydown', onKeyDown); };
  }, [onClose]);

  /** 只改一项内置源。 */
  const patchBuiltin = (id: string, patch: Partial<BuiltinProviderSettings>): void => {
    setDraft((current) => current === undefined ? current : {
      ...current,
      builtins: current.builtins.map((provider) =>
        provider.id === id ? { ...provider, ...patch } : provider),
    });
  };

  /** 只改一项自定义源。 */
  const patchCustom = (id: string, patch: Partial<CustomProviderSettings>): void => {
    setDraft((current) => current === undefined ? current : {
      ...current,
      custom: current.custom.map((provider) =>
        provider.id === id ? { ...provider, ...patch } : provider),
    });
  };

  /**
   * 开关类改动立即落盘(对齐 dsh-git 的偏好行为:开关不是草稿,改了就生效)。
   * 文本框仍然留在草稿里,由底部「保存」统一提交;否则每敲一个字符就发一次 PUT。
   */
  const autoSave = async (next: InvestSettings): Promise<void> => {
    setDraft(next);
    if (saving) return;
    setSaving(true);
    setSaveError(undefined);
    try {
      const saved = await onSave(next);
      setDraft(saved);
    } catch (failure) {
      setSaveError(t('prefs.saveFailed', { message: describeError(failure) }));
    } finally {
      setSaving(false);
    }
  };

  /** 选当前源:与开关一样立即落盘,图表马上切过去。 */
  const chooseActive = (providerId: string): void => {
    if (draft === undefined) return;
    void autoSave({ ...draft, activeProvider: providerId });
  };

  /** 只改一项浏览器直连源。 */
  const patchDirect = (id: string, patch: Partial<DirectProviderSettings>): void => {
    setDraft((current) => current === undefined ? current : {
      ...current,
      direct: current.direct.map((provider) =>
        provider.id === id ? { ...provider, ...patch } : provider),
    });
  };

  /** 删除一项自定义源;如果它正好是当前源,交给宿主在保存时重新选。 */
  const removeCustom = (id: string): void => {
    setDraft((current) => current === undefined ? current : {
      ...current,
      custom: current.custom.filter((provider) => provider.id !== id),
    });
  };

  /** 把新加的表单并进草稿;校验失败时只更新表单错误,不动草稿。 */
  const addCustom = (): void => {
    if (draft === undefined) return;
    const id = add.id.trim().toLowerCase();
    if (!isCustomProviderId(id)) {
      setAddError(t('prefs.data.invalidId'));
      return;
    }
    if (draft.builtins.some((provider) => provider.id === id)
      || draft.custom.some((provider) => provider.id === id)) {
      setAddError(t('prefs.data.duplicateId', { id }));
      return;
    }
    const urlTemplate = add.urlTemplate.trim();
    if (!isHttpUrl(urlTemplate)) {
      setAddError(t('prefs.invalidProvider', { id }));
      return;
    }
    if (draft.custom.length >= MAX_CUSTOM_PROVIDERS) {
      setAddError(t('prefs.data.tooMany', { max: MAX_CUSTOM_PROVIDERS }));
      return;
    }
    const label = add.label.trim();
    setDraft({
      ...draft,
      custom: [...draft.custom, {
        id,
        label: label === '' ? id : label,
        urlTemplate,
        enabled: add.enabled,
        proxy: { ...DEFAULT_PROVIDER_PROXY },
      }],
    });
    setAdd(EMPTY_ADD);
    setAddError(undefined);
  };

  /** 保存前的表单校验:返回一句错误,或 undefined。 */
  const invalidOf = (candidate: InvestSettings): string | undefined => {
    if (candidate.proxy.enabled && !isHttpUrl(candidate.proxy.url)) {
      return t('prefs.invalidProxy');
    }
    for (const provider of candidate.builtins) {
      if (provider.enabled && !isHttpUrl(provider.baseUrl)) {
        return t('prefs.invalidProvider', { id: provider.id });
      }
      if (provider.enabled && provider.proxy.mode === 'custom' && !isHttpUrl(provider.proxy.url)) {
        return t('prefs.invalidProviderProxy', { id: provider.id });
      }
    }
    for (const provider of candidate.custom) {
      if (provider.enabled && !isHttpUrl(provider.urlTemplate)) {
        return t('prefs.invalidProvider', { id: provider.id });
      }
      if (provider.enabled && provider.proxy.mode === 'custom' && !isHttpUrl(provider.proxy.url)) {
        return t('prefs.invalidProviderProxy', { id: provider.id });
      }
    }
    return undefined;
  };

  /** 保存:先本地校验,再交给页面(PUT + 切换图表)。 */
  const save = async (): Promise<void> => {
    if (draft === undefined || saving) return;
    const invalid = invalidOf(draft);
    if (invalid !== undefined) {
      setSaveError(invalid);
      return;
    }
    setSaving(true);
    setSaveError(undefined);
    try {
      await onSave(draft);
      onClose();
    } catch (failure) {
      setSaveError(t('prefs.saveFailed', { message: describeError(failure) }));
    } finally {
      setSaving(false);
    }
  };

  /** 跑一次更新检查;网络失败折成同一行错误。 */
  const runCheck = async (): Promise<void> => {
    setUpdate({ kind: 'checking' });
    try {
      setUpdate({ kind: 'done', result: await checkUpdate() });
    } catch (failure) {
      setUpdate({ kind: 'failed', message: describeError(failure) });
    }
  };

  /** 每个子页面的标题区。dialog 本身没有标题,页面自己回答「这一页是什么」。 */
  const sectionHead = (title: string, description: string): ReactElement => (
    <header className="dsh-invest-dialog-section-head">
      <h3 className="dsh-invest-dialog-section-title">{title}</h3>
      <p className="dsh-invest-dialog-section-desc">{description}</p>
    </header>
  );

  /** 回放页:速度、自动播放与 Vela 自带的水印。 */
  const replayPanel = (current: InvestSettings): ReactElement => (
    <div className="dsh-invest-dialog-panel">
      {sectionHead(t('prefs.tab.replay'), t('prefs.replay.desc'))}
      <div className="dsh-invest-dialog-card">
        <label className="dsh-invest-dialog-field">
          <span>{t('prefs.replay.speed')}</span>
          <select
            className="dsh-invest-dialog-input"
            value={current.replay.intervalMs}
            onChange={(event) => {
              const intervalMs = Number(event.currentTarget.value);
              setDraft({ ...current, replay: { ...current.replay, intervalMs } });
            }}
          >
            <option value={500}>{t('prefs.replay.speedFast')}</option>
            <option value={1000}>{t('prefs.replay.speedNormal')}</option>
            <option value={2000}>{t('prefs.replay.speedSlow')}</option>
          </select>
        </label>
        <p className="dsh-invest-dialog-hint">{t('prefs.replay.hint')}</p>
        <label className="dsh-invest-dialog-toggle-row">
          <span className="dsh-invest-dialog-toggle-copy">
            <span className="dsh-invest-dialog-toggle-title">{t('prefs.replay.autoPlay')}</span>
            <span className="dsh-invest-dialog-toggle-desc">{t('prefs.replay.autoPlayDesc')}</span>
          </span>
          <input
            type="checkbox"
            className="dsh-invest-dialog-switch"
            checked={current.replay.autoPlay}
            onChange={(event) => {
              const autoPlay = event.currentTarget.checked;
              setDraft({ ...current, replay: { ...current.replay, autoPlay } });
            }}
          />
        </label>
        <label className="dsh-invest-dialog-toggle-row">
          <span className="dsh-invest-dialog-toggle-copy">
            <span className="dsh-invest-dialog-toggle-title">{t('prefs.replay.watermark')}</span>
            <span className="dsh-invest-dialog-toggle-desc">{t('prefs.replay.watermarkDesc')}</span>
          </span>
          <input
            type="checkbox"
            className="dsh-invest-dialog-switch"
            checked={current.replay.watermark}
            onChange={(event) => {
              const watermark = event.currentTarget.checked;
              setDraft({ ...current, replay: { ...current.replay, watermark } });
            }}
          />
        </label>
      </div>
    </div>
  );

  /** 通用页:紧凑布局、语言说明与恢复默认。 */
  const generalPanel = (current: InvestSettings): ReactElement => (
    <div className="dsh-invest-dialog-panel">
      {sectionHead(t('prefs.tab.general'), t('prefs.general.desc'))}
      <div className="dsh-invest-dialog-card">
        <label className="dsh-invest-dialog-toggle-row">
          <span className="dsh-invest-dialog-toggle-copy">
            <span className="dsh-invest-dialog-toggle-title">{t('prefs.general.compact')}</span>
            <span className="dsh-invest-dialog-toggle-desc">{t('prefs.general.compactDesc')}</span>
          </span>
          <input
            type="checkbox"
            className="dsh-invest-dialog-switch"
            checked={current.general.compact}
            onChange={(event) => {
              const compact = event.currentTarget.checked;
              setDraft({ ...current, general: { ...current.general, compact } });
            }}
          />
        </label>
      </div>
      <div className="dsh-invest-dialog-note-card">
        <span className="dsh-invest-dialog-note-title">{t('prefs.general.language')}</span>
        <p className="dsh-invest-dialog-hint">{t('prefs.general.languageHint')}</p>
      </div>
      <div className="dsh-invest-dialog-actions">
        <button
          type="button"
          className="dsh-invest-dialog-button"
          onClick={() => { setDraft(DEFAULT_SETTINGS); }}
        >
          {t('prefs.general.reset')}
        </button>
      </div>
    </div>
  );

  /** 代理页。 */
  const proxyPanel = (current: InvestSettings): ReactElement => (
    <div className="dsh-invest-dialog-panel">
      {sectionHead(t('prefs.tab.proxy'), t('prefs.proxy.desc'))}
      <div className="dsh-invest-dialog-card">
        <label className="dsh-invest-dialog-toggle-row">
          <span className="dsh-invest-dialog-toggle-copy">
            <span className="dsh-invest-dialog-toggle-title">{t('prefs.proxy.enabled')}</span>
            <span className="dsh-invest-dialog-toggle-desc">{t('prefs.proxy.enabledDesc')}</span>
          </span>
          <input
            type="checkbox"
            className="dsh-invest-dialog-switch"
            checked={current.proxy.enabled}
            onChange={(event) => {
              const enabled = event.currentTarget.checked;
              void autoSave({ ...current, proxy: { ...current.proxy, enabled } });
            }}
          />
        </label>
        <label className="dsh-invest-dialog-field">
          <span>{t('prefs.proxy.url')}</span>
          <input
            className="dsh-invest-dialog-input"
            value={current.proxy.url}
            placeholder="http://127.0.0.1:7890"
            spellCheck={false}
            disabled={!current.proxy.enabled}
            onChange={(event) => {
              const url = event.currentTarget.value;
              setDraft({ ...current, proxy: { ...current.proxy, url } });
            }}
          />
        </label>
        <p className="dsh-invest-dialog-hint">{t('prefs.proxy.hint')}</p>
      </div>
      <div className="dsh-invest-dialog-note-card">
        <span className="dsh-invest-dialog-note-title">{t('prefs.proxy.scopeTitle')}</span>
        <p className="dsh-invest-dialog-hint">{t('prefs.proxy.socks')}</p>
      </div>
    </div>
  );

  /** 一个宿主源的代理选择:跟随全局 / 不使用 / 自定义。 */
  const proxyEditor = (
    proxy: ProviderProxySettings,
    onChange: (next: ProviderProxySettings) => void,
  ): ReactElement => (
    <div className="dsh-invest-dialog-provider-proxy">
      <label className="dsh-invest-dialog-field">
        <span>{t('prefs.data.proxy')}</span>
        <select
          className="dsh-invest-dialog-input"
          value={proxy.mode}
          onChange={(event) => {
            const mode = event.currentTarget.value;
            onChange({ ...proxy, mode: mode === 'none' || mode === 'custom' ? mode : 'global' });
          }}
        >
          <option value="global">{t('prefs.data.proxyGlobal')}</option>
          <option value="none">{t('prefs.data.proxyNone')}</option>
          <option value="custom">{t('prefs.data.proxyCustom')}</option>
        </select>
      </label>
      {proxy.mode === 'custom' ? (
        <label className="dsh-invest-dialog-field">
          <span>{t('prefs.data.proxyUrl')}</span>
          <input
            className="dsh-invest-dialog-input"
            value={proxy.url}
            placeholder="http://127.0.0.1:7890"
            spellCheck={false}
            onChange={(event) => { onChange({ ...proxy, url: event.currentTarget.value }); }}
          />
        </label>
      ) : null}
    </div>
  );

  /** 一项内置源。 */
  const builtinRow = (provider: BuiltinProviderSettings): ReactElement => (
    <div
      className="dsh-invest-dialog-provider"
      key={`builtin:${provider.id}`}
      data-active={provider.id === draft?.activeProvider}
    >
      <div className="dsh-invest-dialog-provider-head">
        <label className="dsh-invest-dialog-check">
          <input
            type="checkbox"
            className="dsh-invest-dialog-switch dsh-invest-dialog-provider-switch"
            checked={provider.enabled}
            aria-label={`${provider.label} ${t('prefs.data.enabled')}`}
            onChange={(event) => { patchBuiltin(provider.id, { enabled: event.currentTarget.checked }); }}
          />
          <span className="dsh-invest-dialog-provider-name">{provider.label}</span>
        </label>
        <span className="dsh-invest-dialog-kind">{t('prefs.data.builtin')}</span>
        <code className="dsh-invest-dialog-provider-code">{provider.id.toUpperCase()}.HOST</code>
        <div className="dsh-invest-dialog-provider-actions">
          <button
            type="button"
            className="dsh-invest-dialog-use"
            aria-pressed={provider.id === draft?.activeProvider}
            onClick={() => { chooseActive(provider.id); }}
          >
            {provider.id === draft?.activeProvider ? t('prefs.data.active') : t('prefs.data.setActive')}
          </button>
        </div>
      </div>
      <div className="dsh-invest-dialog-provider-fields">
        <label className="dsh-invest-dialog-field">
          <span>{t('prefs.data.label')}</span>
          <input
            className="dsh-invest-dialog-input"
            value={provider.label}
            onChange={(event) => { patchBuiltin(provider.id, { label: event.currentTarget.value }); }}
          />
        </label>
        <label className="dsh-invest-dialog-field">
          <span>{t('prefs.data.baseUrl')}</span>
          <input
            className="dsh-invest-dialog-input"
            value={provider.baseUrl}
            spellCheck={false}
            onChange={(event) => { patchBuiltin(provider.id, { baseUrl: event.currentTarget.value }); }}
          />
        </label>
      </div>
      {proxyEditor(provider.proxy, (proxy) => { patchBuiltin(provider.id, { proxy }); })}
    </div>
  );

  /** 一项自定义源。 */
  const customRow = (provider: CustomProviderSettings): ReactElement => (
    <div
      className="dsh-invest-dialog-provider"
      key={`custom:${provider.id}`}
      data-active={provider.id === draft?.activeProvider}
    >
      <div className="dsh-invest-dialog-provider-head">
        <label className="dsh-invest-dialog-check">
          <input
            type="checkbox"
            className="dsh-invest-dialog-switch dsh-invest-dialog-provider-switch"
            checked={provider.enabled}
            aria-label={`${provider.label} ${t('prefs.data.enabled')}`}
            onChange={(event) => { patchCustom(provider.id, { enabled: event.currentTarget.checked }); }}
          />
          <span className="dsh-invest-dialog-provider-name">{provider.id}</span>
        </label>
        <span className="dsh-invest-dialog-kind">{t('prefs.data.custom')}</span>
        <code className="dsh-invest-dialog-provider-code">{provider.id.toUpperCase()}.HOST</code>
        <div className="dsh-invest-dialog-provider-actions">
          <button
            type="button"
            className="dsh-invest-dialog-use"
            aria-pressed={provider.id === draft?.activeProvider}
            onClick={() => { chooseActive(provider.id); }}
          >
            {provider.id === draft?.activeProvider ? t('prefs.data.active') : t('prefs.data.setActive')}
          </button>
          <button
            type="button"
            className="dsh-invest-dialog-remove"
            aria-label={t('prefs.data.removeNamed', { id: provider.id })}
            onClick={() => { removeCustom(provider.id); }}
          >
            {t('prefs.data.remove')}
          </button>
        </div>
      </div>
      <div className="dsh-invest-dialog-provider-fields">
        <label className="dsh-invest-dialog-field">
          <span>{t('prefs.data.label')}</span>
          <input
            className="dsh-invest-dialog-input"
            value={provider.label}
            onChange={(event) => { patchCustom(provider.id, { label: event.currentTarget.value }); }}
          />
        </label>
        <label className="dsh-invest-dialog-field">
          <span>{t('prefs.data.template')}</span>
          <input
            className="dsh-invest-dialog-input"
            value={provider.urlTemplate}
            spellCheck={false}
            onChange={(event) => { patchCustom(provider.id, { urlTemplate: event.currentTarget.value }); }}
          />
        </label>
      </div>
      {proxyEditor(provider.proxy, (proxy) => { patchCustom(provider.id, { proxy }); })}
    </div>
  );

  /** 一项浏览器直连源。 */
  const directRow = (provider: DirectProviderSettings): ReactElement => (
    <div
      className="dsh-invest-dialog-provider"
      key={`direct:${provider.id}`}
      data-active={`${DIRECT_PREFIX}${provider.id}` === draft?.activeProvider}
    >
      <div className="dsh-invest-dialog-provider-head">
        <label className="dsh-invest-dialog-check">
          <input
            type="checkbox"
            className="dsh-invest-dialog-switch dsh-invest-dialog-provider-switch"
            checked={provider.enabled}
            aria-label={`${provider.label} ${t('prefs.data.enabled')}`}
            onChange={(event) => { patchDirect(provider.id, { enabled: event.currentTarget.checked }); }}
          />
          <span className="dsh-invest-dialog-provider-name">{provider.label}</span>
        </label>
        <span className="dsh-invest-dialog-kind">{t('prefs.data.direct')}</span>
        <code className="dsh-invest-dialog-provider-code">{provider.id.toUpperCase()}</code>
        <div className="dsh-invest-dialog-provider-actions">
          <button
            type="button"
            className="dsh-invest-dialog-use"
            aria-pressed={`${DIRECT_PREFIX}${provider.id}` === draft?.activeProvider}
            onClick={() => { chooseActive(`${DIRECT_PREFIX}${provider.id}`); }}
          >
            {`${DIRECT_PREFIX}${provider.id}` === draft?.activeProvider
              ? t('prefs.data.active')
              : t('prefs.data.setActive')}
          </button>
        </div>
      </div>
      <p className="dsh-invest-dialog-hint">{t('prefs.data.directHint')}</p>
    </div>
  );

  /** 金融数据页。 */
  const dataPanel = (current: InvestSettings): ReactElement => (
    <div className="dsh-invest-dialog-panel">
      {sectionHead(t('prefs.tab.data'), t('prefs.data.desc'))}
      <p className="dsh-invest-dialog-hint">{t('prefs.data.intro')}</p>
      <div className="dsh-invest-dialog-list-head">
        <span>{t('prefs.data.hostTitle')}</span>
        <span className="dsh-invest-dialog-count">
          {current.builtins.filter((provider) => provider.enabled).length
            + current.custom.filter((provider) => provider.enabled).length}
        </span>
      </div>
      {current.builtins.map(builtinRow)}
      {current.custom.map(customRow)}
      <div className="dsh-invest-dialog-list-head">
        <span>{t('prefs.data.pluginTitle')}</span>
        <span className="dsh-invest-dialog-count">{pluginSources.length}</span>
      </div>
      {pluginError === undefined ? null : (
        <div className="dsh-invest-dialog-note-card">
          <p className="dsh-invest-dialog-error">
            {t('prefs.data.pluginError', { message: pluginError })}
          </p>
          <div className="dsh-invest-dialog-actions">
            <button
              type="button"
              className="dsh-invest-dialog-button"
              onClick={() => { setPluginReload((count) => count + 1); }}
            >
              {t('prefs.retry')}
            </button>
          </div>
        </div>
      )}
      {pluginSources.length === 0 && pluginError === undefined ? (
        <p className="dsh-invest-dialog-hint">{t('prefs.data.pluginEmpty')}</p>
      ) : null}
      {pluginSources.map((source) => (
        <div className="dsh-invest-dialog-plugin" key={source.id}>
          <div className="dsh-invest-dialog-provider-head">
            <span className="dsh-invest-dialog-provider-name">{source.label}</span>
            <span className="dsh-invest-dialog-kind">{t('prefs.data.plugin')}</span>
            <code className="dsh-invest-dialog-provider-code">{source.id}</code>
          </div>
          {source.description === undefined ? null : (
            <p className="dsh-invest-dialog-hint">{source.description}</p>
          )}
        </div>
      ))}
      <div className="dsh-invest-dialog-list-head">
        <span>{t('prefs.data.directTitle')}</span>
        <span className="dsh-invest-dialog-count">
          {current.direct.filter((provider) => provider.enabled).length}
        </span>
      </div>
      <p className="dsh-invest-dialog-hint">{t('prefs.data.directDesc')}</p>
      {current.direct.map(directRow)}
      {current.builtins.every((provider) => !provider.enabled)
        && current.custom.every((provider) => !provider.enabled)
        ? <p className="dsh-invest-dialog-error">{t('prefs.data.empty')}</p>
        : null}
      <div className="dsh-invest-dialog-add">
        <h4 className="dsh-invest-dialog-subtitle">{t('prefs.data.addTitle')}</h4>
        <p className="dsh-invest-dialog-hint">{t('prefs.data.contract')}</p>
        <label className="dsh-invest-dialog-field">
          <span>{t('prefs.data.id')}</span>
          <input
            className="dsh-invest-dialog-input"
            value={add.id}
            placeholder="myapi"
            spellCheck={false}
            onChange={(event) => { setAdd({ ...add, id: event.currentTarget.value }); }}
          />
        </label>
        <p className="dsh-invest-dialog-hint">{t('prefs.data.idHint')}</p>
        <label className="dsh-invest-dialog-field">
          <span>{t('prefs.data.label')}</span>
          <input
            className="dsh-invest-dialog-input"
            value={add.label}
            onChange={(event) => { setAdd({ ...add, label: event.currentTarget.value }); }}
          />
        </label>
        <label className="dsh-invest-dialog-field">
          <span>{t('prefs.data.template')}</span>
          <input
            className="dsh-invest-dialog-input"
            value={add.urlTemplate}
            placeholder={'https://example.test/bars?symbol={ticker}&interval={timeframe}&limit={limit}'}
            spellCheck={false}
            onChange={(event) => { setAdd({ ...add, urlTemplate: event.currentTarget.value }); }}
          />
        </label>
        <label className="dsh-invest-dialog-check">
          <input
            type="checkbox"
            className="dsh-invest-dialog-switch"
            checked={add.enabled}
            onChange={(event) => { setAdd({ ...add, enabled: event.currentTarget.checked }); }}
          />
          <span>{t('prefs.data.enabled')}</span>
        </label>
        <div className="dsh-invest-dialog-actions">
          <button type="button" className="dsh-invest-dialog-button" onClick={addCustom}>
            {t('prefs.data.addAction')}
          </button>
        </div>
        {addError === undefined ? null : <p className="dsh-invest-dialog-error">{addError}</p>}
      </div>
    </div>
  );

  /** 关于页。 */
  const aboutPanel = (): ReactElement => (
    <div className="dsh-invest-dialog-panel">
      {sectionHead(t('prefs.tab.about'), t('prefs.about.desc'))}
      <div className="dsh-invest-dialog-hero">
        <div className="dsh-invest-dialog-hero-mark">INV</div>
        <div className="dsh-invest-dialog-hero-copy">
          <span className="dsh-invest-dialog-hero-name">dsh-invest</span>
          <span className="dsh-invest-dialog-hero-version">v{version}</span>
        </div>
      </div>
      <dl className="dsh-invest-dialog-meta">
        <div className="dsh-invest-dialog-meta-row">
          <dt>{t('prefs.about.version')}</dt>
          <dd>v{version}</dd>
        </div>
        <div className="dsh-invest-dialog-meta-row">
          <dt>{t('prefs.about.build')}</dt>
          <dd>{build}</dd>
        </div>
        <div className="dsh-invest-dialog-meta-row">
          <dt>{t('prefs.about.license')}</dt>
          <dd><a className="dsh-invest-dialog-link" href={PLUGIN_LICENSE_URL} target="_blank" rel="noreferrer">{PLUGIN_LICENSE}</a></dd>
        </div>
        <div className="dsh-invest-dialog-meta-row">
          <dt>{t('prefs.about.settingsFile')}</dt>
          <dd><code className="dsh-invest-dialog-provider-code">.dsh-invest/settings.json</code></dd>
        </div>
        <div className="dsh-invest-dialog-meta-row">
          <dt>{t('prefs.about.author')}</dt>
          <dd><a className="dsh-invest-dialog-link" href={PLUGIN_AUTHOR.url} target="_blank" rel="noreferrer">{PLUGIN_AUTHOR.name}</a></dd>
        </div>
      </dl>
      <p className="dsh-invest-dialog-links">
        <a className="dsh-invest-dialog-link" href={PLUGIN_HOME} target="_blank" rel="noreferrer">{t('prefs.about.website')}</a>
        <a className="dsh-invest-dialog-link" href={PLUGIN_GITHUB} target="_blank" rel="noreferrer">{t('prefs.about.github')}</a>
        <a className="dsh-invest-dialog-link" href={PLUGIN_CHANGELOG} target="_blank" rel="noreferrer">{t('prefs.about.changelog')}</a>
        <a className="dsh-invest-dialog-link" href={PLUGIN_ISSUES} target="_blank" rel="noreferrer">{t('prefs.about.issues')}</a>
      </p>
      <div className="dsh-invest-dialog-update">
        <button
          type="button"
          className="dsh-invest-dialog-button"
          disabled={update.kind === 'checking'}
          onClick={() => { void runCheck(); }}
        >
          {update.kind === 'checking'
            ? t('prefs.about.checking')
            : update.kind === 'idle'
              ? t('prefs.about.check')
              : t('prefs.about.retry')}
        </button>
        {update.kind === 'done' && update.result.ok && update.result.upToDate === true
          ? <p className="dsh-invest-dialog-hint">{t('prefs.about.upToDate', { current: update.result.current })}</p>
          : null}
        {update.kind === 'done' && update.result.ok && update.result.upToDate !== true
          ? (
            <p className="dsh-invest-dialog-hint">
              {t('prefs.about.newer', { latest: update.result.latest ?? '' })}
              {update.result.url === undefined ? null : (
                <>
                  {' '}
                  <a className="dsh-invest-dialog-link" href={update.result.url} target="_blank" rel="noreferrer">
                    {t('prefs.about.release')}
                  </a>
                </>
              )}
            </p>
          )
          : null}
        {update.kind === 'done' && !update.result.ok
          ? <p className="dsh-invest-dialog-error">{t('prefs.about.failed', { message: update.result.message ?? '' })}</p>
          : null}
        {update.kind === 'failed'
          ? <p className="dsh-invest-dialog-error">{t('prefs.about.failed', { message: update.message })}</p>
          : null}
      </div>
    </div>
  );

  const tradingPanel = (
    <div className="dsh-invest-dialog-section">
      {sectionHead(t('prefs.tab.trading'), t('prefs.trading.desc'))}
      <TradingAccounts t={t} {...(trading === undefined ? {} : { api: trading })} />
    </div>
  );

  const panel = draft === undefined
    ? undefined
    : tab === 'general'
      ? generalPanel(draft)
      : tab === 'replay'
      ? replayPanel(draft)
      : tab === 'proxy'
      ? proxyPanel(draft)
      : tab === 'data'
        ? dataPanel(draft)
        : tab === 'trading'
          ? tradingPanel
          : aboutPanel();

  return createPortal(
    <div
      className="dsh-invest-dialog-backdrop"
      onClick={(event) => {
        // 只认遮罩本身:面板里的冒泡点击不能关掉对话框。
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="dsh-invest-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('prefs.title')}
      >
        <div className="dsh-invest-dialog-layout">
          <aside className="dsh-invest-dialog-sidebar">
            {draft === undefined ? null : (
              <div
                className="dsh-invest-dialog-tabs"
                role="tablist"
                aria-label={t('prefs.tabs')}
                aria-orientation="vertical"
              >
                {TABS.map((entry, index) => (
                  <button
                    key={entry.id}
                    type="button"
                    role="tab"
                    className="dsh-invest-dialog-tab"
                    aria-selected={tab === entry.id}
                    data-active={tab === entry.id}
                    ref={index === 0 ? firstControl : undefined}
                    onClick={() => { setTab(entry.id); }}
                  >
                    <entry.Icon className="dsh-invest-dialog-tab-icon" size={14} strokeWidth={1.8} aria-hidden="true" />
                    <span>{t(entry.label)}</span>
                  </button>
                ))}
              </div>
            )}
          </aside>
          <section className="dsh-invest-dialog-main">
            <button
              type="button"
              className="dsh-invest-dialog-close"
              aria-label={t('prefs.close')}
              onClick={onClose}
            >
              <X size={15} strokeWidth={1.8} aria-hidden="true" />
            </button>
            {draft === undefined ? (
              <div className="dsh-invest-dialog-state">
                <p className="dsh-invest-dialog-hint">
                  {error === undefined ? t('prefs.loading') : t('prefs.loadFailed', { message: error })}
                </p>
                <div className="dsh-invest-dialog-actions">
                  <button type="button" className="dsh-invest-dialog-button" onClick={onRetry}>
                    {t('prefs.retry')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="dsh-invest-dialog-body">
                {panel}
                {saveError === undefined ? null : <p className="dsh-invest-dialog-error">{saveError}</p>}
              </div>
            )}
          </section>
        </div>
        {draft === undefined || tab === 'trading' ? null : (
          <div className="dsh-invest-dialog-footer">
            <button type="button" className="dsh-invest-dialog-button" onClick={onClose}>
              {t('prefs.cancel')}
            </button>
            <button
              type="button"
              className="dsh-invest-dialog-button dsh-invest-dialog-primary"
              disabled={saving}
              onClick={() => { void save(); }}
            >
              {saving ? t('prefs.saving') : t('prefs.save')}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
