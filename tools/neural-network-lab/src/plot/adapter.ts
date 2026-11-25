import { connectPaths } from './coordinates/connect-paths.ts';
import { displayViewport, displayPoint } from './coordinates/transform.ts';
import type { PlotViewport, Point } from './sampling/contract.ts';
import type { NumericPoint } from '../math/contract.ts';
import { copyCurveStyle, curveAttributes, defaultCurveStyle, sameCurveStyle } from './styles.ts';
import { copyPointStyle, defaultPointStyle, pointAttributes, samePointStyle } from './styles.ts';
import type { PointStyle } from './styles.ts';
import type { CurveStyle } from './styles.ts';
import type {ResolvedPresentation} from './presentation/resolve.ts';
import type {SampledCurve} from './sampling/contract.ts';
export interface RendererPresentation {readonly curveVisible?:boolean;readonly pointVisible?:boolean;readonly elementStyles?:readonly ResolvedPresentation[];readonly markerStyles?:readonly ResolvedPresentation[]}

export interface NumericObject { readonly rendNode?: Element; setAttribute(attributes: Record<string, unknown>): unknown }

export interface NumericBoard<T = unknown> {
  create(kind: 'curve' | 'point', parents: [number[], number[]] | [number, number], attributes: Record<string, unknown>): T;
  removeObject(object: T): unknown;
  suspendUpdate(): unknown;
  unsuspendUpdate(): unknown;
  resizeContainer(width: number, height: number, keepCss: boolean): unknown;
  setBoundingBox(box: [number, number, number, number], keepAspect: boolean): unknown;
}

/** Only trusted numerical geometry (accepted or a clipped visual preview)
 * crosses this boundary. Copies isolate immutable data from JSXGraph arrays. */
export function numericSegments(segments: readonly (readonly Point[])[], unordered=false): [number[], number[]][] {
  return segments.map(segment => {
    if (segment.length < 2 || segment.some(([x, y], i) => !Number.isFinite(x) || !Number.isFinite(y)
      || (!unordered && i > 0 && x <= segment[i - 1][0]))) throw new RangeError('Некоректний числовий сегмент.');
    return [segment.map(p => p[0]), segment.map(p => p[1])];
  });
}

