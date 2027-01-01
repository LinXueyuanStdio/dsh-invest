import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectActions } from '../../scripts/collect-actions.mjs';
import { missingResults } from './contract.ts';

export default async function setup(project) {
  const actions = await collectActions();
  const dir = mkdtempSync(join(tmpdir(), 'action-returns-'));
  const contracts = Object.fromEntries(actions.map(action => [
    action.name, { title: action.title, schema: action.returns },
  ]));
  project.provide('resultContracts', { dir, contracts });
  return () => {
    try {
      const seen = new Set();
      for (const file of readdirSync(dir)) {
        for (const name of JSON.parse(readFileSync(join(dir, file), 'utf8'))) seen.add(name);
      }
      const missing = missingResults(actions.map(action => action.name), seen);
      if (missing.length) throw Error('没有符合返回 schema 的成功调用：' + missing.join(', '));
      process.stdout.write('invest_action 成功返回覆盖 ' + seen.size + ' 个动作和元操作\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}
