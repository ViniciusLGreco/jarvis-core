import type { z } from 'zod';
import type { RunIdentifiers } from '../postgres/contract.mjs';
export interface VitestDiagnostic {
  version: 1; stage: string; handshakeEvidence: 'parent-bootstrap';
  firstFailure: { stage: string; category: string; worker: number | null } | null;
  files: Record<'health' | 'knowledge', { discovery: 'unknown' | 'confirmed'; execution: 'not-executed' | 'unknown' | 'observed';
    counts: { passed: number; failed: number; skipped: number; pending: number } | null; unknownResults: number | null }>;
  workers: { id: number; created: boolean; handshake: 'not-started' | 'started' | 'completed' | 'failed'; exit: { code: number | null; signal: string | null; expected: boolean } | null }[];
  events: { worker: number; event: string }[]; truncated: boolean;
}
export const vitestDiagnosticSchema: z.ZodType<VitestDiagnostic>;
export function createVitestDiagnostic(): {
  stage(value: string): void; failure(error: unknown, stage?: string, worker?: number | null): void; category(value: string, stage?: string, worker?: number | null): void;
  dispatch(): void; worker(): number | null; created(id: number | null): void; handshake(id: number | null, state: string): void;
  exit(id: number | null, code: unknown, signal: unknown, expected: boolean): void;
  modules(modules: unknown, paths: string[]): void; snapshot(): VitestDiagnostic; seal(): VitestDiagnostic;
};
export function persistVitestDiagnostic(input: unknown, run: RunIdentifiers, options: {
  io: { writeFile(path: string, contents: string, options: { flag: 'wx'; mode: number }): Promise<unknown> };
  verifyDirectory(): Promise<void>;
}): Promise<void>;
