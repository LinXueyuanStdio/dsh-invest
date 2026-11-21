import type { ActionCall, ExecutorSessionSummaryView, ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { withSessionHeader } from './session.ts';

const BASE = '/dsh-invest/executor-sessions';

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: withSessionHeader({ ...(init.body === undefined ? {} : { 'content-type': 'application/json' }), ...(init.headers as Record<string, string> | undefined) }),
  });
  if (!response.ok) throw new Error(`executor-session-http-${String(response.status)}`);
  return await response.json() as T;
}

export function listExecutorSessions(): Promise<readonly ExecutorSessionSummaryView[]> {
  return call('');
}

export function createExecutorSession(header: ExecutorSessionHeader, agentSessionId?: string): Promise<ExecutorSessionView> {
  return call('', {
    method: 'POST',
    body: JSON.stringify({ header, ...(agentSessionId === undefined ? {} : { agentSessionId }) }),
  });
}

export function readExecutorSessionView(executorSessionId: string): Promise<ExecutorSessionView> {
  return call(`/${encodeURIComponent(executorSessionId)}`);
}

export function decideExecutorSessionApproval(executorSessionId: string, actionId: string, outcome: 'approved' | 'rejected'): Promise<unknown> {
  return call(`/${encodeURIComponent(executorSessionId)}/approvals/${encodeURIComponent(actionId)}`, {
    method: 'POST',
    body: JSON.stringify({ outcome }),
  });
}

export function setExecutorSessionApprovalPolicy(executorSessionId: string, actionId: string, policy: 'auto-reject' | 'auto-accept' | 'agent'): Promise<unknown> {
  return call(`/${encodeURIComponent(executorSessionId)}/approvals/${encodeURIComponent(actionId)}/policy`, {
    method: 'POST', body: JSON.stringify({ policy }),
  });
}

export function linkExecutorSession(executorSessionId: string, agentSessionId: string): Promise<unknown> {
  return call(`/${encodeURIComponent(executorSessionId)}/link`, {
    method: 'POST', body: JSON.stringify({ agentSessionId }),
  });
}

export function unlinkExecutorSession(executorSessionId: string): Promise<unknown> {
  return call(`/${encodeURIComponent(executorSessionId)}/unlink`, { method: 'POST' });
}

export function controlExecutorSession(executorSessionId: string, action: 'pause' | 'resume' | 'stop'): Promise<unknown> {
  return call(`/${encodeURIComponent(executorSessionId)}/${action}`, { method: 'POST' });
}

export function submitExecutorSessionAction(executorSessionId: string, action: ActionCall): Promise<unknown> {
  return call(`/${encodeURIComponent(executorSessionId)}/actions`, {
    method: 'POST',
    body: JSON.stringify({
      actionId: action.actionId,
      name: action.name, target: action.target, args: action.args,
      actor: action.actor, admission: action.admission,
      ...(action.rationale === undefined ? {} : { rationale: action.rationale }),
    }),
  });
}
