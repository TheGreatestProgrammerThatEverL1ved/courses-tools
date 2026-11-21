import type { CalculatorDocument, EvaluatedRow } from './dependencies.ts';
/** Worker-owned classification; UI never reparses the mathematical document. */
export function drawableRows(document:CalculatorDocument):readonly EvaluatedRow[]{
  return document.rows.filter(row=>!row.tableCell&&!row.tableColumn&&row.result.ok&&(row.result.value.kind==='list'&&row.result.value.elementType==='point'||row.result.value.kind==='point'||row.result.value.kind==='complex'||row.result.value.kind==='polygon'||row.result.value.kind==='statistic-plot'||row.kind==='curve'||row.kind==='expression'&&row.result.ok&&row.result.value.kind==='scalar'||row.kind==='point'||row.kind==='function'&&!row.recursive&&row.parameters.length===1));
}
