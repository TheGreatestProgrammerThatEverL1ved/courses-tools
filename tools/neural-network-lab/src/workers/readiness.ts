import { isReadinessResponse } from './protocol.ts';
import type { ReadinessRequest } from './protocol.ts';

export type ProbeStatus = { phase: 'pending' } | { phase: 'ready' } | { phase: 'error'; message: string };
export type ProbeWorker = Pick<Worker, 'postMessage' | 'terminate' | 'addEventListener' | 'removeEventListener'>;

let nextProbeId = 0;

function createReadinessWorker(): ProbeWorker {
  return new Worker(new URL('./readiness.worker.ts', import.meta.url), { type: 'module' });
}

// Одна сесія й один запит. Повернена функція є cleanup для React effect.
export function startReadinessProbe(
  onStatus: (status: ProbeStatus) => void,
  createWorker: () => ProbeWorker = createReadinessWorker,
): () => void {
  let worker: ProbeWorker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let answered = false;
  const token = String(++nextProbeId);

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(timer);
    worker?.removeEventListener('message', onMessage);
    worker?.removeEventListener('error', onError);
    worker?.removeEventListener('messageerror', onMessageError);
    worker?.terminate();
  };
  const fail = (message: string) => {
    if (disposed) return;
    dispose();
    onStatus({ phase: 'error', message });
  };
  const onMessage = (event: MessageEvent<unknown>) => {
    if (disposed || answered) return;
    if (!isReadinessResponse(event.data, token)) {
      fail('Фоновий модуль надіслав некоректну відповідь.');
      return;
    }
    answered = true;
    clearTimeout(timer);
    onStatus({ phase: 'ready' });
  };
  const onError = (event: ErrorEvent) => {
    event.preventDefault();
    fail('Не вдалося запустити фонові обчислення. Перевірте з’єднання та повторіть перевірку.');
  };
  const onMessageError = () => fail('Не вдалося прочитати відповідь фонового модуля.');

  onStatus({ phase: 'pending' });
  try {
    worker = createWorker();
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.addEventListener('messageerror', onMessageError);
    // Лише межа очікування smoke-запиту, не продуктовий scheduler/watchdog.
    timer = setTimeout(() => fail('Фоновий модуль не відповів. Повторіть перевірку.'), 5000);
    const request: ReadinessRequest = { type: 'ping', token };
    worker.postMessage(request);
  } catch {
    fail('Не вдалося створити фоновий модуль. Перевірте підтримку браузера.');
  }
  return dispose;
}
