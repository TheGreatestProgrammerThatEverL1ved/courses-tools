import type {CalculatorDocument,CalculatorAst,EvaluatedRow} from '../calculator/dependencies.ts';
import type {LabDocument,DocumentCommand,DocumentStore} from '../state/index.ts';
import {scalarLiteral,scalarSource} from '../calculator/scalar-literal.ts';
import {definitionEqual} from '../calculator/syntax/conditions.ts';
import {anchorToPoint,pointToAnchor} from './coordinates/transform.ts';
import type {PlotViewport,Point} from './sampling/contract.ts';
export interface PointDragPlan {
 readonly label:string;readonly basis:string;readonly id:string;readonly source:string;readonly coordinates:Point;readonly axes:readonly (0|1)[];
 readonly targets:readonly {readonly axis:0|1;readonly id:string;readonly min?:number;readonly max?:number}[];
 readonly literal?:{readonly prefix:string;readonly coordinates:readonly [string,string];readonly axes:readonly (0|1)[]};readonly dependencies:readonly string[];
}
export const pointDragBasis=(document:LabDocument,ids:readonly string[])=>JSON.stringify([document.viewport,document.items.filter(i=>ids.includes(i.id))]);
const literal=(node:CalculatorAst):boolean=>Array.isArray(node)?(node[0]==='Negate'||node[0]==='Delimiter')&&node.length===2&&literal(node[1] as CalculatorAst):typeof node==='number'||!!node&&typeof node==='object'&&!Array.isArray(node)&&typeof (node as {num?:unknown}).num==='string';
function coordinateSources(row:EvaluatedRow):{prefix:string;coordinates:readonly [string,string]}|undefined {
 const equal=row.kind==='variable'?definitionEqual(row.source):-1,prefix=equal<0?'':row.source.slice(0,equal+1);
 let body=row.source.slice(equal+1).replace(/\\(?:left|right)\s*/g,'').trim();
 while(body.startsWith('{')&&body.endsWith('}'))body=body.slice(1,-1).trim();
 if(!body.startsWith('(')||!body.endsWith(')'))return;
 let depth=0,comma=-1;
 for(let i=0;i<body.length;i++){
  if(body[i]==='\\'){const command=/^\\[A-Za-z]+|^\\./.exec(body.slice(i));if(command){i+=command[0].length-1;continue;}}
  if('([{'.includes(body[i]))depth++;else if(')]}'.includes(body[i]))depth--;else if(body[i]===','&&depth===1){if(comma>=0)return;comma=i;}
  if(depth===0&&i<body.length-1)return;
 }
 return comma>0?{prefix,coordinates:[body.slice(1,comma),body.slice(comma+1,-1)]}:undefined;
}
/** Classification consumes the accepted Worker AST; no mathematical evaluation
 * or inverse solver is installed on the main thread. Direct source coordinates
 * and literal shared variables have an explicit inverse; computed points do not. */
