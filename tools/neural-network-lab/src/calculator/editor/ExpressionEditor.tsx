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
  const keypad = useRef<HTMLButtonElement>(null);
  const keyboardDismissed = useRef(false);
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
    field.mathVirtualKeyboardPolicy = 'auto';
    host.current!.append(field);
    field.inlineShortcuts = {
      ...field.inlineShortcuts,
      ...Object.fromEntries(ACTIVATION_NAMES.map(name => [name, `\\operatorname{${name}}`])),
    };
    field.inlineShortcutTimeout = 0;
    field.value = store.getSnapshot().document.expressionSource;
    let mounted = true;
    keyboardDismissed.current = false;
    const keyboard = window.mathVirtualKeyboard;
    let touchFocus = false, allowTouchFocus = true;
    let outsideFocus: HTMLElement | null = null;
    const revokeTouchFocus = () => {
      if (!mounted || !touchFocus || allowTouchFocus || document.activeElement !== field) return;
      field.blur();
      if (outsideFocus?.isConnected) outsideFocus.focus();
    };
    const onKeyboardToggle = (event: Event) => {
      const showing = (event as CustomEvent<{ visible: boolean }>).detail.visible;
      if (showing && keyboardDismissed.current) event.preventDefault();
      if (!showing) keyboardDismissed.current = true;
    };
    const onPointerDown = (event: PointerEvent) => {
      const path = event.composedPath();
      if (path.includes(keypad.current!)) {
        touchFocus = event.pointerType === 'touch'; allowTouchFocus = true; return;
      }
      if (path.includes(field)) {
        touchFocus = event.pointerType === 'touch'; allowTouchFocus = true;
        const toggle = path.some(el => el instanceof Element && el.getAttribute('part') === 'virtual-keyboard-toggle');
        // An internal toggle owns its show/hide. A fresh field tap also works
        // after manual dismissal while the field has retained focus.
        if (toggle) { if (!keyboard.visible) keyboardDismissed.current = false; return; }
        keyboardDismissed.current = false;
        if (touchFocus && document.activeElement === field) keyboard.show();
        return;
      }
      // MathLive keycaps live outside the editor in the shared keyboard portal.
      if (path.some(el => el instanceof Element && el.classList.contains('ML__keyboard'))) return;
      if (!touchFocus) return;
      allowTouchFocus = false; outsideFocus = null;
      keyboardDismissed.current = true;
    };
    const onFocusIn = (event: FocusEvent) => {
      if (event.target !== field) { outsideFocus = document.activeElement as HTMLElement | null; return; }
      // A real touch also works on hybrids whose primary pointer is fine.
      if (touchFocus && allowTouchFocus && !keyboardDismissed.current) queueMicrotask(() => {
        // The native sink focus precedes MathLive's keyboard connection.
        if (mounted && touchFocus && allowTouchFocus && !keyboardDismissed.current
          && document.activeElement === field) keyboard.show();
      });
      // MathLive 0.110.0 can focus its sink 60 ms after a touch has already
      // moved outside. Revoke that late focus, preserving the actual control.
      if (touchFocus && !allowTouchFocus) {
        // Let MathLive finish its synchronous focus/blur guard first. Hiding
        // on pointerdown would relayout the page before the control's click.
        queueMicrotask(revokeTouchFocus);
      }
    };
    const onOutsideClick = () => {
      // A plot tap can prevent the browser's default focus change. Observe its
      // completed click after the external control/React handler has run.
      if (!touchFocus || allowTouchFocus) return;
      keyboard.hide();
      queueMicrotask(revokeTouchFocus);
    };
    const onKeyboardNavigation = (event: KeyboardEvent) => {
      if (event.key === 'Tab') { touchFocus = false; keyboardDismissed.current = false; }
    };
    keyboard.addEventListener('before-virtual-keyboard-toggle', onKeyboardToggle);
    document.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('click', onOutsideClick, { passive: true });
    document.addEventListener('keydown', onKeyboardNavigation, true);
    let exitTimer = 0;
    const exitAfterMathLiveFocus = (target: HTMLElement | null) => {
      if (exitTimer) return;
      // MathLive 0.110.0 планує keyboardDelegate.focus() через 60 мс після focus.
      // Виходимо після нього, щоб цей таймер не повернув курсор до формули.
      exitTimer = window.setTimeout(() => {
        exitTimer = 0;
        if (!mounted || document.activeElement !== field) return;
        keyboardDismissed.current = true;
        keyboard.hide();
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
      keyboard.removeEventListener('before-virtual-keyboard-toggle', onKeyboardToggle);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('click', onOutsideClick);
      document.removeEventListener('keydown', onKeyboardNavigation, true);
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
    <button ref={keypad} className="keypad-toggle" type="button" aria-label="Математична клавіатура" title="Математична клавіатура" onClick={() => {
      const opening = !window.mathVirtualKeyboard.visible;
      keyboardDismissed.current = !opening;
      fieldRef.current?.focus();
      if (opening) window.mathVirtualKeyboard.show(); else window.mathVirtualKeyboard.hide();
    }}>Клавіатура</button>
    <p className="expression-help">Один вираз. Enter: ввід; Esc: вихід; Tab: далі.</p>
    {message && <p className="expression-message" role="alert">{message}</p>}
  </div>;
}