export function createNumericRenderer<T extends NumericObject>(board: NumericBoard<T>, free: () => void, itemId?:string) {
  let objects: T[] = [], disposed = false;
  let currentGeometry: readonly (readonly Point[])[] | NumericPoint | undefined, currentViewport: PlotViewport | undefined;
  let currentStyle = defaultCurveStyle, currentPointStyle = defaultPointStyle;
  let hadPresentation=false;let currentVisible = true;let currentTopology:string|undefined,currentBoundary:string|undefined;
  function clear() { for (const object of objects) board.removeObject(object); objects = []; }
  return {
    render(geometry: readonly (readonly Point[])[] | NumericPoint, viewport?: PlotViewport, style: CurveStyle = defaultCurveStyle, pointStyle: PointStyle = defaultPointStyle, visible = true, shape?:Partial<SampledCurve>, presentation?:RendererPresentation) {
      if (disposed) return;
      if (typeof visible !== 'boolean') throw new TypeError('Видимість графіка має бути boolean.');
      const validatedStyle = copyCurveStyle(style);
      const validatedPointStyle = copyPointStyle(pointStyle);
      const regionAttributes=shape?.topology==='region'?{fillColor:validatedStyle.color==='theme'?'var(--color-focus)':validatedStyle.color,fillOpacity:validatedStyle.opacity*.2,strokeWidth:0}:{};
      if (!presentation && !hadPresentation && shape?.topology!=='region' && !shape?.connectionSegments && !shape?.markers && geometry === currentGeometry && viewport === currentViewport && currentTopology===shape?.topology && currentBoundary===shape?.boundary) {
        const isPoint = 'kind' in geometry||shape?.topology==='points';
        const styleChanged = isPoint ? !samePointStyle(currentPointStyle, validatedPointStyle) : !sameCurveStyle(currentStyle, validatedStyle);
        if (styleChanged || currentVisible !== visible) {
          const attributes: Record<string, unknown> = styleChanged ? (isPoint ? pointAttributes(validatedPointStyle) : {...curveAttributes(validatedStyle),...regionAttributes}) : {};
          if (currentVisible !== visible) attributes.visible = visible;
          board.suspendUpdate();
          try { for (const object of objects) object.setAttribute(attributes); }
          finally { board.unsuspendUpdate(); }
        }
        currentStyle = validatedStyle; currentPointStyle = validatedPointStyle; currentVisible = visible;
        return;
      }
      const point = 'kind' in geometry ? geometry : undefined;
      if (point && (point.kind !== 'point' || !Array.isArray(point.coordinates) || point.coordinates.length !== 2
        || !point.coordinates.every(n => typeof n === 'number' && Number.isFinite(n)))) throw new RangeError('Некоректна числова точка.');
      const pointSet=shape?.topology==='points'?geometry as readonly (readonly Point[])[]:undefined;
      if(pointSet&&(shape?.elementKeys?.length!==pointSet.length||pointSet.some(segment=>segment.length!==1||!segment[0].every(Number.isFinite))))throw new RangeError('Некоректний набір точок.');
      // An endpoint can be shared by unrelated list branches. Only unkeyed
      // spatial contours may be joined by their coordinate alone.
      const sourcePaths=point||pointSet||presentation?.elementStyles?[]:shape?.topology==='path'&&!shape.branchKeys?connectPaths(geometry as readonly (readonly Point[])[]):geometry as readonly (readonly Point[])[];
      const projected = viewport ? sourcePaths : undefined;
      let data = point ? [] : numericSegments(viewport ? projected!.map(s=>s.map(p=>displayPoint(p,viewport))) : sourcePaths,!!shape?.topology);
      // Separate closed fill subpaths share one SVG object; NaN is introduced
      // only here as JSXGraph's trusted pen-up marker, never in document/wire data.
      const pack=(paths:[number[],number[]][]):[number[],number[]]=>{const x:number[]=[],y:number[]=[];for(const p of paths){if(x.length){x.push(NaN);y.push(NaN);}x.push(...p[0]);y.push(...p[1]);}return [x,y];};
      if(shape?.topology&&data.length)data=[pack(data)];
      const displayed = viewport ? displayViewport(viewport) : undefined;
      board.suspendUpdate();
      try {
        clear();
        if (viewport) {
          // setBoundingBox re-reads the container's DOM dimensions. Keep the
          // inner renderer at the exact integer extent used by sampling and
          // labels, even when its outer host has a fractional CSS rectangle.
          board.resizeContainer(viewport.width, viewport.height, false);
          board.setBoundingBox([displayed!.xMin, displayed!.yMax, displayed!.xMax, displayed!.yMin], false);
        }
        for (const parents of data) objects.push(board.create('curve', parents, {
          name: '', ...curveAttributes(validatedStyle), ...regionAttributes, visible:visible&&(presentation?.curveVisible??true),
          highlight: false, fixed: true, withLabel: false,
          doAdvancedPlot: false, doAdvancedPlotOld: false, RDPsmoothing: false,
        }));
        const pathObject=(paths:readonly (readonly Point[])[],line:CurveStyle,shown:boolean,key?:string)=>{
          if(!paths.length)return;const object=board.create('curve',pack(numericSegments(paths.map(path=>path.map(p=>viewport?displayPoint(p,viewport):p)),true)),{name:'',...curveAttributes(line),visible:shown,highlight:false,fixed:true,withLabel:false,doAdvancedPlot:false,doAdvancedPlotOld:false,RDPsmoothing:false});
          if(key)object.rendNode?.setAttribute('data-element-key',key);objects.push(object);
        };
        if(presentation?.elementStyles&&!pointSet){
          const groups=new Map<string,{paths:(readonly Point[])[];view:ResolvedPresentation;key?:string}>();
          (geometry as readonly (readonly Point[])[]).forEach((path,i)=>{const view=presentation.elementStyles![i];if(!view)return;const key=shape?.branchKeys?.[i],signature=JSON.stringify([key,view.style,view.visible,view.curveVisible]);let group=groups.get(signature);if(!group){group={paths:[],view,key};groups.set(signature,group);}group.paths.push(path);});
          for(const group of groups.values())pathObject(group.paths,group.view.style,visible&&group.view.visible&&group.view.curveVisible,group.key);
        }
        if(shape?.connectionSegments?.length){
          if(!presentation?.elementStyles)pathObject(shape.connectionSegments,validatedStyle,visible&&(presentation?.curveVisible??true));
          else {const indices=new Map(shape.elementKeys?.map((key,i)=>[key,i]));const groups=new Map<string,{paths:(readonly Point[])[];view:ResolvedPresentation}>();
            shape.connectionSegments.forEach((path,i)=>{const pair=shape.connectionPairs?.[i],a=pair?indices.get(pair[0]):undefined,b=pair?indices.get(pair[1]):undefined,from=a===undefined?undefined:presentation.elementStyles![a],to=b===undefined?undefined:presentation.elementStyles![b];
              if(!from||!to||!from.visible||!to.visible||!from.curveVisible||!to.curveVisible)return;const signature=JSON.stringify(to.style);let group=groups.get(signature);if(!group){group={paths:[],view:to};groups.set(signature,group);}group.paths.push(path);});
            for(const group of groups.values())pathObject(group.paths,group.view.style,visible);
          }
        }
        if(shape?.boundarySegments){
          const boundaries=shape.boundarySegments;
          for(const kind of ['strict','inclusive'] as const){const group=boundaries.filter((_,index)=>(shape.boundaryKinds?.[index]??shape.boundary)===kind);if(group.length)objects.push(board.create('curve',pack(numericSegments(connectPaths(group).map(s=>s.map(p=>viewport?displayPoint(p,viewport):p)),true)),{name:'',...curveAttributes(validatedStyle),...(shape.statistic==='histogram'?{}:{dash:kind==='strict'?2:0}),visible:visible&&(presentation?.curveVisible??true),highlight:false,fixed:true,withLabel:false,doAdvancedPlot:false,doAdvancedPlotOld:false,RDPsmoothing:false}));}
        }
        if (point && (!viewport || displayPoint(point.coordinates,viewport).every(Number.isFinite))) objects.push(board.create('point', [...(viewport ? displayPoint(point.coordinates,viewport) : point.coordinates)], {
          // Setting face again makes JSXGraph replace the SVG node, even for the same face.
          name: '', face: 'o', sizeUnit: 'screen', cssClass: 'numeric-plot-point', ...pointAttributes(validatedPointStyle), visible:visible&&(presentation?.pointVisible??true),
          highlight: false, fixed: true, withLabel: false, showInfobox: false,
        }));
        if(pointSet)for(let i=0;i<pointSet.length;i++){
          const view=presentation?.elementStyles?.[i],coordinates=viewport?displayPoint(pointSet[i][0],viewport):pointSet[i][0];if(!coordinates.every(Number.isFinite))continue;
          const object=board.create('point',[...coordinates],{name:'',face:'o',sizeUnit:'screen',cssClass:'numeric-plot-point',...pointAttributes(view?.pointStyle??validatedPointStyle),visible:visible&&(view?view.visible&&view.pointVisible:presentation?.pointVisible??true),highlight:false,fixed:true,withLabel:false,showInfobox:false});object.rendNode?.setAttribute('data-element-key',shape!.elementKeys![i]);objects.push(object);
        }
        if(shape?.markers)for(let i=0;i<shape.markers.length;i++){
          const marker=shape.markers[i],view=presentation?.markerStyles?.[i],line=view?.style??validatedStyle,coordinates=viewport?displayPoint(marker.coordinates,viewport):marker.coordinates;if(!coordinates.every(Number.isFinite))continue;
          const object=board.create('point',[...coordinates],{name:'',face:'o',sizeUnit:'screen',cssClass:'numeric-plot-endpoint',...pointAttributes({...validatedPointStyle,color:line.color,opacity:line.opacity,marker:marker.closed?'filled':'open'}),visible:visible&&(view?view.visible&&view.curveVisible:presentation?.curveVisible??true),highlight:false,fixed:true,withLabel:false,showInfobox:false});object.rendNode?.setAttribute('data-element-key',marker.key);objects.push(object);
        }
        if(itemId)for(const object of objects)object.rendNode?.setAttribute('data-item-id',itemId);
        currentGeometry = geometry; currentViewport = viewport; currentStyle = validatedStyle; currentPointStyle = validatedPointStyle;
        hadPresentation=!!presentation;currentVisible = visible;currentTopology=shape?.topology;currentBoundary=shape?.boundary;
      } finally { board.unsuspendUpdate(); }
    },
    dispose() { if (disposed) return; disposed = true; clear(); free(); },
  };
}
