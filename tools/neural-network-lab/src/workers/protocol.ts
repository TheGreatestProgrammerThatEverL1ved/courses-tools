// E1.2: версії авторитетного стану; scheduler і payload обчислень належать E2.5.
export type DocumentVersions = Readonly<{
  documentEpoch: number;
  mathRevision: number;
  inputRevision: number;
  viewportRevision: number;
}>;

export type ComputationMetadata = DocumentVersions & Readonly<{ requestId: string }>;

// Перевірка зв'язку E1.1 не є обчисленням документа.
export type ReadinessRequest = { type: 'ping'; token: string };
export type ReadinessResponse = { type: 'pong'; token: string };

export function isReadinessResponse(value: unknown, token: string): value is ReadinessResponse {
  return typeof value === 'object' && value !== null
    && 'type' in value && value.type === 'pong'
    && 'token' in value && value.token === token;
}
