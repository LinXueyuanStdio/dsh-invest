import { historyDir, readHistory } from './history.mjs';

const rows = await readHistory(historyDir);
console.log(`${historyDir} · ${rows.length} 条用例，按重试通过、首轮失败、最近耗时排序`);
for (const row of rows.slice(0, 30)) {
  const median = row.previousMedianMs === undefined ? '—' : row.previousMedianMs + 'ms';
  console.log(`重试通过 ${row.flaky}/${row.runs}  首轮失败 ${row.firstFailures}  最近 ${row.lastMs}ms  历史中位 ${median}  [${row.project}] ${row.file} · ${row.title}`);
}
