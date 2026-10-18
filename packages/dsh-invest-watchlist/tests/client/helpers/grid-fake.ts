/**
 * Grid Lite 的可控替身(与 grid-table 用例共享)。
 * @module tests/client/helpers/grid-fake
 */

import type { CreateGridOptions } from '../../../src/client/grid-vendor.ts';

/** 替身状态。 */
export const gridFake = {
  instances: [] as Array<Record<string, unknown>>,
  options: [] as CreateGridOptions[],
  setColumnsCalls: 0,
  destroyed: 0,
  fail: false,
  /** `viewport.scrollToRow` 收到的行号(虚拟化揭示的断言点)。 */
  scrollToRowCalls: [] as number[],
  /** 模拟虚拟化的可见窗口:只渲染 `[windowStart, windowStart + windowSize)` 的行。 */
  windowStart: 0,
  windowSize: 3,
  reset(): void {
    gridFake.instances.length = 0;
    gridFake.options.length = 0;
    gridFake.setColumnsCalls = 0;
    gridFake.destroyed = 0;
    gridFake.fail = false;
    gridFake.scrollToRowCalls.length = 0;
    gridFake.windowStart = 0;
    gridFake.windowSize = 3;
  },
  /** 建表。 */
  create(container: HTMLElement, options: CreateGridOptions) {
    if (gridFake.fail) throw new Error('no canvas');
    gridFake.options.push(options);
    /*
     * 表头按真表的形状给:每列一个 th[data-column-id],里面是
     * .hcg-header-cell-content(GridTable 的 ▲/▼ 就插在这里)。
     * 另外给一块读屏摘要 —— Grid 只在建表时渲染它,行数变旧正是要修的那个 bug。
     */
    const headers = options.columns
      .map((column) => `<th data-column-id="${column.id}"><div class="hcg-header-cell-content">${column.header?.format ?? column.id}</div><span class="hcg-column-resizer"></span></th>`)
      .join('');
    container.innerHTML = '<div id="grid-screen-reader-region-before-fake"><div class="hcg-visuallyHidden">'
      + 'Grid with 0 rows and 0 columns.</div></div>'
      + `<table><thead><tr>${headers}</tr></thead><tbody></tbody></table>`;
    const inst: Record<string, unknown> = {};
    const table = {
      rowCount: 0,
      setColumns(data: Record<string, unknown[]>) {
        gridFake.setColumnsCalls += 1;
        const rows = data['name']?.length ?? 0;
        table.rowCount = rows;
        const tbody = container.querySelector('tbody');
        if (tbody !== null) {
          const start = Math.min(gridFake.windowStart, Math.max(0, rows - 1));
          const end = Math.min(rows, start + gridFake.windowSize);
          tbody.innerHTML = Array.from({ length: Math.max(0, end - start) }, (_, offset) =>
            `<tr data-row-index="${start + offset}"><td></td></tr>`).join('');
        }
      },
      deleteRows() { table.rowCount = 0; },
      getColumn() { return []; },
    };
    inst['dataProvider'] = { getDataTable: () => table };
    inst['viewport'] = {
      updateRows: () => { /* noop */ },
      scrollToRow: (index: number) => { gridFake.scrollToRowCalls.push(index); },
    };
    inst['querying'] = { shouldBeUpdated: false };
    inst['destroy'] = () => { gridFake.destroyed += 1; };
    gridFake.instances.push(inst);
    return inst;
  },
};
