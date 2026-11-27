/** JSONL reader/backend 的非致命诊断。 */
export interface ExecutorSessionWarning {
  readonly code: 'torn-tail' | 'unreadable-session' | 'legacy-layout';
  readonly file: string;
  readonly detail?: string;
}

export type WarningSink = (warning: ExecutorSessionWarning) => void;
