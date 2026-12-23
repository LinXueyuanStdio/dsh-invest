export { sessionPositionsCsv as positionCsv, sessionTransactionsCsv as transactionCsv } from 'dsh-invest-executor-session-ui';

/** 触发浏览器下载；文件名由调用方给，避免覆盖工作区里的真实台账。 */
export function downloadCsv(name: string, text: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}
