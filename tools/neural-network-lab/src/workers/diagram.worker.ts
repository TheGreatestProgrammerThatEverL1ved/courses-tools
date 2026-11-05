/// <reference lib="webworker" />
import {copyNetwork} from '../network/model.ts';
import {diagramEdges,diagramExtent,diagramRasterExtent} from '../network/diagram-layout.ts';
declare const self:DedicatedWorkerGlobalScope;
self.onmessage=async({data})=>{
 const {id,model,color,background}=data;
 try{
  const n=copyNetwork(model),extent=diagramExtent(n),raster=diagramRasterExtent(extent.width,extent.height),edges=diagramEdges(n);
  const canvas=new OffscreenCanvas(raster.width,raster.height),ctx=canvas.getContext('2d');if(!ctx)throw Error('Не вдалося підготувати схему.');
  ctx.scale(raster.scaleX,raster.scaleY);ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=1;ctx.beginPath();
  for(const e of edges){ctx.moveTo(e.x1,e.y1);ctx.lineTo(e.x2,e.y2);}ctx.stroke();ctx.beginPath();
  for(const e of edges){const angle=Math.atan2(e.y2-e.y1,e.x2-e.x1),c=Math.cos(angle),s=Math.sin(angle);ctx.moveTo(e.x2,e.y2);ctx.lineTo(e.x2-6*c+3*s,e.y2-6*s-3*c);ctx.lineTo(e.x2-6*c-3*s,e.y2-6*s+3*c);ctx.closePath();}ctx.fill();
  ctx.font='12px system-ui';ctx.textAlign='center';ctx.lineJoin='round';ctx.lineWidth=3;
  for(const e of edges){const text=(e.value>=0?'+':'')+Number(e.value.toPrecision(6)),x=e.x1*.6+e.x2*.4-4.2,y=e.y1*.6+e.y2*.4-5;ctx.strokeStyle=background;ctx.strokeText(text,x,y);ctx.fillText(text,x,y);}
  const blob=await canvas.convertToBlob({type:'image/png'});
  self.postMessage({id,blob,edges,width:extent.width,height:extent.height,pixels:raster.width*raster.height});
 }catch(error){self.postMessage({id,error:(error as Error).message});}
};
export {};
