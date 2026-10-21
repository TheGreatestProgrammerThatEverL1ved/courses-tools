import { useEffect, useRef, useState } from 'react';
import { MathfieldElement } from 'mathlive';
import type { DocumentStore } from '../../state/index.ts';
import { prepareSingleExpressionPaste } from './clipboard.ts';
import { ACTIVATION_NAMES } from '../../math/activations.ts';

MathfieldElement.fontsDirectory = '/fonts';
MathfieldElement.soundsDirectory = null;

const focusable = 'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), math-field, summary, [tabindex]:not([tabindex="-1"])';

function nextFocus(field: HTMLElement, backwards: boolean): HTMLElement | null {
  const items = [...document.querySelectorAll<HTMLElement>(focusable)].filter(element => {
    const style = getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden' && element.getClientRects().length > 0;
  });
  const index = items.indexOf(field);
  const target = items[index + (backwards ? -1 : 1)];
  return target ?? null;
}

export function ExpressionEditor({ store, source }: { store: DocumentStore; source: string }) {
  const host = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<MathfieldElement | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const field = fieldRef.current;
    if (field && field.value !== source) field.setValue(source);
  }, [source]);

  useEffect(() => {
    const field = new MathfieldElement();
    fieldRef.current = field;
    field.setAttribute('aria-label', 'Вираз');
    field.className = 'expression-field';
    field.mathVirtualKeyboardPolicy = 'manual';
    host.current!.append(field);
    field.inlineShortcuts = {
      ...field.inlineShortcuts,
      ...Object.fromEntries(ACTIVATION_NAMES.map(name => [name, `\\operatorname{${name}}`])),
    };
    field.inlineShortcutTimeout = 0;
    field.value = store.getSnapshot().document.expressionSource;
    let mounted = true;
    let exitTimer = 0;
    const exitAfterMathLiveFocus = (target: HTMLElement | null) => {
      if (exitTimer) return;
      // MathLive 0.110.0 планує keyboardDelegate.focus() через 60 мс після focus.
      // Виходимо після нього, щоб цей таймер не повернув курсор до формули.
      exitTimer = window.setTimeout(() => {
        exitTimer = 0;
        if (!mounted || document.activeElement !== field) return;
        field.blur();
        if (target?.isConnected) target.focus();
      }, 75);
    };
    const save = () => { if (mounted) store.setExpressionSource(field.value); };
    const onInput = () => {
      save();
      setMessage('');
    };
    const onUndoState = () => queueMicrotask(save);
    const onPaste = (event: ClipboardEvent) => {
      event.preventDefault();
      const prepared = prepareSingleExpressionPaste(event.clipboardData?.getData('text/plain') ?? '');
      if (!prepared.ok) { setMessage(prepared.message); return; }
      field.insert(prepared.latex, { format: 'latex', selectionMode: 'after' });
      save();
      setMessage('');
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        event.preventDefault(); event.stopImmediatePropagation();
        const target = nextFocus(field, event.shiftKey);
        exitAfterMathLiveFocus(target);
      } else if (event.key === 'Escape') {
        event.preventDefault(); event.stopImmediatePropagation();
        window.mathVirtualKeyboard.hide(); exitAfterMathLiveFocus(null);
      } else if (event.key === 'Enter') {
        event.preventDefault(); event.stopImmediatePropagation();
        save();
        setMessage('');
      }
    };
    field.addEventListener('input', onInput);
    field.addEventListener('change', save);
    field.addEventListener('undo-state-change', onUndoState);
    field.addEventListener('paste', onPaste);
    field.addEventListener('keydown', onKeyDown, { capture: true });
    return () => {
      mounted = false;
      clearTimeout(exitTimer);
      field.removeEventListener('input', onInput);
      field.removeEventListener('change', save);
      field.removeEventListener('undo-state-change', onUndoState);
      field.removeEventListener('paste', onPaste);
      field.removeEventListener('keydown', onKeyDown, { capture: true });
      if (window.mathVirtualKeyboard.visible) window.mathVirtualKeyboard.hide();
      field.remove(); fieldRef.current = null;
    };
  }, [store]);

  return <div className="expression-editor">
    <div className="expression-line"><span className="expression-number" aria-hidden="true">1</span><div ref={host} /></div>
    <button className="keypad-toggle" type="button" aria-label="Математична клавіатура" title="Математична клавіатура" onClick={() => {
      fieldRef.current?.focus();
      if (window.mathVirtualKeyboard.visible) window.mathVirtualKeyboard.hide(); else window.mathVirtualKeyboard.show();
    }}>Клавіатура</button>
    <p className="expression-help">Один вираз. Enter: ввід; Esc: вихід; Tab: далі.</p>
    {message && <p className="expression-message" role="alert">{message}</p>}
  </div>;
}
