import { FIT_PROTOCOL_VERSION, isFitInput, isFitResponse, matchesFitRequest } from './fit-protocol.ts';
import type { FitCancel, FitInput, FitRequest, FitResponse } from './fit-protocol.ts';
import { isWireData } from './protocol.ts';

type Session = Readonly<{ protocol: 1; purpose: 'fit'; sessionId: string }>;
export type FitInit = Session & Readonly<{ type: 'fit-init' }>;
export type FitReady = Session & Readonly<{ type: 'fit-ready' }>;
export type FitFault = Session & Readonly<{ type: 'fit-fault'; code: 'protocol-error' | 'startup-error' }>;
export type FitTaskFault = Omit<FitCancel, 'type'> & Readonly<{ type: 'fit-task-fault'; code: 'busy' | 'runtime-error' }>;
export type FitWorkerInput = FitInit | FitInput;
export type FitWorkerResponse = FitReady | FitFault | FitTaskFault | FitResponse;
const safely = (check: () => boolean) => { try { return check(); } catch { return false; } };

function sessionMessage(v: unknown, type: string, fault = false): boolean {
  if (!isWireData(v) || !v || typeof v !== 'object' || Array.isArray(v)) return false;
  const m = v as Record<string, unknown>;
  const names = ['type', 'protocol', 'purpose', 'sessionId', ...(fault ? ['code'] : [])];
  return Object.keys(m).length === names.length && names.every(k => Object.hasOwn(m, k))
    && m.type === type && m.protocol === FIT_PROTOCOL_VERSION && m.purpose === 'fit'
    && typeof m.sessionId === 'string' && m.sessionId.length > 0 && m.sessionId.length <= 128
    && (!fault || m.code === 'protocol-error' || m.code === 'startup-error');
}
export function isFitWorkerInput(v: unknown): v is FitWorkerInput {
  return safely(() => sessionMessage(v, 'fit-init') || isFitInput(v));
}
export function isFitWorkerResponse(v: unknown): v is FitWorkerResponse {
  return safely(() => {
    if (isFitResponse(v) || sessionMessage(v, 'fit-ready') || sessionMessage(v, 'fit-fault', true)) return true;
    if (!isWireData(v) || !v || typeof v !== 'object' || Array.isArray(v)) return false;
    const { type, code, ...identity } = v as Record<string, unknown>;
    return type === 'fit-task-fault' && (code === 'busy' || code === 'runtime-error')
      && isFitInput({ ...identity, type: 'fit-cancel' });
  });
}
/** Full identity, including intent; never compare requestId alone. */
export function sameFitJob(a: Omit<FitCancel, 'type'>, b: Omit<FitCancel, 'type'>): boolean {
  return a.sessionId === b.sessionId && a.requestId === b.requestId && a.intentId === b.intentId
    && a.documentEpoch === b.documentEpoch && a.mathRevision === b.mathRevision
    && a.inputRevision === b.inputRevision && a.viewportRevision === b.viewportRevision;
}
export function matchesFitWorkerRequest(v: unknown, request: FitRequest): v is FitResponse | FitTaskFault {
  return safely(() => isFitInput(request) && request.type === 'fit-request' && isFitWorkerResponse(v)
    && (v.type === 'fit-task-fault' ? sameFitJob(v, request) : matchesFitRequest(v, request)));
}
export function fitIdentity({ snapshot: _, type: _type, ...identity }: FitRequest): Omit<FitCancel, 'type'> {
  return identity;
}
