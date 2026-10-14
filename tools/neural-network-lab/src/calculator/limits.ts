import { REAL_LIMITS } from '../math/contract.ts';
import type { Limits } from '../math/contract.ts';

export interface DocumentLimits {
  readonly maxRows: number;
  readonly maxTotalSourceLength: number;
  readonly maxTotalNodes: number;
  readonly maxDependencies: number;
  readonly maxExpansionNodes: number;
  readonly maxFunctionCalls: number;
  readonly maxParameters: number;
  readonly maxDocumentTimeMs: number;
}
export const DOCUMENT_LIMITS: DocumentLimits = Object.freeze({
  maxRows: 1000, maxTotalSourceLength: 200_000, maxTotalNodes: 100_000,
  maxDependencies: 10_000, maxExpansionNodes: REAL_LIMITS.maxNodes, maxFunctionCalls: 1000,
  maxParameters: 32, maxDocumentTimeMs: 5000,
});
export type DocumentBudget = Partial<Limits & DocumentLimits>;
