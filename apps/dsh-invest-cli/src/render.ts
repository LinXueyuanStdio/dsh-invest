/**
 * 输出层。三个函数都是纯函数，也都**不带尾随换行**：换行由调用方在写 stdout 时加，
 * 这样 `io.stdout` 的替身不必猜“最后一行有没有换行”。
 *
 * 颜色一律不加：它留给宿主终端，`--json` 之外也不该出现 ANSI。
 */

const NO_VALUE = '(无)';
const EMPTY = '(空)';
/** 表格单格最多占 40 个终端列，包括截断时的省略号。 */
const MAX_CELL_LENGTH = 40;

/**
 * `--fields` 的投影：只裁顶层键。
 *
 * 数组逐元素投影，标量原样返回；嵌套对象**不**递归 —— 用户要的是“别打印别的列”，
 * 不是把每个对象都削成只剩 id，而后者会让 `--fields id` 把动作结果变成一堆空壳。
 */
export function projectFields(value: unknown, fields: readonly string[]): unknown {
  if (Array.isArray(value)) return value.map((item) => projectFields(item, fields));
  if (!isRecord(value)) return value;

  const projected: Record<string, unknown> = {};
  for (const field of fields) {
    if (Object.hasOwn(value, field)) projected[field] = value[field];
  }
  return projected;
}

export function renderText(value: unknown): string {
  if (value === null || value === undefined) return NO_VALUE;
  if (Array.isArray(value)) {
    if (value.length === 0) return EMPTY;
    if (value.every(isRecord)) {
      const columns = columnsOf(value);
      if (columns.length === 0) return EMPTY;
      return renderTable(value, columns);
    }
    // 混合数组没有共同的列可说，一行一个元素；对象走紧凑 JSON，不会是 [object Object]。
    return value.map((item) => cellText(item)).join('\n');
  }
  if (isRecord(value)) return renderRecord(value, 0);
  return String(value);
}

export function renderJson(value: unknown): string {
  // 动作结果里 `undefined` 是合法值（`{ ok: true, result: undefined }`），但 stdout
  // 只收字符串；JSON 没有 undefined，写成 `null` 比把非字符串交给 `write` 安全。
  return JSON.stringify(value, null, 2) ?? 'null';
}

type Row = Record<string, unknown>;

function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 列是各对象键的并集，按首次出现排序：先出现的对象定顺序，后出现的只补列。 */
function columnsOf(rows: readonly Row[]): string[] {
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (seen.has(key)) continue;
      seen.add(key);
      columns.push(key);
    }
  }
  return columns;
}

function renderTable(rows: readonly Row[], columns: readonly string[]): string {
  // 先落成单行文本并截断，列宽才对得上最终要打印的样子。
  const header = columns.map((column) => truncate(column));
  const body = rows.map((row) =>
    columns.map((column) => truncate(Object.hasOwn(row, column) ? cellText(row[column]) : '')),
  );
  const numeric = rows.map((row) => columns.map((column) => typeof row[column] === 'number'));
  const widths = header.map(displayWidth);
  for (const cells of body) {
    cells.forEach((cell, index) => {
      widths[index] = Math.max(widths[index] ?? 0, displayWidth(cell));
    });
  }

  const lines = [
    renderRow(
      header.map((text) => ({ text, numeric: false })),
      widths,
    ),
    ...body.map((cells, rowIndex) =>
      renderRow(
        cells.map((text, columnIndex) => ({
          text,
          numeric: numeric[rowIndex]?.[columnIndex] ?? false,
        })),
        widths,
      ),
    ),
  ];
  return lines.map((line) => line.trimEnd()).join('\n');
}

function renderRow(
  cells: readonly { text: string; numeric: boolean }[],
  widths: readonly number[],
): string {
  return cells
    .map((cell, index) => {
      const width = widths[index] ?? 0;
      const spaces = ' '.repeat(width - displayWidth(cell.text));
      const padded = cell.numeric ? spaces + cell.text : cell.text + spaces;
      // 最后一列不补空格：右对齐的数字靠前导空格，左对齐的文本不该留尾随空白。
      return index === cells.length - 1 ? (cell.numeric ? padded : cell.text) : `${padded}  `;
    })
    .join('');
}

function renderRecord(record: Row, indent: number): string {
  const entries = Object.entries(record);
  if (entries.length === 0) return `${' '.repeat(indent)}${EMPTY}`;

  const prefix = ' '.repeat(indent);
  const width = Math.max(...entries.map(([key]) => displayWidth(key)));
  const lines: string[] = [];
  for (const [key, value] of entries) {
    if (isRecord(value) && Object.keys(value).length > 0) {
      lines.push(`${prefix}${key}:`);
      lines.push(renderRecord(value, indent + 2));
      continue;
    }
    // 行情、目录和 K 线均把行放在结果对象里，沿用顶层表格的列顺序与对齐。
    if (Array.isArray(value) && value.length > 0 && value.every(isRecord)) {
      lines.push(`${prefix}${key}:`);
      for (const line of renderText(value).split('\n')) lines.push(`${prefix}  ${line}`);
      continue;
    }
    // `key:` 后补到最长键宽，值才对齐；形状仍是 `key: value`，而不是 `key : value`。
    lines.push(`${prefix}${key}:${' '.repeat(width - displayWidth(key) + 1)}${cellText(value)}`);
  }
  return lines.join('\n');
}

/** 表格与对象里的单行值；嵌套容器用紧凑 JSON，免得表格被换行撕开。 */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return NO_VALUE;
  if (typeof value === 'string') {
    // 单元格里的换行会凭空多出一整行、让后面的列错位；控制字符必须当场显形。
    return value.replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t');
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (Array.isArray(value)) return value.length === 0 ? EMPTY : JSON.stringify(value);
  return JSON.stringify(value) ?? String(value);
}

/** 中日韩文字、全角符号与常用表情占两列，组合附标不单独占列。 */
function charWidth(char: string): number {
  if (/\p{Mark}/u.test(char)) return 0;
  return /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Emoji_Presentation}\u3000-\u303f\uff01-\uff60\uffe0-\uffe6]/u.test(char) ? 2 : 1;
}

function displayWidth(text: string): number {
  let width = 0;
  for (const char of text) width += charWidth(char);
  return width;
}

function truncate(text: string): string {
  let width = 0;
  let end = 0;
  for (const char of text) {
    width += charWidth(char);
    if (width > MAX_CELL_LENGTH) return text.slice(0, end) + '…';
    if (width < MAX_CELL_LENGTH) end += char.length;
  }
  return text;
}
