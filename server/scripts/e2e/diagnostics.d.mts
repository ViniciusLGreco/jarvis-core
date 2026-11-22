import type { z } from 'zod';
import type { RunIdentifiers } from '../postgres/contract.mjs';
export interface VitestDiagnostic {
  version: 3; stage: string; handshakeEvidence: 'parent-bootstrap';
  firstFailure: { sequence: number; stage: string; category: string; worker: number | null } | null;
  files: Record<'health' | 'knowledge', { discovery: 'unknown' | 'confirmed'; execution: 'not-executed' | 'unknown' | 'observed';
    counts: { passed: number; failed: number; skipped: number; pending: number } | null; unknownResults: number | null;
    cases: { ordinal: number; state: 'passed' | 'failed' | 'skipped' | 'pending' | 'unknown'; failureCategory: 'assertion' | 'infrastructure' | 'unknown' | null;
      firstErrorCategory: 'assertion' | 'fixture-create' | 'fixture-cleanup' | 'fixture-lookup' | 'fixture-response' | 'attestation' | 'identity' | 'authentication' | 'timeout' | 'cancelled' | 'connection' | 'filesystem' | 'module' | 'process' | 'database-permission' | 'unknown' | null }[] }>;
  workers: { id: number; created: boolean; handshake: 'not-started' | 'started' | 'completed' | 'failed'; exit: { code: number | null; signal: string | null; expected: boolean } | null }[];
  events: { sequence: number; worker: number | null; event: string; category: string | null; origin: string | null }[]; truncated: boolean;
}
export const vitestDiagnosticSchema: z.ZodType<VitestDiagnostic>;
export function createVitestDiagnostic(): {
  stage(value: string): void; failure(error: unknown, stage?: string, worker?: number | null): void; category(value: string, stage?: string, worker?: number | null, origin?: string): void;
  revocation(origin: string, worker?: number | null): void; stopping(id: number | null): void;
  dispatch(): void; worker(): number | null; created(id: number | null): void; handshake(id: number | null, state: string): void;
  exit(id: number | null, code: unknown, signal: unknown, expected: boolean): void;
  modules(modules: unknown, paths: string[]): void; snapshot(): VitestDiagnostic; seal(): VitestDiagnostic;
};
export function persistVitestDiagnostic(input: unknown, run: RunIdentifiers, options: {
  io: { writeFile(path: string, contents: string, options: { flag: 'wx'; mode: number }): Promise<unknown> };
  verifyDirectory(): Promise<void>;
}): Promise<void>;
