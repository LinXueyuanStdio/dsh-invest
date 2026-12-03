/**
 * Highcharts Grid Lite 3.2.0 的最小类型面(本地 vendor 副本)。
 *
 * 只声明我们真的用到的:建表、数据表、刷新行。库的完整 API 在 vendor 的源码里,
 * 这里不重述 —— 重述一份只会在升级时失真。
 */
export interface GridCellContext {
  value: unknown;
  row: { data: Record<string, unknown>; index: number };
  column: { id: string };
}

export interface GridColumnOptions {
  id: string;
  width?: number;
  header?: { format?: string };
  enabled?: boolean;
  sorting?: { enabled?: boolean; order?: 'asc' | 'desc' };
  cells?: {
    formatter?(this: GridCellContext): string;
    style?(this: GridCellContext): Record<string, string>;
    className?: string;
  };
}

export interface GridDataTable {
  readonly rowCount: number;
  setColumns(columns: Record<string, unknown[]>, index?: number): void;
  setCell(columnId: string, rowIndex: number, value: unknown): void;
  setRow(row: Record<string, unknown>, index?: number, insert?: boolean): void;
  deleteRows(start: number, count: number): void;
  getColumn(id: string, asArray?: boolean): unknown;
}

export interface GridInstance {
  dataProvider: { getDataTable(): GridDataTable };
  // Table.scrollToRow:虚拟化下把某一行带进视口(按行号设 tbody.scrollTop)。
  viewport?: { updateRows?(): void; scrollToRow?(rowIndex: number): void };
  querying: { shouldBeUpdated: boolean };
  redraw?(): void;
  destroy?(): void;
}

export interface GridLiteGlobal {
  Grid: {
    grid(
      container: string | HTMLElement,
      options: Record<string, unknown>,
      callback?: (grid: GridInstance) => void,
    ): GridInstance;
  };
  version?: string;
}

declare const GridLite: GridLiteGlobal;
export default GridLite;
