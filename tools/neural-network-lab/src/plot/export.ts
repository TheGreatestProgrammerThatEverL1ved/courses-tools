import { browserDownload } from '../persistence/controller.ts';
import { FILE_LIMITS } from '../persistence/schema.ts';
import { toBase64 } from '../resources/bytes.ts';
import { isImageMediaType } from '../resources/images.ts';
import type { ResourceAsset } from '../resources/store.ts';
import type { FramedImage } from './ImageLayer.tsx';
import type { PlotDisplay } from './session.ts';

const ns='http://www.w3.org/2000/svg';
const maxSide=4096,maxPixels=16_000_000,maxNodes=32_768,maxText=16*1024*1024;
export type GraphFormat='svg'|'png';
interface GraphCapture {
  readonly width:number;
  readonly height:number;
  readonly markup:string;
  readonly assets:readonly ResourceAsset[];
}

const element=(tag:string,attrs:Record<string,string|number>={})=>{
  const el=document.createElementNS(ns,tag);
  for(const [key,value] of Object.entries(attrs))el.setAttribute(key,String(value));
  return el;
};
const xmlText=(s:string)=>s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff\uD800-\uDFFF]/gu,'�');
const geometryAttrs:Readonly<Record<string,string>>={
  path:'d',line:'x1 y1 x2 y2',rect:'x y width height rx ry',ellipse:'cx cy rx ry',circle:'cx cy r',
  polygon:'points',polyline:'points',text:'x y dx dy rotate',tspan:'x y dx dy rotate',
  g:'',marker:'viewBox refX refY markerWidth markerHeight markerUnits orient preserveAspectRatio',
};
const paintProps=['fill','fill-opacity','fill-rule','stroke','stroke-width','stroke-opacity','stroke-dasharray','stroke-dashoffset',
  'stroke-linecap','stroke-linejoin','stroke-miterlimit','paint-order','vector-effect'] as const;
