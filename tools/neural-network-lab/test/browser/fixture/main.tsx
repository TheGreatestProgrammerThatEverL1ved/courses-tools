// Окремий test entry: ніколи не входить до продуктового dist або src/main.tsx.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../../../src/app/App.tsx';
import { createDocumentStore, createEmptyDocument, createNumericEntity } from '../../../src/state/index.ts';
import '../../../src/styles.css';
import { mountInspectorFixture } from './inspector.tsx';

const weight = createNumericEntity({ kind: 'parameter', label: 'w', value: 2.5 });
const input = createNumericEntity({ kind: 'input', label: 'x', value: -0.75 });
const store = createDocumentStore({ ...createEmptyDocument(), entities: [weight, input] });
store.dispatch({ type: 'set-values', values: [{ id: weight.id, value: 9 }] });
store.undo();
store.select(weight.id);
store.setNumericDraft(weight.id, '1e-');
const initial = store.getSnapshot();
let checkpoint = initial;
const panelNodes = () => [...document.querySelectorAll('.panel')];
let checkpointPanels: Element[] = [];
let subscriptions = 0;
let notifications = 0;
const subscribe = store.subscribe;
store.subscribe = listener => {
  subscriptions += 1;
  const unsubscribe = subscribe(snapshot => { notifications += 1; listener(snapshot); });
  let active = true;
  return () => { if (active) { subscriptions -= 1; active = false; } unsubscribe(); };
};
let root = createRoot(document.getElementById('root')!);
function render() { root.render(<StrictMode><App store={store} /></StrictMode>); }
const fixture = {
  mountInspectorFixture,
  store,
  snapshot: store.getSnapshot,
  retained: () => {
    const current = store.getSnapshot();
    return {
      document: current.document === initial.document,
      versions: current.versions === initial.versions,
      session: current.session === initial.session,
      history: JSON.stringify(current.history) === JSON.stringify(initial.history),
    };
  },
  subscriptions: () => subscriptions,
  notifications: () => notifications,
  checkpoint: () => { checkpoint = store.getSnapshot(); checkpointPanels = panelNodes(); },
  unchanged: () => store.getSnapshot() === checkpoint
    && checkpointPanels.every((element, index) => element === panelNodes()[index]),
  unmount: () => root.unmount(),
  mount: () => { root = createRoot(document.getElementById('root')!); render(); },
};
declare global { interface Window { __fixture: typeof fixture } }
window.__fixture = fixture;
render();
