import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import { createDocumentStore } from './state/index.ts';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('Не знайдено контейнер застосунку.');

const store = createDocumentStore();
createRoot(container).render(<StrictMode><App store={store} /></StrictMode>);
