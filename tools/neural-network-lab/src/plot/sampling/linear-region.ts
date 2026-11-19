import type {Limits,RealAst} from '../../math/contract.ts';
import {createDomainAnalysis} from './domain.ts';
import type {PlotViewport,Point} from './contract.ts';
interface Line {a:number;b:number;c:number;strict:boolean;tree:RealAst}
type Formula={line:Line}|{op:'And'|'Or';children:Formula[]};
interface Control {check:()=>void;work:()=>void;test:(p:Point)=>boolean|undefined;value:(p:Point)=>number|undefined;boundary:(p:Point)=>'strict'|'inclusive'}
/** Partition an affine boolean region into disjoint convex pieces. This
 * handles unions/holes without assuming one sign crossing on a triangle edge.
 * A source interval/error certificate guards coefficient reassociation. */
export function linearRegion(ast:RealAst,v:PlotViewport,limits:Limits,control:Control):{fills:Point[][];paths:Point[][]}|undefined{
 if(v.coordinates?.x.scale==='log'||v.coordinates?.y.scale==='log')return;
 const lines:Line[]=[],center:Point=[v.xMin/2+v.xMax/2,v.yMin/2+v.yMax/2],width=v.xMax-v.xMin,height=v.yMax-v.yMin;
 type Coeff=readonly [number,number,number];
 const coefficients=(node:RealAst):Coeff|undefined=>{
  control.check();if(typeof node==='number')return [0,0,node];if(typeof node==='string')return node==='x'?[1,0,0]:node==='y'?[0,1,0]:node==='Pi'?[0,0,Math.PI]:node==='ExponentialE'?[0,0,Math.E]:undefined;
  if(!Array.isArray(node))return [0,0,Number((node as {num:string}).num)];
  const [op,...args]=node,values=args.map(coefficients);if(values.some(value=>!value))return;const terms=values as Coeff[];
  if(op==='Delimiter'||op==='identity')return terms[0];
  if(op==='Negate')return terms[0].map(n=>-n) as unknown as Coeff;
  if(op==='Add'||op==='Subtract')return terms.slice(1).reduce<Coeff>((sum,term)=>sum.map((n,i)=>op==='Add'?n+term[i]:n-term[i]) as unknown as Coeff,terms[0]);
  if(op==='Multiply'){let factor=1,varying:Coeff|undefined;for(const term of terms){if(term[0]!==0||term[1]!==0){if(varying)return;varying=term;}else factor*=term[2];}return (varying??[0,0,1]).map(n=>n*factor) as unknown as Coeff;}
  if(op==='Divide'&&terms.length===2&&terms[1][0]===0&&terms[1][1]===0&&terms[1][2]!==0)return terms[0].map(n=>n/terms[1][2]) as unknown as Coeff;
  if(op==='Power'&&args[1]===1)return terms[0];
 };
 const compile=(node:RealAst):Formula|undefined=>{
  if(!Array.isArray(node))return;const [op,...args]=node;
  if(op==='And'||op==='Or'){const children=args.map(compile);return children.every(Boolean)?{op,children:children as Formula[]}:undefined;}
  if(!['Less','LessEqual','Greater','GreaterEqual'].includes(op)||args.length!==2)return;
  const tree:RealAst=['Subtract',...(op==='Less'||op==='LessEqual'?[args[1],args[0]]:args)],c=coefficients(tree);if(!c||!c.every(Number.isFinite))return;
  const analysis=createDomainAnalysis(tree,control.check,limits,{y:[v.yMin,v.yMax]}),x=analysis.enclose({xMin:v.xMin,xMax:v.xMax,xMinClosed:true,xMaxClosed:true}),
   y=createDomainAnalysis(tree,control.check,limits,{x:[v.xMin,v.xMax]},'y').enclose({xMin:v.yMin,xMax:v.yMax,xMinClosed:true,xMaxClosed:true}),
   at=createDomainAnalysis(tree,control.check,limits,{y:[center[1],center[1]]}).enclose({xMin:center[0],xMax:center[0],xMinClosed:true,xMaxClosed:true}),expected=c[0]*center[0]+c[1]*center[1]+c[2],
   error=Math.max(...at.range.map(n=>Math.abs(n-expected)))+Math.max(...x.slope.map(n=>Math.abs(n-c[0])))*width/2+Math.max(...y.slope.map(n=>Math.abs(n-c[1])))*height/2,
   normal=Math.hypot(c[0]*width/v.width,c[1]*height/v.height);
  if([x,y,at].some(e=>e.domain!=='valid')||!Number.isFinite(error)||error>1e-8||normal>0&&error/normal>.05||normal===0&&(at.range[0]!==at.range[1]||at.range[0]!==expected))return;
  const line={a:c[0],b:c[1],c:c[2],strict:op==='Less'||op==='Greater',tree};lines.push(line);return {line};
 };
 const formula=compile(ast);if(!formula)return;
 const scalar=(line:Line,p:Point)=>line.a*p[0]+line.b*p[1]+line.c;
 const clip=(polygon:Point[],line:Line,positive:boolean):Point[]=>{
  const out:Point[]=[];for(let i=0;i<polygon.length;i++){control.work();const a=polygon[i],b=polygon[(i+1)%polygon.length],fa=scalar(line,a)*(positive?1:-1),fb=scalar(line,b)*(positive?1:-1);if(fa>=0)out.push(a);
   if((fa<0&&fb>0)||(fa>0&&fb<0)){const denominator=fa-fb,t=Number.isFinite(denominator)?fa/denominator:(fa/2)/(fa/2-fb/2);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}
  }return out.filter((p,i)=>out.findIndex(q=>p[0]===q[0]&&p[1]===q[1])===i);
 };
 const partition=(f:Formula,polygon:Point[]):{yes:Point[][];no:Point[][]}=>{
  control.check();control.work();if('line'in f){const l=f.line;if(l.a===0&&l.b===0)return (l.strict?l.c>0:l.c>=0)?{yes:[polygon],no:[]}:{yes:[],no:[polygon]};const yes=clip(polygon,l,true),no=clip(polygon,l,false);return {yes:yes.length?[yes]:[],no:no.length?[no]:[]};}
  let pending=[polygon];const settled:Point[][]=[];
  for(const child of f.children){const next:Point[][]=[];for(const piece of pending){const result=partition(child,piece);settled.push(...(f.op==='And'?result.no:result.yes));next.push(...(f.op==='And'?result.yes:result.no));}pending=next;}
  return f.op==='And'?{yes:pending,no:settled}:{yes:settled,no:pending};
 };
 const polygons=partition(formula,[[v.xMin,v.yMin],[v.xMax,v.yMin],[v.xMax,v.yMax],[v.xMin,v.yMax]]).yes,fills:Point[][]=[],paths:Point[][]=[];
 for(const polygon of polygons){
  control.check();const area=polygon.reduce((sum,a,i)=>{const b=polygon[(i+1)%polygon.length];return sum+a[0]*b[1]-a[1]*b[0];},0);if(area!==0)fills.push([...polygon,polygon[0]]);
  for(let i=0;i<polygon.length;i++){
   const a=polygon[i],b=polygon[(i+1)%polygon.length];if(a[0]===b[0]&&a[1]===b[1])continue;const mid:Point=[a[0]/2+b[0]/2,a[1]/2+b[1]/2],residual=control.value(mid);if(residual===undefined||Math.abs(residual)>1e-8)continue;
   const active=lines.filter(l=>Math.abs(scalar(l,mid))<=1e-8);if(!active.length)continue;const line=active[0],normal=Math.hypot(line.a,line.b);if(!(normal>0))continue;
   let delta=Math.min(width,height)*1e-6;for(const l of lines){const norm=Math.hypot(l.a,l.b),distance=norm?Math.abs(scalar(l,mid))/norm:Infinity;if(distance>1e-8)delta=Math.min(delta,distance/4);}
   const left=control.test([mid[0]+line.a/normal*delta,mid[1]+line.b/normal*delta]),right=control.test([mid[0]-line.a/normal*delta,mid[1]-line.b/normal*delta]),on=control.test(mid);
   if(left===undefined||right===undefined||on===undefined)return;
   if(left!==right||on!==left)paths.push([a,b]);
  }
 }
 return {fills,paths};
}
