export type ClockErrorCode = 'invalid-schedule' | 'not-running' | 'stopped';

export class ClockError extends Error {
  readonly code: ClockErrorCode;

  constructor(code: ClockErrorCode, detail: string, options?: ErrorOptions) {
    super(`${code}: ${detail}`, options);
    this.name = 'ClockError';
    this.code = code;
  }
}
