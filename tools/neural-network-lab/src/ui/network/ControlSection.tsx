import { useRef, type ReactNode } from 'react';

/** Keep controls mounted when folded, including their draft and gesture ownership. */
export function ControlSection({ title, busy, children, open = false, className = '' }: {
  title: string; busy: boolean; children: ReactNode; open?: boolean; className?: string;
}) {
  const initiallyOpen = useRef(open).current;
  return <details className={`control-section ${className}`} open={initiallyOpen}>
    <summary aria-disabled={busy || undefined} onClick={event => {
      if (busy) event.preventDefault();
    }}>{title}</summary>
    <div className="control-section-content">{children}</div>
  </details>;
}
