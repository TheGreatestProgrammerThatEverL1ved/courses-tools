import { ACTIVATION_CATALOG } from './catalog.ts';

export function ActivationHelp() {
  return <details className="activation-help">
    <summary aria-label="Функції активації: довідка" title="Функції активації: довідка">?</summary>
    <div className="activation-help-content">
      <p>Активація перетворює одне число на інше. Для нейрона її аргумент — зважена сума входів плюс bias: z = Σ wᵢxᵢ + b; результат — h = activation(z).</p>
      <dl>
        {ACTIVATION_CATALOG.map(entry => <div key={entry.name}>
          <dt>{entry.label} · {entry.name}(x)</dt>
          <dd><p className="activation-formula">{entry.formula}</p><p>{entry.argument}</p><p>{entry.result}</p></dd>
        </div>)}
      </dl>
      <p>Сигмоїда додає нелінійність: зміна аргументу на однакову величину по-різному змінює результат у різних частинах її кривої. Від’ємні та великі активації самі по собі допустимі; сигмоїда не є обов’язковим захистом від них. Identity та ReLU не обрізають результат до [0, 1] чи [−1, 1].</p>
      <p>Щоб ввести виклик, наберіть або вставте, наприклад, sigmoid(0), relu(-2) чи identity(3). Кожна функція приймає рівно один числовий аргумент.</p>
    </div>
  </details>;
}