const textProps=['font-size','font-weight','font-style','font-family','text-anchor','dominant-baseline','alignment-baseline','direction'] as const;
// Values here are read from the browser's computed CSS, never an author string.
// Only CSS served as attributes is accepted: no URL, var(), context, or style rules.
const safeStyle=(s:string)=>!!s&&/^[\w .,#%'",()+\-\/]+$/u.test(s)&&!/(?:url\s*\(|var\s*\(|context-)/i.test(s);

function drawSvg(source:SVGSVGElement,defs:Element,limit:()=>void){
  const markerIds=new Map<Element,string>();
  function marker(value:string) {
    const id=/^url\(["']?[^"')]*#([^"')]+)["']?\)$/.exec(value)?.[1];
    const original=id&&source.ownerDocument.getElementById(id);
    if(!original||!source.contains(original)||original.namespaceURI!==ns||original.localName!=='marker')return;
    const existing=markerIds.get(original);if(existing)return existing;
    const next=`marker-${defs.childElementCount}`;
    markerIds.set(original,next);
    const copied=copy(original,true);
    if(!copied){markerIds.delete(original);return;}
    copied.setAttribute('id',next);defs.append(copied);
    return next;
  }
  function copy(node:Element,inMarker=false):Element|undefined {
    const tag=node.localName;
    if(node.namespaceURI!==ns||!Object.hasOwn(geometryAttrs,tag)||(tag==='marker'&&!inMarker))return;
    const css=getComputedStyle(node);
    if(css.display==='none'||css.visibility==='hidden'||css.opacity==='0')return;
    limit();
    const out=element(tag);
    for(const key of geometryAttrs[tag].split(' ').filter(Boolean)){
      const value=node.getAttribute(key);
      // No hrefs, event attributes, styles, IDs or untrusted elements copied.
      if(value!==null&&/^[\w.,+%\s-]*$/u.test(value))out.setAttribute(key,value);
    }
    if(css.transform!=='none'&&/^matrix\([0-9eE.,+\s-]+\)$/.test(css.transform))out.setAttribute('transform',css.transform);
    if(css.opacity!=='1'&&safeStyle(css.opacity))out.setAttribute('opacity',css.opacity);
    const isText=tag==='text'||tag==='tspan';
    if(tag!=='g'&&tag!=='marker'){
      for(const key of isText?[...paintProps,...textProps]:paintProps){
        const value=css.getPropertyValue(key);
        if(safeStyle(value))out.setAttribute(key,value);
      }
      if(!inMarker)for(const key of ['marker-start','marker-mid','marker-end']){
        const id=marker(css.getPropertyValue(key));if(id)out.setAttribute(key,`url(#${id})`);
      }
    }
    for(const child of node.childNodes){
      if(child instanceof Element){const item=copy(child,inMarker);if(item)out.append(item);}
      else if(isText&&child.nodeType===Node.TEXT_NODE)out.append(xmlText(child.textContent??''));
    }
    return out.childNodes.length||tag!=='g'?out:undefined;
  }
  const group=element('g');
  for(const child of source.children){const item=copy(child);if(item)group.append(item);}
  return group;
}

/** Rebuild the controlled literal label as SVG text. Range captures actual
 * wrapping before any await; foreignObject cannot be safely rasterized. */
function labelSvg(label:HTMLElement,surface:DOMRect,measure:CanvasRenderingContext2D,limit:()=>void){
  const rect=label.getBoundingClientRect(),css=getComputedStyle(label);
  if(!rect.width||!rect.height||css.display==='none'||css.visibility==='hidden')return;
  const child=label.firstChild;
  if(!child||child.nodeType!==Node.TEXT_NODE)return;
  const source=child.textContent??'',range=document.createRange(),lines=new Map<number,{start:number;end:number;left:number;right:number}>();
  for(let start=0;start<source.length;){
    const end=start+((source.codePointAt(start)??0)>0xffff?2:1);
    range.setStart(child,start);range.setEnd(child,end);
    const r=range.getBoundingClientRect();
    if(r.width){
      const prior=lines.get(r.top);
      if(prior){prior.end=end;prior.left=Math.min(prior.left,r.left);prior.right=Math.max(prior.right,r.right);}
      else lines.set(r.top,{start,end,left:r.left,right:r.right});
    }
    start=end;
  }
  limit();
  const x=rect.left-surface.left,y=rect.top-surface.top;
  const box=element('svg',{x,y,width:rect.width,height:rect.height,overflow:'hidden'});
  if(safeStyle(css.backgroundColor))box.append(element('rect',{width:rect.width,height:rect.height,rx:parseFloat(css.borderTopLeftRadius)||0,fill:css.backgroundColor}));
  measure.font=`${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
  const ascent=measure.measureText('M').fontBoundingBoxAscent;
  for(const [top,line] of lines){
    if(top>=rect.bottom)continue;
    limit();
    const text=element('text',{'xml:space':'preserve',x:line.left-rect.left,y:top-rect.top+ascent,'unicode-bidi':'plaintext'});
    for(const key of ['font-size','font-weight','font-style','font-family']){
      const value=css.getPropertyValue(key);if(safeStyle(value))text.setAttribute(key,value);
    }
    if(safeStyle(css.color))text.setAttribute('fill',css.color);
    // textLength uses the captured visual width rather than viewer font metrics.
    text.setAttribute('textLength',String(line.right-line.left));
    text.setAttribute('lengthAdjust','spacingAndGlyphs');
    text.textContent=xmlText(source.slice(line.start,line.end));
    box.append(text);
  }
  return box;
}

export function canCaptureGraph(display:PlotDisplay|undefined,extent:{width:number;height:number}):boolean {
  const {width,height}=extent,viewport=display?.viewport;
  return !!viewport&&display.phase!=='waiting'&&display.analysisPhase!=='waiting'&&!display.preview&&!display.plots?.some(p=>p.preview||p.phase==='waiting')&&
    Number.isInteger(width)&&Number.isInteger(height)&&width>0&&height>0&&width<=maxSide&&height<=maxSide&&width*height<=maxPixels&&
    width===viewport.width&&height===viewport.height;
}

/** Only the synchronously committed, caller-fenced graph is read. Geometry,
 * pixels-to-world positioning, labels, theme and immutable Blob handles are
 * captured now; finishGraph never consults the board or store. */
export function captureGraph(surface:HTMLDivElement,display:PlotDisplay,images:readonly FramedImage[]):GraphCapture {
  const rect=surface.getBoundingClientRect(),width=Math.floor(rect.width),height=Math.floor(rect.height);
  if(!canCaptureGraph(display,{width,height}))throw Error('Графік оновлюється або перевищує допустимий розмір експорту.');
  if(!surface.querySelector('.plot-renderer > svg'))throw Error('Координатну площину ще не побудовано.');
  let nodes=0,bytes=0;
  const limit=()=>{if(++nodes>maxNodes)throw Error('Графік завеликий для експорту.');};
  const root=element('svg',{width,height,viewBox:`0 0 ${width} ${height}`,overflow:'hidden'});
  const defs=element('defs'),background=getComputedStyle(surface.closest('.panel')??surface).backgroundColor;
  root.append(defs,element('rect',{width,height,fill:safeStyle(background)?background:'white'}));
  const sources=new Map<string,number>(),assets:ResourceAsset[]=[];
  for(const {asset,placement,transform} of images){
    limit();
    let index=sources.get(asset.id);
    if(index===undefined){
      if(!isImageMediaType(asset.mediaType)||asset.blob.type!==asset.mediaType||asset.byteLength!==asset.blob.size)throw Error('Некоректний ресурс зображення.');
      bytes+=asset.byteLength;if(bytes>FILE_LIMITS.maxTotalResourceBytes)throw Error('Зображення перевищують бюджет експорту.');
      index=assets.length;sources.set(asset.id,index);assets.push(asset);
    }
    root.append(element('use',{href:`#raster-${index}`,transform,opacity:placement.opacity}));
  }
  for(const svg of surface.querySelectorAll<SVGSVGElement>('.plot-renderer > svg, .plane-grid')){
    root.append(drawSvg(svg,defs,limit));
  }
  const labels=surface.querySelectorAll<HTMLElement>('.plot-item-labels > .plot-point-label, .plot-item-labels > .plot-curve-label');
  const measure=labels.length?document.createElement('canvas').getContext('2d'):null;
  if(labels.length&&!measure)throw Error('Не вдалося виміряти підписи графіка.');
  for(const label of labels){const shape=labelSvg(label,rect,measure!,limit);if(shape)root.append(shape);}
  // This fixed node is a split point for appending large encoded raster parts.
  defs.prepend(element('g',{id:'raster-resources'}));
  const markup=new XMLSerializer().serializeToString(root);
  if(markup.length>maxText)throw Error('Геометрія графіка перевищує бюджет експорту.');
  return Object.freeze({width,height,markup,assets:Object.freeze(assets)});
}

