import { execFileSync } from 'node:child_process';

// 仅读同仓库 Release 的 Actions 结论，不执行旧提交，也不下载旧产物。
// 仅独立 spec 允许跨提交复用。共享夹具、工作流、构建输入或业务代码变更一律重验。
export function affectedSuites(files, matrix) {
  const changed = new Set();
  for (const file of files) {
    const suite = matrix.find(row => file.startsWith(row.path + '/'));
    if (!suite || !file.endsWith('.spec.ts')) return null;
    changed.add(suite.id);
  }
  return changed;
}

function changedFiles(sha) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  git('merge-base', '--is-ancestor', sha, 'HEAD');
  return git('diff', '--no-renames', '--name-only', '-z', sha, 'HEAD', '--').split('\0').filter(Boolean);
}

async function github(path) {
  const response = await fetch(`${process.env.GITHUB_API_URL}/repos/${process.env.GITHUB_REPOSITORY}/actions/${path}`, {
    headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('Actions API ' + response.status);
  return response.json();
}

async function jobsFor(id) {
  const jobs = [];
  for (let page = 1; ; page++) {
    const result = await github(`runs/${id}/jobs?filter=latest&per_page=100&page=${page}`);
    jobs.push(...result.jobs);
    if (jobs.length === result.total_count) return jobs;
    if (result.jobs.length < 100 || page >= 5) throw new Error('Actions job 清单不完整');
  }
}

export async function releaseSelection(matrix, {
  env = process.env, now = Date.now(), diff = changedFiles, jobs = jobsFor,
  recent = async () => (await github('workflows/release.yml/runs?event=workflow_dispatch&per_page=10')).workflow_runs,
} = {}) {
  const pending = new Map(matrix.map(row => [`e2e / e2e / ${row.id} / ${row.platform}`, row]));
  const reused = new Map();
  // 从新到旧，某格最近一次失败、取消或跳过时不能拿更早的成功覆盖它。
  for (const run of await recent()) {
    if (run.id >= Number(env.GITHUB_RUN_ID) || run.head_branch !== env.GITHUB_REF_NAME ||
        run.event !== 'workflow_dispatch' || run.path !== '.github/workflows/release.yml' ||
        run.head_repository?.full_name !== env.GITHUB_REPOSITORY ||
        !/^[a-f0-9]{40}$/u.test(run.head_sha) || !(Date.parse(run.created_at) >= now - 86400000)) continue;
    if (run.status !== 'completed' || run.conclusion !== 'failure') break;
    const affected = affectedSuites(diff(run.head_sha), matrix);
    if (!affected) break;
    const previous = await jobs(run.id);
    for (const [name, row] of pending) {
      const matches = previous.filter(job => job.name === name);
      if (!matches.length) continue;
      pending.delete(name);
      const [job] = matches;
      if (!affected.has(row.id) && matches.length === 1 && job.run_id === run.id &&
          job.head_sha === run.head_sha && job.status === 'completed' && job.conclusion === 'success') {
        reused.set(row, run.id);
      }
    }
    if (!pending.size) break;
  }
  return { include: matrix.filter(row => !reused.has(row)), reused };
}
