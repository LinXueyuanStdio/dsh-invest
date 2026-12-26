import { expect, it } from 'vitest';
import { clearPredictionSymbol, renderPredictionSymbol } from '../../../src/client/chart/prediction-symbol.ts';

it('主图与嵌入的详情标题相互独立，关闭详情后主图仍会恢复被 Vela 重写的标题', async () => {
  const root = document.createElement('div');
  root.innerHTML = `<button class="vela-widget-symbol"></button>
    <header><div class="dsh-invest-instrument-switcher">
      <span data-prediction-symbol-slot></span>
    </div></header>`;
  const header = root.querySelector('header')!;
  const main = root.querySelector('button')!;
  const model = { question: 'Who wins?', outcome: 'North', color: '#123456' };
  renderPredictionSymbol(header, { ...model, outcome: 'South' });
  renderPredictionSymbol(root, model);
  expect(header.textContent).toContain('South');
  expect(main.textContent).toContain('North');
  clearPredictionSymbol(header);
  main.textContent = '9110001';
  await Promise.resolve();
  expect(main.textContent).toContain('North');
  expect(header.querySelector('.dsh-invest-prediction-symbol')).toBeNull();
  clearPredictionSymbol(root);
});
