import { createFitExecutor } from './fit-executor.ts';

const scope = self as DedicatedWorkerGlobalScope;
const handle = createFitExecutor(message => scope.postMessage(message));
scope.addEventListener('message', (event: MessageEvent<unknown>) => handle(event.data));
scope.addEventListener('messageerror', () => handle(undefined));
