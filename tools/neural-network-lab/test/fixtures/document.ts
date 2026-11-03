import { copyDocument } from '../../src/state/document.ts';
import type { LabDocument, LabDocumentInput } from '../../src/state/document.ts';
import type { MathItem } from '../../src/state/items.ts';
/** Canonical one-row regression fixtures: assertions compare real item storage. */
export function withPrimary(document: LabDocumentInput, patch: Partial<MathItem>): LabDocument {
  const canonical=copyDocument(document);
  const first=canonical.items.find(i=>i.kind==='math');
  return {...canonical,items:canonical.items.map(i=>i===first?{...i,...patch} as MathItem:i)};
}
