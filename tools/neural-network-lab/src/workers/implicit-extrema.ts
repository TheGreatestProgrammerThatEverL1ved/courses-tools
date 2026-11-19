import type {PreparedSpatialCurve} from '../calculator/dependencies.ts';
import {MathFailure} from '../math/contract.ts';
import {implicitDerivative} from '../math/analysis/implicit-derivative.ts';
import {locateSystemRoots} from '../math/analysis/system.ts';
import {implicitRootSystem} from './paired-inspection.ts';
import {createDomainAnalysis} from '../plot/sampling/domain.ts';
import type {SamplingMeter} from '../plot/sampling/explicit.ts';
import type {CurveInspection,InspectionOutcome,InspectedPoint} from '../math/analysis/inspection.ts';
/** F=0 and Fx=0 isolate a smooth Y-stationary point. The sign of
 * -Fxx/Fy certifies minimum/maximum; singular or flat cases stay partial. */
export async function inspectImplicitExtrema(prepared:PreparedSpatialCurve,query:CurveInspection,meter:SamplingMeter,cancelled:()=>boolean):Promise<InspectionOutcome|undefined>{
 const spatialDomain=query.spatial??[query.viewport.yMin,query.viewport.yMax] as const;
 try{
  const rawAst=implicitDerivative(prepared.rawAst,'x',prepared.limits),derivative={...prepared,rawAst},system=implicitRootSystem(prepared,derivative),
   found=await locateSystemRoots(system,[[query.viewport.xMin,query.viewport.xMax],spatialDomain],meter,cancelled);if(cancelled()||found.status==='cancelled')return;
  const points:InspectedPoint[]=[],diagnostics=[...found.diagnostics];let partial=found.status!=='complete';
  for(const root of found.roots){
   if(meter.evaluations>=meter.limits.maxEvaluations||performance.now()-meter.start>=meter.limits.maxTimeMs){partial=true;break;}meter.evaluations++;
   const bounds=system.enclose(root.box),sign=(r:readonly [number,number])=>r[0]>0?1:r[1]<0?-1:0,
    fxx=createDomainAnalysis(rawAst,()=>{},prepared.limits,{y:root.box[1]}).enclose({xMin:root.box[0][0],xMax:root.box[0][1],xMinClosed:true,xMaxClosed:true}),
    first=sign(fxx.slope),second=sign(bounds.jacobian[1]),errorY=root.box[1][1]-root.box[1][0];
   if(bounds.domain!=='valid'||fxx.domain!=='valid'||!first||!second||errorY>1e-8){partial=true;continue;}
   points.push({kind:first===second?'maximum':'minimum',coordinates:root.parameters,bracket:root.box[0],errorY});
  }
  if(partial&&!diagnostics.length)diagnostics.push({code:'domain-error',message:'Не всі неявні стаціонарні гілки підтверджено.',reason:'feature-resolution'});
  return {ok:true,value:{query,spatialDomain,status:partial?'partial':'complete',points:points.sort((a,b)=>a.coordinates[0]-b.coordinates[0]||a.coordinates[1]-b.coordinates[1]),diagnostics}};
 }catch(error){if(cancelled())return;if(!(error instanceof MathFailure))throw error;return {ok:true,value:{query,spatialDomain,status:'partial',points:[],diagnostics:[error.diagnostic]}};}
}
