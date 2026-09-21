// Лише перевірка зв'язку E1.1; протокол обчислень належить наступним задачам.
export type ReadinessRequest = { type: 'ping'; token: string };
export type ReadinessResponse = { type: 'pong'; token: string };

export function isReadinessResponse(value: unknown, token: string): value is ReadinessResponse {
  return typeof value === 'object' && value !== null
    && 'type' in value && value.type === 'pong'
    && 'token' in value && value.token === token;
}
