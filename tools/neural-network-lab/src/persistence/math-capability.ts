import type { LabDocument } from '../state/document.ts';
/** Explicit export marker distinguishes new files from released v1 files;
 * old authored scalar products keep their legacy lexical profile on import. */
export function requiresExtendedMath(d:LabDocument):boolean {return d.items.some(i=>i.kind==='math'||i.kind==='table');}
