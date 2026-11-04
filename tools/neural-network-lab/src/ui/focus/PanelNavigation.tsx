import { focusAndReveal } from './focus.ts';

export function PanelNavigation() {
  return <nav className="panel-navigation keyboard-navigation" aria-label="Перейти до панелі">
    {[
      ['functions', 'Функції'], ['graphs', 'Графіки'], ['network', 'Нейромережа'], ['controls', 'Пульт'],
    ].map(([id, title]) => <a key={id} href={`#${id}-panel`} onClick={event => {
      // Модифіковані кліки залишаються звичайними командами браузера.
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      if (!document.querySelector('dialog:modal')) focusAndReveal(document.getElementById(`${id}-panel`));
    }}>{title}</a>)}
  </nav>;
}
