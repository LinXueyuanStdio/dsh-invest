import { REVIEW_PATH, samplesOf, type BalanceSeries, type JournalNote } from '../shared/review.ts';
import type { FetchLike } from './fetch.ts';
import type { AssetPortfolio } from './types.ts';

export interface ReviewApi {
  capture(views: readonly AssetPortfolio[]): void;
  history(): Promise<{ series: BalanceSeries[]; captureFailed: boolean }>;
  notes(session: string, account: string): Promise<JournalNote[]>;
  write(session: string, account: string, note: JournalNote): Promise<void>;
}

export function createReviewApi(workspace?: string, sessionId?: string, fetcher: FetchLike = (url, init) =>
  fetch(url, init as RequestInit)): ReviewApi {
  const request = async (data: Record<string, unknown>) => {
    const response = await fetcher(REVIEW_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(sessionId ? { 'x-dsh-invest-session': sessionId } : {}) },
      body: JSON.stringify({ workspace, ...data }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error('review-unavailable');
    return await response.json() as Record<string, unknown>;
  };

  // 多次推送只保留待发送的每个账户最近一帧，避免网络慢时请求排队。
  let saving: Promise<void> | undefined;
  let failed = false;
  const pending = new Map<string, ReturnType<typeof samplesOf>[number]>();
  async function flush() {
    while (pending.size) {
      const samples = [...pending.values()];
      pending.clear();
      try {
        await request({ op: 'capture', samples });
        failed = false;
      } catch {
        failed = true;
      }
    }
    saving = undefined;
  }
  return {
    capture(views) {
      if (!workspace && !sessionId) return;
      for (const sample of samplesOf(views)) {
        const key = JSON.stringify([sample.account, sample.currency, new Date(sample.at).toDateString()]);
        if ((pending.get(key)?.at ?? 0) < sample.at) pending.set(key, sample);
      }
      if (!saving && pending.size) saving = flush();
    },
    async history() {
      await saving;
      const { series } = await request({ op: 'history' });
      if (!Array.isArray(series)) throw new Error('invalid-history');
      return { series, captureFailed: failed };
    },
    async notes(session, account) {
      const { notes } = await request({ op: 'notes', session, account });
      if (!Array.isArray(notes)) throw new Error('invalid-notes');
      return notes;
    },
    async write(session, account, note) {
      await request({ op: 'write', session, account, note });
    },
  };
}