export function pointDragPlan(row:EvaluatedRow,calculation:CalculatorDocument,document:LabDocument):PointDragPlan|undefined {
 if(!row.result.ok||row.result.value.kind!=='point'||!Array.isArray(row.ast)||row.ast[0]!=='Point')return;
 const item=document.items.find(i=>i.id===row.id);if(item?.kind!=='math'||item.binding||item.source!==row.source)return;
 const [,x,y]=row.ast,base={label:`рядка ${document.items.filter(i=>i.kind==='math').findIndex(i=>i.id===row.id)+1}`,id:row.id,source:row.source,coordinates:row.result.value.coordinates};
 const coordinateSource=coordinateSources(row),literalAxes=coordinateSource?([0,1] as const).filter(axis=>literal(axis===0?x:y)):[];
 const targets:PointDragPlan['targets'][number][]=[],seen=new Set<string>();
 for(const [axis,node] of [[0,x],[1,y]] as const){
  if(literalAxes.includes(axis)){targets.push({axis,id:row.id});seen.add(row.id);continue;}
  if(typeof node!=='string')continue;
  const candidates=calculation.rows.filter(r=>r.symbol===node&&r.kind==='variable'&&r.result.ok&&r.result.value.kind==='scalar');
  if(candidates.length!==1)continue;
  const variable=candidates[0],item=document.items.find(i=>i.id===variable.id);
  if(item?.kind!=='math'||item.binding||item.source!==variable.source||!scalarLiteral(item.source)||seen.has(item.id))continue;
  const bounds=item.sliderBounds?variable.sliderResult?.ok?variable.sliderResult.value:undefined:item.slider;
  if(item.sliderBounds&&!bounds)continue;
  targets.push({axis,id:item.id,...(bounds?{min:bounds.min,max:bounds.max}:{})});seen.add(item.id);
 }
 if(!targets.length)return;
 const dependencies=new Set<string>(),pending=[row.id,...targets.flatMap(t=>calculation.rows.find(r=>r.id===t.id)?.sliderDependencies??[])],byId=new Map(calculation.rows.map(r=>[r.id,r]));
 while(pending.length){const id=pending.pop()!;if(dependencies.has(id))continue;dependencies.add(id);pending.push(...(byId.get(id)?.dependencies??[]));}
 const all=[...dependencies,...seen];
 if(all.some(id=>{const item=document.items.find(i=>i.id===id),r=byId.get(id);return item?.kind!=='math'||!r||r.source!==item.source||JSON.stringify([r.sliderBounds,r.parameterBounds,r.legacySyntax,r.shuffleOrders,r.connectPoints])!==JSON.stringify([item.sliderBounds,item.parameterBounds,item.legacySyntax,item.shuffleOrders,item.connectPoints]);}))return;
 return {basis:pointDragBasis(document,all),...base,axes:targets.map(t=>t.axis),targets,...(coordinateSource&&literalAxes.length?{literal:{...coordinateSource,axes:literalAxes}}:{}),dependencies:[...dependencies].filter(id=>!seen.has(id)).sort()};
}
export function pointDragCommands(plan:PointDragPlan,point:Point,document:LabDocument):DocumentCommand {
 if(!point.every(Number.isFinite))throw Error('Недостатня точність зворотного перетворення точки.');
 const commands:DocumentCommand[]=[];
 if(plan.literal){
  const coordinates=[...plan.literal.coordinates];for(const axis of plan.literal.axes)coordinates[axis]=scalarSource('a',point[axis]).slice(2);
  commands.push({type:'update-item',id:plan.id,patch:{source:plan.literal.axes.every(axis=>point[axis]===plan.coordinates[axis])?plan.source:plan.literal.prefix+`(${coordinates.join(',')})`}});
 }

 return {type:'batch',commands:[...commands,...plan.targets.filter(target=>target.id!==plan.id).map(target=>{
  const value=point[target.axis];if(target.min!==undefined&&value<target.min||target.max!==undefined&&value>target.max)throw Error('Координата поза поточними межами спільної змінної.');
  const item=document.items.find(i=>i.id===target.id);if(item?.kind!=='math'||!scalarLiteral(item.source))throw Error('Джерело точки змінено.');
  return {type:'set-item-value' as const,id:target.id,value};
 })]};
}
export function pointFromScreen(viewport:PlotViewport,x:number,y:number):Point {
 const point=anchorToPoint({u:x/viewport.width,v:1-y/viewport.height},viewport);
 if(!point.every(Number.isFinite))throw Error('Координата поза скінченним числовим діапазоном.');
 const anchor=pointToAnchor(point,viewport),error=Math.max(Math.abs(anchor.u*viewport.width-x),Math.abs((1-anchor.v)*viewport.height-y));
 if(error>1/64)throw Error('Недостатня точність зворотного перетворення точки.');return point;
}
/** Owns one math/history transaction independently of the navigation lock. */
export function createPointDrag(store:DocumentStore,plan:PointDragPlan,cleanup:()=>void=()=>{}){
 if(plan.basis!==pointDragBasis(store.getSnapshot().document,[...plan.dependencies,...plan.targets.map(t=>t.id)]))throw Error('Точка оновлюється; дочекайтеся актуального кадру.');
 const start=store.getSnapshot(),ids=[...new Set(plan.targets.map(t=>t.id))];let token:object|undefined,live=false,closed=false;
 const signature=()=>JSON.stringify([store.getSnapshot().document.viewport,store.getSnapshot().document.items.filter(i=>plan.dependencies.includes(i.id)),
  store.getSnapshot().document.items.filter(i=>ids.includes(i.id)).map(i=>i.kind==='math'?[i.id,i.slider,i.sliderBounds,i.shuffleOrders,i.connectPoints]:[i.id])]);
 const initial=signature();
 const owned=()=>live&&!closed&&token===store.getTransactionToken()&&store.getSnapshot().versions.documentEpoch===start.versions.documentEpoch;
 function finish(commit:boolean){
  if(closed)return;closed=true;const wasOwned=ownedBeforeClose();live=false;off();cleanup();
  const close=()=>{if(wasOwned&&token===store.getTransactionToken()&&store.getSnapshot().versions.documentEpoch===start.versions.documentEpoch){if(commit)store.commitTransaction();else store.cancelTransaction();}};
  if(store.isNotifying())queueMicrotask(close);else close();
 }
 function ownedBeforeClose(){return live&&token===store.getTransactionToken()&&store.getSnapshot().versions.documentEpoch===start.versions.documentEpoch;}
 const off=store.subscribe(()=>{if(live&&(!owned()||signature()!==initial))finish(false);});
 try{store.beginTransaction(ids);token=store.getTransactionToken()??undefined;live=!!token;}catch(error){off();closed=true;throw error;}
 return {owned,update(point:Point){if(!owned())return false;const command:DocumentCommand=plan.axes.every(axis=>point[axis]===plan.coordinates[axis])?{type:'batch',commands:ids.map(id=>{const item=start.document.items.find(i=>i.id===id)!;return {type:'update-item' as const,id,patch:{source:item.kind==='math'?item.source:''}};})}:pointDragCommands(plan,point,store.getSnapshot().document);store.updateTransaction(command);return owned();},finish:()=>finish(true),cancel:()=>finish(false)};
}
