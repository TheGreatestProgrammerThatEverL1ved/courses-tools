import type { Action, ClickSource } from '../interaction/model.ts';
import { plotItems } from '../calculator/tables/projection.ts';
import type { LabDocument } from '../state/document.ts';
import type { PlotDisplay } from './session.ts';

export type PlotActionRequest = Readonly<{actionId:string;source:ClickSource;document:LabDocument;display:PlotDisplay}>;
export type RunPlotAction = (request:PlotActionRequest)=>void;

export function visibleClickSource(source:ClickSource,document:LabDocument,display:PlotDisplay):boolean {
  if(source.kind==='image')return !!document.images?.some(image=>image.id===source.id&&image.opacity>0);
  const item=plotItems(document.items).find(item=>item.id===source.id);
  // Internal renderer slots (e.g. a linked curve's current-input marker) are
  // not independently bindable and must not revive a dangling reference.
  if(!item?.visible)return false;
  const plot=display.plots?.find(p=>p.id===source.id&&p.source===item.source);
  if(!plot?.visible||plot.phase==='waiting'||plot.preview)return false;
  if(plot.point)return plot.pointVisible!==false&&plot.pointStyle.opacity>0;
  if(!plot.curve)return false;
  const points=plot.curve.topology==='points';
  const pointPaint=points&&plot.pointVisible!==false&&plot.pointStyle.opacity>0;
  const linePaint=(!points||!!plot.curve.connectionSegments?.length)&&plot.curveVisible!==false&&plot.style.opacity>0;
  // Per-element styles can override the root for lists/families. Their
  // individual DOM nodes are checked separately by the hit test.
  return pointPaint||linePaint||!!plot.elementStyles||!!plot.markerStyles;
}

// Hit the actual clipped SVG, not a curve's bounding box or the point's
// larger drag handle. The first visible bound shape in paint order wins.
export function hitClickAction(host:HTMLElement,x:number,y:number,actions:readonly Action[],document:LabDocument,display:PlotDisplay):Action|undefined {
  const nodes=host.ownerDocument.elementsFromPoint(x,y);
  if(!nodes.length||!host.contains(nodes[0])||
     nodes[0].closest('button:not(.plot-point-handle), input, select, textarea, a, [contenteditable], math-field'))return;
  for(const node of nodes){
    if(!host.contains(node))continue;
    const image=node.matches('.plot-image-layer > image[data-click-image-loaded]');
    const id=image?node.getAttribute('data-image-id'):node.closest('.plot-renderer')?node.getAttribute('data-item-id'):null;
    if(id===null)continue;
    const action=actions.find(a=>a.clickSource?.id===id&&a.clickSource.kind===(image?'image':'plot'));
    if(!action?.clickSource||!visibleClickSource(action.clickSource,document,display))continue;
    const css=getComputedStyle(node);
    if(css.visibility!=='visible'||css.display==='none'||Number(css.opacity)===0)continue;
    if(!image){
      // Native SVG hits can include zero-alpha paint or the interior of a
      // filled region. Only its painted outline is a curve target.
      if(css.stroke==='none'||Number(css.strokeOpacity)===0||parseFloat(css.strokeWidth)===0)continue;
      if(node instanceof SVGGeometryElement&&css.fill!=='none'&&
         (node instanceof SVGPathElement||Number(css.fillOpacity)===0)){
        const matrix=node.getScreenCTM();
        if(!matrix||!node.isPointInStroke(new DOMPoint(x,y).matrixTransform(matrix.inverse())))continue;
      }
    }
    return action;
  }
}

/** Observe, but never take pointer capture or prevent default. Pan and point
 * drag retain their pointer ownership. Native click follows their pointerup
 * handlers; the saved press rejects drags even if the browser emits a click. */
export function mountPlotClicks(host:HTMLElement,read:(x:number,y:number)=>PlotActionRequest|undefined,run:RunPlotAction){
  type Press={id:number;x:number;y:number;rect:DOMRect;target:PlotActionRequest;released:boolean};
  const doc=host.ownerDocument,win=doc.defaultView!;
  const contacts=new Set<number>();
  let press:Press|undefined;
  const cancel=()=>{press=undefined;};
  function observeDown(event:PointerEvent){
    cancel();
    if(event.isTrusted&&event.pointerType!=='mouse')contacts.add(event.pointerId);
  }
  function abandon(){cancel();contacts.clear();}
  const moved=(event:MouseEvent,p:Press)=>event.clientX!==p.x||event.clientY!==p.y;
  function down(event:PointerEvent){
    if(contacts.size||!event.isTrusted||event.pointerType!=='mouse'||!event.isPrimary||event.button!==0||event.buttons!==1)return;
    const {clientX:x,clientY:y}=event,target=read(x,y);
    if(target)press={id:event.pointerId,x,y,rect:host.getBoundingClientRect(),target,released:false};
  }
  function move(event:PointerEvent){
    if(press?.id===event.pointerId&&!press.released&&(event.buttons!==1||moved(event,press)))cancel();
  }
  function up(event:PointerEvent){
    if(event.isTrusted)contacts.delete(event.pointerId);
    const start=press;
    if(!start||start.id!==event.pointerId||start.released)return;
    if(!event.isTrusted||event.pointerType!=='mouse'||event.button!==0||event.buttons!==0||moved(event,start)){cancel();return;}
    start.released=true;
  }
  function click(event:MouseEvent){
    const start=press;cancel();
    // Browser click coordinates can be rounded relative to pointer events.
    if(!start?.released||!event.isTrusted||event.detail<1||event.button!==0||
      ('pointerType' in event&&event.pointerType!=='mouse'))return;
    const r=host.getBoundingClientRect();
    if(r.left!==start.rect.left||r.top!==start.rect.top||r.width!==start.rect.width||r.height!==start.rect.height)return;
    const current=read(start.x,start.y);
    if(current?.actionId===start.target.actionId&&current.document===start.target.document&&
      current.display.calculation===start.target.display.calculation&&current.display.calculationVersions===start.target.display.calculationVersions)
      run(current);
  }
  function lost(event:PointerEvent){if(press?.id===event.pointerId&&!press.released)cancel();}
  function pointerCancel(event:PointerEvent){
    if(event.isTrusted)contacts.delete(event.pointerId);
    if(press?.id===event.pointerId)cancel();
  }
  function key(event:KeyboardEvent){if(event.key==='Escape')cancel();}
  function blur(event:FocusEvent){if(event.target===win)abandon();}
  function hidden(){if(doc.hidden)abandon();}
  const listeners=[
    [win,'pointerdown',observeDown],[host,'pointerdown',down],[win,'pointermove',move],[win,'pointerup',up],
    [win,'pointercancel',pointerCancel],[host,'lostpointercapture',lost],[host,'click',click],[win,'keydown',key],
    [win,'wheel',cancel],[win,'blur',blur],[doc,'visibilitychange',hidden],
  ] as const;
  for(const [node,event,listener] of listeners)node.addEventListener(event,listener as EventListener,{capture:true,passive:true});
  return {cancel,dispose(){
    abandon();
    for(const [node,event,listener] of listeners)node.removeEventListener(event,listener as EventListener,true);
  }};
}
