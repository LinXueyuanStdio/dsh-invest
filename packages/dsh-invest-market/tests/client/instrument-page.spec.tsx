import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { createMarketInstrumentPage } from '../../src/client/pages/market-instrument-page.tsx';
import { useDataset } from '../../src/client/use-dataset.ts';
import { createLocaleSource } from '../../src/client/i18n.ts';
import { framesData } from './helpers/data.ts';
import type { InstrumentDetailFace } from 'dsh-invest/client/service';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function faceOf(): { face: InstrumentDetailFace; created: Array<Record<string, unknown>> } {
  const created: Array<Record<string, unknown>> = [];
  const face = {
    create: (options: Record<string, unknown>) => {
      created.push(options);
      return {
        id: 'detail:1',
        controller: {},
        View: () => createElement('div', null, 'detail'),
        mount: () => () => undefined,
        dispose: () => undefined,
      };
    },
  } as unknown as InstrumentDetailFace;
  return { face, created };
}

describe('MarketInstrumentPage', () => {
  let container: HTMLDivElement;
  let root: Root;
  afterEach(() => { act(() => { root.unmount(); }); container.remove(); });

  it('标题栏只收集可见页签的实际场景和参数，切换时撤销旧来源', async () => {
    const data = framesData({ first: 1, second: 2 }, { sources: { first: 'sina:index', second: 'eastmoney:flow' } });
    const choices = vi.fn(async () => ({ mode: 'auto' as const, pinned: null, candidates: [] }));
    const face = {
      create: ({ headerAccessory }: { headerAccessory: ReactNode }) => ({
        View: function Detail() {
          const [first, change] = useState(true);
          useDataset(data.api, 'first', { code: 'A' }, 0, { visible: first });
          useDataset(data.api, 'second', { code: 'B' }, 0, { visible: !first });
          return <><header>{headerAccessory}</header><button onClick={() => change(false)}>Next</button></>;
        },
        dispose: vi.fn(),
      }),
    } as unknown as InstrumentDetailFace;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    const Page = createMarketInstrumentPage(face, createLocaleSource(), () => ({
      sceneSelection: { choices, setPinned: vi.fn() }, seat: 'tab',
    }));
    await act(async () => { root.render(<Page params={{ ticker: 'A' }} back={vi.fn()} t={key => key} />); });
    const label = () => container.querySelector<HTMLButtonElement>('header button[data-source]')!;
    expect(label().dataset.source).toBe('sina:index');
    await act(async () => { container.querySelector<HTMLButtonElement>('header + button')!.click(); });
    expect(label().dataset.source).toBe('eastmoney:flow');
    await act(async () => { label().click(); });
    expect(choices).toHaveBeenCalledWith('second', [{ code: 'B' }]);
    expect(data.calls()).toBe(2);
  });

  it('页面变体默认可见，并把隐藏/切走交给 visibilityRoot 观察', () => {
    const { face, created } = faceOf();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    const page = createMarketInstrumentPage(face);
    act(() => {
      root.render(createElement(page, {
        params: { ticker: 'BTCUSDT', price: 60000, changePct: 1.5 },
        back: () => undefined,
        t: (key: string) => key,
      }));
    });
    expect(created[0]).toMatchObject({
      target: { ticker: 'BTCUSDT' },
      variant: 'page',
      visible: true,
      quoteHint: { price: 60000, changePct: 1.5 },
    });
    expect(typeof created[0]?.visibilityRoot).toBe('function');
    act(() => { root.unmount(); });
  });

  it('把 venue/ticker/market 一起交给详情，页面不要求下游再拆 id', () => {
    const { face, created } = faceOf();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    const page = createMarketInstrumentPage(face);
    act(() => {
      root.render(createElement(page, {
        params: { venue: 'BINANCE', ticker: 'BTC/USDT:USDT', market: 'linear-usdt' },
        back: () => undefined,
        t: (key: string) => key,
      }));
    });
    expect(created[0]).toMatchObject({
      target: {
        venue: 'BINANCE', ticker: 'BTC/USDT:USDT', market: 'linear-usdt',
      },
    });
    act(() => { root.unmount(); });
  });
});
