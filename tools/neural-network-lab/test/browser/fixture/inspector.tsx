import { StrictMode, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Inspector } from '../../../src/ui/Inspector.tsx';

// Лише test entry: довгий вміст і керування життєвим циклом не потрапляють у продукт.
export function mountInspectorFixture(long: boolean) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let hide = () => {};
  let remove = () => {};
  let dismiss = () => {};
  function Fixture() {
    const fallback = useRef<HTMLHeadingElement>(null);
    const [opener, setOpener] = useState<HTMLElement | null>(null);
    const [openerState, setOpenerState] = useState('visible');
    hide = () => setOpenerState('hidden');
    remove = () => setOpenerState('removed');
    dismiss = () => setOpener(null);
    return <>
      <h2 ref={fallback} tabIndex={-1} id="fixture-fallback">Повернення до стенда</h2>
      {openerState !== 'removed' && <button hidden={openerState === 'hidden'}
        onClick={event => setOpener(event.currentTarget)}>Відкрити тестовий інспектор</button>}
      {opener && <Inspector title="Тестовий інспектор" returnFocus={opener} fallbackFocus={fallback} onClose={dismiss}>
        <label>Тестовий текст <input aria-label="Тестовий текст" /></label>
        <button hidden>Прихована дія</button><button disabled>Недоступна дія</button>
        {long && Array.from({ length: 20 }, (_, index) => <p key={index}>Рядок {index + 1}: довгий тестовий вміст для перевірки прокручування.</p>)}
        <a href="#fixture-fallback" onClick={event => event.preventDefault()}>Тестове посилання</a>
        <button onClick={() => setOpener(null)}>Завершити перегляд</button>
      </Inspector>}
    </>;
  }
  root.render(<StrictMode><Fixture /></StrictMode>);
  return {
    hideOpener: () => hide(), removeOpener: () => remove(), dismiss: () => dismiss(),
    unmount: () => { root.unmount(); container.remove(); },
  };
}
