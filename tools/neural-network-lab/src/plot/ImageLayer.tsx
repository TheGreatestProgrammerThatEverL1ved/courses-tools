import { useLayoutEffect, useRef, useState } from 'react';
import { createResourceLeases } from '../resources/store.ts';
import type { ResourceAsset } from '../resources/store.ts';
import type { ImagePlacement } from '../resources/images.ts';
import { displayViewport, displayPoint } from './coordinates/transform.ts';
import type { PlotViewport } from './sampling/contract.ts';

export interface FramedImage {
  readonly placement: ImagePlacement;
  readonly asset: ResourceAsset;
  readonly transform: string;
}
const emptyFrames:readonly FramedImage[]=Object.freeze([]);
// SVG implementations may parse matrix() as binary32. Past this magnitude
// adjacent CSS-pixel positions can't even be distinguished in binary32.
const MAX_SCREEN_MATRIX=2**24;
function pixelDistance(distance:number,span:number,pixels:number) {
  return Math.abs(distance)<span/pixels?distance*(pixels/span):distance/span*pixels;
}
function pixelOffset(value:number,origin:number,span:number,pixels:number) {
  const distance=value-origin;
  // A distant center can still be visible if the image spans the viewport.
  if(!Number.isFinite(distance)&&Number.isFinite(value))return ((value/2-origin/2)/span)*(pixels*2);
  return pixelDistance(distance,span,pixels);
}

/** <image> uses a unit square centered at (0,0). Rotate after mapping the
 * unequal axis units to screen pixels, so the displayed angle is visual. */
export function frameImages(images:readonly ImagePlacement[]|undefined,assets:readonly ResourceAsset[],viewport?:PlotViewport){
  if(!viewport||!images?.length)return {frames:emptyFrames,projectionError:false};
  const {xMin,xMax,yMin,yMax,width,height}=displayViewport(viewport),dx=xMax-xMin,dy=yMax-yMin;
  const byId=new Map(assets.map(asset=>[asset.id,asset]));
  let projectionError=false;
  const frames=images.flatMap(placement=>{
    const asset=byId.get(placement.resourceId);
    if(!asset||placement.opacity===0)return [];
    const [x,y]=displayPoint([placement.x,placement.y],viewport);
    if(!Number.isFinite(x)||!Number.isFinite(y))return [];
    const cx=pixelOffset(x,xMin,dx,width),cy=pixelOffset(yMax,y,dy,height);
    const w=pixelDistance(placement.width,dx,width),h=pixelDistance(placement.height,dy,height);
    if(![cx,cy,w,h].every(Number.isFinite)){projectionError=true;return [];}
    if(!(w>0&&h>0))return [];
    const theta=(placement.rotation%360)*Math.PI/180,c=Math.cos(theta),s=Math.sin(theta);
    const a=c*w,b=s*w,d=c*h,e=-s*h;
    const rx=Math.abs(a)/2+Math.abs(e)/2,ry=Math.abs(b)/2+Math.abs(d)/2;
    if(cx+rx<=0||cx-rx>=width||cy+ry<=0||cy-ry>=height)return [];
    if([a,b,e,d,cx,cy].some(value=>Math.abs(value)>MAX_SCREEN_MATRIX)){projectionError=true;return [];}
    return [{placement,asset,transform:`matrix(${a} ${b} ${e} ${d} ${cx} ${cy})`}];
  });
  return {frames:frames.length?frames:emptyFrames,projectionError};
}

export function ImageLayer({images,viewport,clickIds}:{images:readonly FramedImage[];viewport?:PlotViewport;clickIds:ReadonlySet<string>}){
  const leases=useRef<ReturnType<typeof createResourceLeases>|null>(null);
  const [urls,setUrls]=useState<ReadonlyMap<string,{blob:Blob;url:string}>>(()=>new Map());
  useLayoutEffect(()=>{
    const current=createResourceLeases();leases.current=current;
    return ()=>{leases.current=null;current.dispose();};
  },[]);
  useLayoutEffect(()=>{
    const current=leases.current!;
    const assets=[...new Map(images.map(({asset})=>[asset.id,asset])).values()];
    current.retain(assets);
    const next=new Map(assets.map(asset=>[asset.id,{blob:asset.blob,url:current.acquire(asset)}]));
    setUrls(old=>old.size===next.size&&[...next].every(([id,v])=>old.get(id)?.url===v.url)?old:next);
  },[images]);
  if(!images.length||!viewport)return null;
  return <svg className="plot-image-layer" aria-hidden="true" width={viewport.width} height={viewport.height}
    style={{position:'absolute',inset:0,pointerEvents:'none'}}>
    {images.map(({placement,asset,transform})=>{
      const source=urls.get(asset.id);
      return source?.blob===asset.blob?<image key={`${placement.id}:${source.url}`} data-image-id={placement.id} href={source.url}
        pointerEvents={clickIds.has(placement.id)?'visiblePainted':undefined}
        onLoad={event=>event.currentTarget.setAttribute('data-click-image-loaded','')}
        onError={event=>event.currentTarget.removeAttribute('data-click-image-loaded')}
        x={-.5} y={-.5} width={1} height={1} preserveAspectRatio="none" transform={transform} opacity={placement.opacity}/>:null;
    })}
  </svg>;
}
