/**
 * 详情：说明、公式、参数、场景、Pine 高亮与相关指标。
 */

import { afterEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { flush, mount } from './helpers/kit.ts';
import { translatorFor } from '../../src/client/i18n.ts';
import { IndicatorDetails } from '../../src/client/picker/details.tsx';
import { guideOf, pineInputs, relatedOf } from '../../src/client/picker/guides.ts';
import { highlightPine } from '../../src/client/picker/code.tsx';
import type { LibraryEntry, NativeEntry } from '../../src/client/picker/types.ts';

const t = translatorFor('zh');

const native = (type: string): NativeEntry => ({
  kind: 'native', source: 'native', id: `native:${type}`, type, title: type,
  family: 'momentum', overlay: false, supported: true, multiInstance: true, presentCount: 0,
});

const script = (): LibraryEntry => ({
  kind: 'script', source: 'official', id: 'u1', sourceId: 's1',
  sourceSlug: 'dsh-invest-official-indicators', sourceName: '官方指标库',
  externalKey: 'trends-fir/hma', title: 'Hull Moving Average', nameZh: '赫尔均线',
  family: 'trend', overlay: true, description: 'HMA 说明', descriptionZh: 'HMA 说明',
  descriptionEn: 'HMA description', version: '1.0.0', sourceHash: 'a'.repeat(64),
  updatedAt: '2026-12-12T00:00:00Z', favorite: false, presentCount: 0,
  plots: [{ id: 'hma', title: { zh: 'HMA', en: 'HMA' } }],
});

afterEach(() => { document.body.innerHTML = ''; });

describe('指标详情内容', () => {
  it('原生 rsi 有公式、参数、读法与场景', () => {
    const guide = guideOf(native('rsi'), 'zh');
    expect(guide.summary).toContain('0–100');
    expect(guide.formula).toContain('RSI');
    expect(guide.params.map((param) => param.name)).toContain('长度');
    expect(guide.usage.length).toBeGreaterThan(1);
    expect(guide.scenarios.length).toBeGreaterThan(0);
    expect(guide.cautions.length).toBeGreaterThan(0);
  });

  it('Pine input 解析出名称、默认值和标题', () => {
    const inputs = pineInputs('length = input.int(20, "Length", minval=1)\nsrc = input.source(close, "Source")');
    expect(inputs).toEqual([
      { name: 'Length', value: '20' },
      { name: 'Source', value: 'close' },
    ]);
  });

  it('Pine 高亮分出注释、字符串与关键字', () => {
    const nodes = highlightPine('// hello\nindicator("EMA", overlay=true)\nplot(close)');
    const classes = nodes.flatMap((node) => typeof node === 'object' && node !== null && 'props' in node
      ? [(node.props as { className?: string }).className] : []);
    expect(classes).toContain('tok-comment');
    expect(classes).toContain('tok-string');
    expect(classes).toContain('tok-keyword');
  });

  it('相关指标取同族且不含自己', () => {
    const rows = [native('rsi'), native('stochastic'), native('macd')];
    expect(relatedOf(rows[0]!, rows).map((one) => one.id)).toEqual(['native:stochastic', 'native:macd']);
  });

  it('渲染完整详情，含来源 hash 与源码', async () => {
    const view = mount(createElement(IndicatorDetails, {
      entry: script(), t, locale: 'zh', relatedEntries: [script(), native('rsi')],
      sourceText: 'length = input.int(20, "Length")\nplot(ta.hma(close, length))',
      onOpenSource: () => {}, favorite: false, onFavorite: () => {}, onSelectRelated: () => {},
    }));
    await flush(() => {});
    const text = document.body.textContent ?? '';
    expect(text).toContain('赫尔均线');
    expect(text).toContain('HMA 说明');
    expect(text).toContain('Length');
    expect(text).toContain('sha256');
    expect(document.querySelector('.dsh-invest-indicator-pine')).not.toBeNull();
    expect(document.querySelectorAll('.dsh-invest-indicator-detail-section').length).toBeGreaterThan(3);
    view.unmount();
  });
});
