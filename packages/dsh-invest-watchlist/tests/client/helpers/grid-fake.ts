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
  reset(): void {
    gridFake.instances.length = 0;
    gridFake.options.length = 0;
    gridFake.setColumnsCalls = 0;
    gridFake.destroyed = 0;
    gridFake.fail = false;
  },
  /** 建表。 */
  create(container: HTMLElement, options: CreateGridOptions) {
    if (gridFake.fail) throw new Error('no canvas');
    gridFake.options.push(options);
    container.innerHTML = '<table><thead><tr><th></th></tr></thead><tbody></tbody></table>';
    const inst: Record<string, unknown> = {};
    const table = {
      rowCount: 0,
      setColumns(data: Record<string, unknown[]>) {
        gridFake.setColumnsCalls += 1;
        const rows = data['name']?.length ?? 0;
        table.rowCount = rows;
        const tbody = container.querySelector('tbody');
        if (tbody !== null) {
          tbody.innerHTML = Array.from({ length: Math.min(rows, 3) }, (_, index) =>
            `<tr data-row-index="${index}"><td></td></tr>`).join('');
        }
      },
      deleteRows() { table.rowCount = 0; },
      getColumn() { return []; },
    };
    inst['dataProvider'] = { getDataTable: () => table };
    inst['viewport'] = { updateRows: () => { /* noop */ } };
    inst['querying'] = { shouldBeUpdated: false };
    inst['destroy'] = () => { gridFake.destroyed += 1; };
    gridFake.instances.push(inst);
    return inst;
  },
};