export async function finishGraph(frame:GraphCapture,format:GraphFormat,signal:AbortSignal):Promise<Blob>{
  const check=()=>signal.throwIfAborted();
  check();
  const slot='<g id="raster-resources"/>',where=frame.markup.indexOf(slot);
  if(where<0)throw Error('Не вдалося підготувати SVG графіка.');
  const parts:BlobPart[]=[frame.markup.slice(0,where)];
  for(const [index,asset] of frame.assets.entries()){
    const bytes=new Uint8Array(await asset.blob.arrayBuffer());check();
    parts.push(`<image id="raster-${index}" x="-.5" y="-.5" width="1" height="1" preserveAspectRatio="none" href="data:${asset.mediaType};base64,`,
      toBase64(bytes),'"/>');
  }
  parts.push(frame.markup.slice(where+slot.length));
  const svg=new Blob(parts,{type:'image/svg+xml'});
  if(format==='svg')return svg;
  const url=URL.createObjectURL(svg),image=new Image();
  const canvas=document.createElement('canvas');
  let released=false;
  const release=()=>{if(!released){released=true;image.removeAttribute('src');URL.revokeObjectURL(url);canvas.width=canvas.height=0;}};
  signal.addEventListener('abort',release,{once:true});
  try{
    image.src=url;await image.decode();check();
    canvas.width=frame.width;canvas.height=frame.height;
    const context=canvas.getContext('2d');
    if(!context)throw Error('Не вдалося підготувати PNG графіка.');
    context.drawImage(image,0,0);
    const result=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>{
      if(blob?.type==='image/png')resolve(blob);else reject(Error('Не вдалося закодувати PNG графіка.'));
    },'image/png'));
    check();return result;
  }finally{signal.removeEventListener('abort',release);release();}
}

export async function downloadGraph(frame:GraphCapture,format:GraphFormat,signal:AbortSignal,stale:()=>boolean):Promise<void> {
  const file=await finishGraph(frame,format,signal);
  if(!signal.aborted&&!stale())browserDownload(file,`graph.${format}`);
}
