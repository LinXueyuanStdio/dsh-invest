/**
 * Plugins 页里的偏好卡片(席位 `plugins.bundle.config`,按命名空间 keyed)。
 *
 * ## 为什么用原生 `<select>` 而不是宿主的 `Menu` 原语
 *
 * 宿主的下拉原语在 `@deepseek-ai/dsh-client-ui-primitives` 里,而那是一个
 * `@deepseek-ai/dsh-*` 包 —— 一旦声明成依赖,harness 的插件兼容预检就会开始
 * **审查**本插件(它只审 `@deepseek-ai/dsh` 与 `@deepseek-ai/dsh-*` 这两族 peer),
 * 于是「装到哪个 dsh 上都能加载」这个当前成立的属性会当场消失。
 *
 * 为三个二态开关付这个代价不划算:原生控件不需要依赖、自带键盘与无障碍语义、
 * 而且不会被宿主原语的版本演进打穿。样式仍然只用 `--dsw-*` 令牌,所以观感一致。
 * @module dsh-invest/client/components/settings-card
 */

import type { ChangeEvent, ReactElement } from 'react';
import { NAMESPACE } from '../constants.ts';
import type { LocaleSource } from '../locale-source.ts';
import { useInvestSettings, type InvestSettingsStore, type SettingsField } from '../settings.ts';
import { useInvestKit } from '../viewkit.ts';

/** 一行子选项。 */
interface PrefOption {
  id: string;
  label: string;
}

/** 一行偏好的入参。 */
interface PrefRowProps {
  label: string;
  hint: string;
  value: string;
  options: readonly PrefOption[];
  disabled: boolean;
  onPick: (id: string) => void;
}

/**
 * 一行偏好:标签 + 下拉 + 说明。
 * @param props - 见 {@link PrefRowProps}。
 * @returns 行节点。
 */
function PrefRow(props: PrefRowProps): ReactElement {
  const onChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    props.onPick(event.target.value);
  };
  return (
    <div className="dsh-invest-settings-row">
      <span className="dsh-invest-settings-label">{props.label}</span>
      <select
        className="dsh-invest-settings-select"
        aria-label={props.label}
        value={props.value}
        disabled={props.disabled}
        onChange={onChange}
      >
        {props.options.map((option) => (
          <option key={option.id} value={option.id}>{option.label}</option>
        ))}
      </select>
      <span className="dsh-invest-settings-hint">{props.hint}</span>
    </div>
  );
}

/**
 * 造出偏好卡片组件。
 *
 * `t` 从同一个 {@link useInvestKit} 取,而不是从宿主席位 props 里取:席位 props
 * 的形状归宿主所有,闭包让我们只依赖自己拥有的东西。注册时仍然声明
 * `locale: NAMESPACE`,这样字典晚到时框架会通知这个席位重渲染。
 * @param settings - 偏好 store。
 * @param localeSource - 语言面持有者。
 * @returns 无入参的卡片组件;命名空间未被服务时返回 null。
 */
export function makeSettingsCard(
  settings: InvestSettingsStore,
  localeSource: LocaleSource,
): () => ReactElement | null {
  return function InvestSettingsCard(): ReactElement | null {
    const prefs = useInvestSettings(settings);
    const kit = useInvestKit(localeSource, NAMESPACE);
    // 命名空间没被服务 ⇒ 这一页根本不该出现这张卡片(注册侧也有 whileServed 兜底)。
    if (prefs.status === 'unavailable') return null;
    /*
     * 还没读到 Host 分段时**不画值行**。
     *
     * 这与面板的处理刻意不同(那边 fail open 到默认值,免得闪一下空白):这是一块
     * **编辑面**,把默认值画成"当前设置"等于告诉用户一个尚未读到的答案 —— 而用户
     * 会据此判断自己的配置有没有生效。宁可先说"正在读取",也不要展示一个可能不真的值。
     * 约定见 AGENTS.md 的「数据态约定」。
     */
    if (prefs.status !== 'ready') {
      return (
        <div className="dsh-invest-settings">
          <p className="dsh-invest-settings-lede">{kit.t('settings.hint')}</p>
          <p className="dsh-invest-settings-note" role="status">{kit.t('settings.loading')}</p>
        </div>
      );
    }
    const disabled = !prefs.writable;
    const showHide: PrefOption[] = [
      { id: 'show', label: kit.t('settings.show') },
      { id: 'hide', label: kit.t('settings.hide') },
    ];
    const pick = (field: SettingsField) => (value: string): void => {
      settings.set(field, value);
    };
    return (
      <div className="dsh-invest-settings">
        <p className="dsh-invest-settings-lede">{kit.t('settings.hint')}</p>
        {!prefs.writable ? (
          <p className="dsh-invest-settings-note" role="status">{kit.t('settings.unavailable')}</p>
        ) : null}
        <div className="dsh-invest-settings-group">
          <span className="dsh-invest-settings-group-label">{kit.t('settings.groupDisplay')}</span>
          <PrefRow
            label={kit.t('settings.showArtifacts')}
            hint={kit.t('settings.showArtifactsHint')}
            value={prefs.showArtifacts}
            options={showHide}
            disabled={disabled}
            onPick={pick('showArtifacts')}
          />
          <PrefRow
            label={kit.t('settings.showPitfalls')}
            hint={kit.t('settings.showPitfallsHint')}
            value={prefs.showPitfalls}
            options={showHide}
            disabled={disabled}
            onPick={pick('showPitfalls')}
          />
          <PrefRow
            label={kit.t('settings.density')}
            hint={kit.t('settings.densityHint')}
            value={prefs.density}
            options={[
              { id: 'comfortable', label: kit.t('settings.densityComfortable') },
              { id: 'compact', label: kit.t('settings.densityCompact') },
            ]}
            disabled={disabled}
            onPick={pick('density')}
          />
        </div>
      </div>
    );
  };
}
