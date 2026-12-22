import { useLayoutEffect, useRef, useState } from 'react';
import { compactNumber } from './compact-number.ts';
import '../styles/math-presentation.css';

export function ReadonlyNumber({ value }: { value: number }) {
  const exact = String(value), compact = compactNumber(value);
  const [revealed, setRevealed] = useState<string>();
  const button = useRef<HTMLButtonElement>(null);
  const expanded = revealed === exact && compact !== exact;
  useLayoutEffect(() => {
    const node = button.current;
    if (!expanded || !node || document.activeElement !== node) return;
    const selection = window.getSelection(), range = document.createRange();
    range.selectNodeContents(node);
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, [expanded]);
  if (compact === exact) return exact;
  return <button type="button" ref={button} className="readonly-number"
    title={exact} aria-label={`Точне значення: ${exact}`} aria-pressed={expanded}
    aria-description="Натисніть, щоб показати й виділити точне число для копіювання."
    onBlur={() => setRevealed(undefined)} onClick={() => setRevealed(expanded ? undefined : exact)}>
    {expanded ? exact : compact}
  </button>;
}
