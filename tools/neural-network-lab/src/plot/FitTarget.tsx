import { memo, useLayoutEffect, useRef } from 'react';
import { convertLatexToMathMl } from 'mathlive';
import { FeatureSymbol } from '../ui/FeatureSymbol.tsx';

const namespace = 'http://www.w3.org/1998/Math/MathML';
const elements = new Set([
  'mi', 'mn', 'mo', 'mtext', 'mrow', 'mfrac', 'msqrt', 'mroot', 'msub', 'msup', 'msubsup',
  'mover', 'munder', 'munderover', 'mfenced', 'mtable', 'mtr', 'mtd', 'mspace', 'mstyle', 'menclose',
]);
const layoutAttributes = ['mathvariant', 'stretchy', 'fence', 'separator', 'accent', 'accentunder', 'columnalign', 'rowalign', 'open', 'close', 'separators', 'notation'];

// MathLive returns markup, not trusted HTML. Parse it in an inert template,
// then construct only passive MathML nodes (no links, CSS, ids or event attributes).
function renderMath(source: string) {
  const template = document.createElement('template');
  template.innerHTML = `<math>${convertLatexToMathMl(source)}</math>`;
  function copy(node: Node): Node | undefined {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent ?? '');
    if (!(node instanceof Element) || node.namespaceURI !== namespace || !elements.has(node.localName)) return;
    const result = document.createElementNS(namespace, node.localName);
    for (const attr of layoutAttributes) {
      const value = node.getAttribute(attr);
      if (value !== null) result.setAttribute(attr, value);
    }
    for (const child of node.childNodes) {
      const safe = copy(child);
      if (safe) result.append(safe);
    }
    return result;
  }
  const math = document.createElementNS(namespace, 'math');
  for (const child of template.content.firstElementChild?.childNodes ?? []) {
    const safe = copy(child);
    if (safe) math.append(safe);
  }
  return math.textContent?.trim() ? math : undefined;
}

const Formula = memo(function Formula({ source }: { source: string }) {
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    let math: Element | undefined;
    // Bound the extra display work for imported/deeply nested source. Never
    // render a cut-up formula: a plain preview still carries the exact source.
    try { if (source.length <= 1024) math = renderMath(source); } catch { /* literal fallback */ }
    host.current!.replaceChildren(math ?? document.createTextNode(source));
  }, [source]);
  return <span className="fit-target-formula" role="math" aria-label={source} title={source}><span ref={host} aria-hidden="true" /></span>;
});

export function FitTarget({ id, row, source, linked, feature }: {
  id: string; row?: number; source?: string; linked?: boolean; feature?: string;
}) {
  const linkedReason = 'Пов’язана формула мережі; для fit створіть незалежну копію';
  return <p id={id} className="plot-fit-target">
    <span className="fit-target-label">Ціль Fit{row === undefined ? ':' : ` · рядок ${row}:`}</span>{' '}
    {row === undefined ? <span>Оберіть математичний рядок</span>
      : linked ? <span title={source ? `${linkedReason}\n${source}` : linkedReason}>{linkedReason}</span>
      : feature ? <span title={source}><FeatureSymbol symbol={feature} /> · жива точка</span>
      : source?.trim() ? <Formula source={source} />
      : <span title={source || undefined}>Порожній рядок</span>}
  </p>;
}
