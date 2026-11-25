import type { CalculatorDocument, CalculatorRow } from '../calculator/dependencies.ts';
import { featurePointSource, featureSource } from '../math/analysis/feature-binding.ts';
import type { PlotGeometry } from '../workers/protocol.ts';

/** Project all live rows or none. The caller supplies an already accepted
 * exact frame; no recipes, provisional points, or new memo enter reserve. */
export function projectReserveFeatures(rows:readonly CalculatorRow[],document:CalculatorDocument,geometry:PlotGeometry) {
  if(!rows.some(row=>row.featureBinding))return {rows,signature:''};
  if(rows.length>64)return;
  const byId=new Map(document.rows.map(row=>[row.id,row]));
  const drawn=new Map(geometry.curves.map(row=>[row.id,row]));
  if(byId.size!==document.rows.length||drawn.size!==geometry.curves.length)return;
  const projected:CalculatorRow[]=[],values:(readonly [string,string])[]=[];
  for(const row of rows){
    const {featureBinding:binding,...rest}=row;
    if(!binding){projected.push(row);continue;}
    const exact=byId.get(row.id), plotted=drawn.get(row.id);
    if(row.source!==featureSource(binding)||exact?.source!==row.source||plotted?.source!==row.source
      ||exact.kind!=='variable'||exact.symbol!==binding.symbol||exact.parameters.length
      ||JSON.stringify(exact.featureBinding)!==JSON.stringify(binding)
      ||!binding.sources.every(id=>byId.has(id)&&exact.dependencies.includes(id)))return;
    const point=exact.result, shape=plotted.result;
    if(!point.ok||point.value.kind!=='point'||!shape.ok||!('kind' in shape.value)||shape.value.kind!=='point')return;
    const coordinates=point.value.coordinates, plottedCoordinates=shape.value.coordinates;
    if(coordinates.length!==2||!coordinates.every(Number.isFinite)
      ||plottedCoordinates.length!==2||!coordinates.every((value,i)=>value===plottedCoordinates[i]))return;
    const source=featurePointSource(binding.symbol,coordinates);
    projected.push({...rest,source});
    values.push([row.id,source]);
  }
  // Authored source/binding identities already participate in session
  // compatibility; this adds the exact projected values.
  return {rows:projected,signature:JSON.stringify(values)};
}
