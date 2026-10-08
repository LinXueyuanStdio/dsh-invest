/**
 * 右侧栏界面的样式表 —— 以字符串常量形式随浏览器产物一起发布。
 *
 * 为什么是「字符串 + 运行期注入 <style>」而不是 `.css` 文件:浏览器半的产物是
 * 一个由 `__ModuleLoader__` 物化的 CJS factory,没有打包器提供的 CSS 入口。
 * 宿主自己的客户端插件也是这么做的(自建 <style> 标签)。
 *
 * 两条硬规矩:
 *  1. **每条规则都必须套在 `.dsh-invest-root` 之下** —— 这是宿主界面里的一个面板,
 *     裸选择器会污染整个 DSH(例如给 body 加样式)。
 *  2. 主题令牌必须是宿主**真的声明过**的名字(已逐个核对 DSH 2.0.17 的声明),
 *     并且都带 fallback —— 令牌缺失时 `var()` 用 fallback 求值,整条声明不会
 *     按 invalid-at-computed-value-time 丢掉。
 * @module dsh-invest/client/styles
 */

/**
 * 样式表内容。
 *
 * ⚠️ 模板里**不能出现游离反引号**(注释里也不行):模板字符串会提前结束,
 * esbuild 随后把 CSS 当 TS 解析并报出指不到病根的语法错。
 */
const CSS = `
.dsh-invest-root {
  display: flex;
  flex-direction: column;
  gap: 14px;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  box-sizing: border-box;
  padding: 16px 14px 28px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--dsw-alias-label-primary, inherit);
}

.dsh-invest-header {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}

.dsh-invest-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.dsh-invest-chip {
  flex: none;
  padding: 1px 7px;
  border: 1px solid var(--dsw-alias-border-l2, currentColor);
  border-radius: 999px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, inherit);
}

.dsh-invest-intro {
  margin: 0;
  color: var(--dsw-alias-label-secondary, inherit);
}

.dsh-invest-banner {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  padding: 9px 11px;
  border: 1px solid var(--dsw-alias-state-warn-secondary, var(--dsw-alias-border-l2, currentColor));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2, transparent);
  color: var(--dsw-alias-label-secondary, inherit);
  font-size: 12px;
}

.dsh-invest-banner-dot {
  flex: none;
  width: 6px;
  height: 6px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--dsw-alias-state-warn-primary, currentColor);
}

.dsh-invest-stages {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-stage {
  padding: 11px 12px;
  border: 1px solid var(--dsw-alias-border-l2, currentColor);
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-1, transparent);
}

.dsh-invest-stage-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dsh-invest-stage-index {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 1px solid var(--dsw-alias-brand-primary, currentColor);
  color: var(--dsw-alias-brand-text, var(--dsw-alias-brand-primary, inherit));
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-stage-title {
  font-weight: 600;
}

.dsh-invest-stage-slug {
  margin-left: auto;
  font-size: 11px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--dsw-alias-label-tertiary, inherit);
}

.dsh-invest-stage-question {
  margin: 7px 0 0;
  color: var(--dsw-alias-label-secondary, inherit);
}

.dsh-invest-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-items: baseline;
  margin-top: 8px;
}

.dsh-invest-row-label {
  flex: none;
  font-size: 11px;
  color: var(--dsw-alias-label-caption, inherit);
}

.dsh-invest-tag {
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2, transparent));
  color: var(--dsw-alias-label-secondary, inherit);
  font-size: 11.5px;
}

.dsh-invest-pitfalls {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: var(--dsw-alias-label-tertiary, inherit);
  font-size: 11.5px;
}

.dsh-invest-pitfalls li::before {
  content: '×';
  margin-right: 5px;
  color: var(--dsw-alias-state-warn-primary, currentColor);
}

.dsh-invest-footer {
  margin-top: 2px;
  padding-top: 10px;
  border-top: 1px solid var(--dsw-alias-border-l1, currentColor);
  color: var(--dsw-alias-label-caption, var(--dsw-alias-label-tertiary, inherit));
  font-size: 11.5px;
}
`;

/** 本样式表的 <style> 元素 id(避免重复注入)。 */
const STYLE_ID = 'dsh-invest-styles';

/**
 * 幂等注入样式表。
 *
 * 三种宿主环境都要能跑:
 *  · 浏览器面板 —— `document` 存在,正常注入;
 *  · 提前调用/重复调用 —— 按 id 去重,不重复插;
 *  · 非 DOM 环境(宿主侧误加载、测试) —— 静默跳过,不抛错。
 *
 * 注入失败**不**让插件抛错:界面没有样式仍然是可读的文本(见 invest-page.tsx 的
 * 结构 + 少量行内样式兜底),而抛错会让整个 tab 打不开。
 */
export function ensureStyles(): void {
  if (typeof document === 'undefined') {
    return;
  }
  if (document.getElementById(STYLE_ID) !== null) {
    return;
  }
  try {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  } catch (error) {
    console.warn(`[dsh-invest] 样式注入失败(界面仍可读):${String(error)}`);
  }
}

/** 供测试/探针读取样式表原文(不注入 DOM)。 */
export const STYLE_TEXT = CSS;
