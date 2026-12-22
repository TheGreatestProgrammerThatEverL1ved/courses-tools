import { panels, type PanelFocus, type PanelId } from '../panels/panel-focus.ts';

export function PanelNavigation({panelFocus}: {panelFocus: PanelFocus}) {
  return <nav className="panel-navigation keyboard-navigation" aria-label="Перейти до панелі">
    {Object.keys(panels).map(key => key as PanelId).map(id => <a key={id} href={`#${id}-panel`} onClick={event => {
      // Модифіковані кліки залишаються звичайними командами браузера.
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      if (!document.querySelector('dialog:modal')) panelFocus.navigate(id);
    }}>{panels[id]}</a>)}
  </nav>;
}
