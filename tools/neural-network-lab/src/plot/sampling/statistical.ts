import type {StatisticPlot} from '../statistics.ts';
import type {PlotViewport,Point,SampledCurve} from './contract.ts';
import type {SamplingMeter} from './explicit.ts';
import type {Result} from '../../math/contract.ts';
import {clipChord} from '../clip.ts';

/** All bin/stack/quartile work came from the analysis publication. This
 * adapter only clips finite world geometry to the current accepted view. */
export function sampleStatisticPlot(plot:StatisticPlot,v:PlotViewport,meter:SamplingMeter,cancelled:()=>boolean):Result<SampledCurve>{
  const start=performance.now(),hist=plot.name==='histogram',dots=plot.name==='dotplot';
  const segments:Point[][]=[],boundarySegments:Point[][]=[],markers:NonNullable<SampledCurve['markers']>[number][]=[];
  const elementKeys:string[]=[];
  let evaluations=0,vertices=0;
  const check=()=>{
    if(cancelled())return false;
    return performance.now()-meter.start<meter.limits.maxTimeMs&&meter.evaluations+evaluations<meter.limits.maxEvaluations;
  };
  const budget=():Result<never>=>({ok:false,diagnostic:{code:'operation-budget',message:'Вичерпано бюджет статистичної побудови.'}});
  const domain=(p:{x:number;y:number})=>!(v.coordinates?.x.scale==='log'&&p.x<=0||v.coordinates?.y.scale==='log'&&p.y<=0);
  const invalid=():Result<never>=>({ok:false,diagnostic:{code:'domain-error',reason:'statistics-log-axis',message:'Статистична побудова має недодатні координати на логарифмічній осі.'}});
  for(const path of plot.paths){
    if(!check())return budget();evaluations++;
    if(!path.points.every(domain))return invalid();
    const raw=path.points.map(p=>[p.x,p.y] as Point);
    const edgeCount=raw.length-(path.closed?0:1);
    for(let i=0;i<edgeCount;i++){
      const s=clipChord(raw[i],raw[(i+1)%raw.length],v);
      if(s&&(s[0][0]!==s[1][0]||s[0][1]!==s[1][1])){
        (hist?boundarySegments:segments).push([...s]);vertices+=2;
      }
    }
    if(hist){
      const x0=Math.max(v.xMin,Math.min(...raw.map(p=>p[0]))),x1=Math.min(v.xMax,Math.max(...raw.map(p=>p[0])));
      const y0=Math.max(v.yMin,Math.min(...raw.map(p=>p[1]))),y1=Math.min(v.yMax,Math.max(...raw.map(p=>p[1])));
      if(x0<x1&&y0<y1){segments.push([[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]]);vertices+=5;}
    }
    if(meter.vertices+vertices>meter.limits.maxVertices)return budget();
  }
  for(const [i,p] of plot.points.entries()){
    if(!check())return budget();evaluations++;
    if(!domain(p))return invalid();
    const coordinates:Point=[p.x,p.y],key=`stat-point-${i}`;
    if(dots){segments.push([coordinates]);elementKeys.push(key);}
    else markers.push({key,coordinates,closed:true});
    vertices++;if(meter.vertices+vertices>meter.limits.maxVertices)return budget();
  }
  meter.evaluations+=evaluations;meter.vertices+=vertices;
  return {ok:true,value:{statistic:plot.name,topology:hist?'region':dots?'points':'path',
    ...(hist?{boundary:'inclusive' as const,boundarySegments}:dots?{elementKeys}:markers.length?{markers}:{}),
    status:'sampled',segments,gaps:[],diagnostics:[],stats:{evaluations,vertices,depth:0,yields:0,elapsedMs:performance.now()-start},tolerancePx:.5}};
}
