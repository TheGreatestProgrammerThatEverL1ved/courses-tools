import { useEffect, useState } from 'react';
import { startReadinessProbe } from '../workers/readiness.ts';
import type { ProbeStatus } from '../workers/readiness.ts';

function ReadinessCheck() {
  const [status, setStatus] = useState<ProbeStatus>({ phase: 'pending' });

  useEffect(() => startReadinessProbe(setStatus), []);

  return status.phase === 'error'
    ? <p role="alert">{status.message}</p>
    : <p role="status">{status.phase === 'ready'
      ? 'Фонові обчислення доступні.'
      : 'Перевіряємо фонові обчислення…'}</p>;
}

export function App() {
  const [checking, setChecking] = useState(true);

  return (
    <main>
      <p className="label">Courses Tools</p>
      <h1>Neural Network Lab</h1>
      <p>Майбутній редактор нейромереж і графічний калькулятор для навчальних демонстрацій.</p>
      <p>Поки доступна лише стартова сторінка. Редактор і графіки ще не реалізовані.</p>
      <section aria-labelledby="readiness-title">
        <h2 id="readiness-title">Перевірка готовності</h2>
        {checking ? <ReadinessCheck /> : <p role="status">Перевірку завершено.</p>}
        <button onClick={() => setChecking(value => !value)}>
          {checking ? 'Завершити перевірку' : 'Перевірити готовність'}
        </button>
      </section>
    </main>
  );
}
