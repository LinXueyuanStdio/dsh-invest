/** 一次性目录迁移脚本的类型面（只给测试与工具用；不进产物）。 */
export const LEGACY_DIR: string;
export const INVEST_SEGMENTS: readonly string[];

export interface MergeMove {
  readonly from: string;
  readonly to: string;
  readonly directory: boolean;
}

export interface MergeConflict {
  readonly from: string;
  readonly to: string;
}

export interface MigrationReport {
  readonly source: string;
  readonly target: string;
  readonly present: boolean;
  readonly moves: readonly MergeMove[];
  readonly conflicts: readonly MergeConflict[];
}

export interface MigrationOptions {
  readonly roots?: readonly string[];
  readonly home?: boolean;
  readonly write?: boolean;
  readonly env?: NodeJS.ProcessEnv;
}

export function globalInvestDir(env?: NodeJS.ProcessEnv): string;
export function planMerge(source: string, target: string): Promise<{ moves: MergeMove[]; conflicts: MergeConflict[] }>;
export function migrateOne(source: string, target: string, write: boolean): Promise<MigrationReport>;
export function migrateInvestDir(options?: MigrationOptions): Promise<MigrationReport[]>;
export function parseArgs(argv: readonly string[]): { roots: string[]; write: boolean; home: boolean };
