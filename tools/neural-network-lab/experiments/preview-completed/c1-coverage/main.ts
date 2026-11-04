// Necessary-condition probe only. Expanded geometry never gains accepted authority.
import {createComputationScheduler} from '../../../src/workers/scheduler.ts';
import {mountPlotBoard} from '../../../src/plot/board.ts';
import {clipSegments} from '../../../src/plot/clip.ts';
import {PLOT_LIMITS} from '../../../src/plot/sampling/contract.ts';
const scheduler=createComputationScheduler(),renderer=mountPlotBoard(document.querySelector<HTMLDivElement>('#plot')!);
const initial={xMin:-1,xMax:1,yMin:-1,yMax:1,width:800,height:400};
let source='0',version=0,generation=0,base:any,viewport=initial,pending:Promise<any>,accepted=false;
const draw=()=>{const segments=base?clipSegments(base.segments,viewport):[];renderer.render(segments,viewport,{color:'#ff0000',width:3,opacity:1,line:'solid'});return segments;};
async function request(factor:number){
 const owner=++generation,v={...viewport},s=source,spanX=v.xMax-v.xMin,spanY=v.yMax-v.yMin;
 const sampling={...v,xMin:v.xMin-spanX*(factor-1)/2,xMax:v.xMax+spanX*(factor-1)/2,yMin:v.yMin-spanY*(factor-1)/2,yMax:v.yMax+spanY*(factor-1)/2,width:v.width*factor,height:v.height*factor};
 const reply=await scheduler.submit({rows:[{id:'curve',source:s}],plot:{curves:[{id:'curve',source:s}],viewport:sampling}},{documentEpoch:1,mathRevision:version,inputRevision:0,viewportRevision:owner}).completion;
 if(owner!==generation||s!==source||reply.status!=='current')return;
 const result=reply.publication.geometry!.curves[0].result;
 if(!result.ok||'kind'in result.value)throw Error('curve missing');
 base=result.value;accepted=factor===1;
 if(base.stats.vertices>8192||JSON.stringify(reply.publication.geometry).length*2>PLOT_LIMITS.maxGeometryBytes)throw Error('budget');
 draw();document.querySelector('#status')!.textContent=accepted?'Поточний exact результат':'Visual reserve; очікує exact';
 return {stats:base.stats,bytes:JSON.stringify(reply.publication.geometry).length*2,viewport:sampling};
}
(window as any).__coverage={
 async prepare(factor:number){base=undefined;viewport=initial;source='0';return await request(factor);},
 navigate(next:typeof initial){viewport={...next};accepted=false;draw();pending=request(1);},
 source(){source='0.5';version++;generation++;base=undefined;accepted=false;draw();pending=request(1);},
 state(){return {viewport,source,accepted,segments:draw(),scheduler:scheduler.getSnapshot().phase};},
 async settle(){await pending;return this.state();},
 dispose(){generation++;scheduler.dispose();renderer.dispose();},
};
