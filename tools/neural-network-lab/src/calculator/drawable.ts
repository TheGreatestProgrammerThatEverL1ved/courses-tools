import type { CalculatorDocument, EvaluatedRow } from './dependencies.ts';
/** Worker-owned classification; UI never reparses the mathematical document. */
export function drawableRows(document:CalculatorDocument):readonly EvaluatedRow[]{
  return document.rows.filter(row=>row.result.ok&&(row.kind==='curve'||row.kind==='expression'&&row.result.ok&&row.result.value.kind==='scalar'||row.kind==='point'||row.kind==='function'&&row.parameters.length===1));
}
