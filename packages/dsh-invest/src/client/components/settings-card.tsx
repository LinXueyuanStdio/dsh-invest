/**
 * Plugins 页里的偏好卡片(席位 `plugins.bundle.config`,按命名空间 keyed)。
 *
 * ## 两组控件都用宿主原语
 *
 * 枚举偏好是宿主 `Menu` 的下拉(触发按钮用宿主 `Button`,箭头用宿主的 chevron
 * 图标),布尔偏好是宿主 `Switch`。都在
 * `@deepseek-ai/dsh-client-ui-primitives` 里 —— 它本来就在依赖里(见
 * COMPATIBILITY.md §1)。宿主没有 listbox / select 原语;原生 `<select>` 在
 * macOS 上是一颗系统样式的按钮,和卡片其余控件不是同一套观感,而 `Menu` 的
 * `selectedId` 正好把当前取值标在菜单里。
 * @module dsh-invest/client/components/settings-card
 */

import { createElement, useState, type ReactElement } from 'react';
import {
  Button,
  IconChevronDownOutlineRegular,
  Menu,
  Switch,
} from '@deepseek-ai/dsh-client-ui-primitives';
import { NAMESPACE } from '../constants.ts';
import type { LocaleSource } from '../locale-source.ts';
import { useInvestSettings, type InvestSettingsStore } from '../settings.ts';
import { useInvestKit } from '../viewkit.ts';
import { currentInvestService } from '../invest/current.ts';

/** 一行枚举偏好的入参:值是字符串字面量联合。 */
interface PrefChoiceProps<Value extends string> {
  label: string;
  hint: string;
  value: Value;
  options: readonly { readonly value: Value; readonly label: string }[];
  disabled: boolean;
  onChange: (next: Value) => void;
}

/**
 * 一行偏好:标签 + 下拉 + 说明。
 *
 * 触发按钮的可访问名称带上**当前取值**(`<设置名>:<当前值>`):按钮上只画着
 * 「先问我」,离开这一行之后那两个字说明不了它在改什么设置。
 * @param props - 见 {@link PrefChoiceProps}。
 * @returns 行节点。
 */
function PrefChoice<Value extends string>(props: PrefChoiceProps<Value>): ReactElement {
  const [open, setOpen] = useState(false);
  const current = props.options.find((option) => option.value === props.value);
  return (
    <div className="dsh-invest-settings-row">
      <span className="dsh-invest-settings-label">{props.label}</span>
      <Menu
        open={open}
        onClose={() => { setOpen(false); }}
        align="end"
        // portal:卡片所在滚动容器会裁掉 in-place 的弹层。
        portal
        items={props.options.map((option) => ({ id: option.value, label: option.label }))}
        selectedId={props.value}
        onSelect={(id) => {
          setOpen(false);
          if (id !== props.value) props.onChange(id as Value);
        }}
        anchor={(
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="dsh-invest-settings-menu"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={`${props.label}:${current?.label ?? props.value}`}
            disabled={props.disabled}
            onClick={() => { setOpen((value) => !value); }}
          >
            {current?.label ?? props.value}
            {createElement(IconChevronDownOutlineRegular, { size: 12 })}
          </Button>
        )}
      />
      <span className="dsh-invest-settings-hint">{props.hint}</span>
    </div>
  );
}

/** 一行布尔偏好的入参。 */
interface PrefToggleProps {
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}

/**
 * 一行偏好:标签 + 开关 + 说明。
 *
 * 可访问名称由开关自己的 `label` 承担(原语把它放在 `aria-label` 上);说明是同一
 * 行里的可见文本 —— 原语的公开面没有 `aria-describedby` 口子,不去为一句说明
 * 发明第二套包法。
 * @param props - 见 {@link PrefToggleProps}。
 * @returns 行节点。
 */
function PrefToggle(props: PrefToggleProps): ReactElement {
  return (
    <div className="dsh-invest-settings-row">
      <span className="dsh-invest-settings-label">{props.label}</span>
      <Switch
        checked={props.checked}
        onChange={props.onChange}
        label={props.label}
        disabled={props.disabled}
      />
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
          <p className="dsh-invest-settings-note" role="status">{kit.t('settings.loading')}</p>
        </div>
      );
    }
    const disabled = !prefs.writable;
    return (
      <div className="dsh-invest-settings">
        {!prefs.writable ? (
          <p className="dsh-invest-settings-note" role="status">{kit.t('settings.unavailable')}</p>
        ) : null}
        <div className="dsh-invest-settings-group">
          <span className="dsh-invest-settings-group-label">{kit.t('settings.groupBehavior')}</span>
          <PrefChoice
            label={kit.t('settings.panelSwitch')}
            hint={kit.t('settings.panelSwitchHint')}
            value={prefs.panelSwitch}
            options={[
              { value: 'switch', label: kit.t('settings.panelSwitchSwitch') },
              { value: 'ask', label: kit.t('settings.panelSwitchAsk') },
            ]}
            disabled={disabled}
            onChange={(next) => { settings.set('panelSwitch', next); }}
          />
          <PrefToggle
            label={kit.t('settings.pinToSidebar')}
            hint={kit.t('settings.pinToSidebarHint')}
            checked={prefs.pinToSidebar}
            disabled={disabled}
            onChange={(next) => { settings.set('pinToSidebar', next); }}
          />
        </div>
        <div className="dsh-invest-settings-group">
          <span className="dsh-invest-settings-group-label">{kit.t('onboarding.restartGroup')}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => { currentInvestService()?.onboarding.request(); }}
          >
            {kit.t('onboarding.restart')}
          </Button>
          <span className="dsh-invest-settings-hint">{kit.t('onboarding.restartHint')}</span>
        </div>
      </div>
    );
  };
}
