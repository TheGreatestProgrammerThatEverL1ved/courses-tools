import type {Network} from './model.ts';
export type DiagramEdge=Readonly<{id:string;from:string;to:string;value:number;x1:number;y1:number;x2:number;y2:number}>;
export function diagramExtent(n:Network){return {width:Math.max(330,(n.layers.length+1)*110),height:Math.max(180,Math.max(n.inputs.length,...n.layers.map(l=>l.neurons.length))*70+50)};}
export function diagramPositions(n:Network){
 const {height}=diagramExtent(n),layers=[n.inputs,...n.layers.map(l=>l.neurons)];
 return new Map(layers.flatMap((layer,l)=>layer.map((node,j)=>[node.id,{x:55+l*110,y:50+j*(height-100)/Math.max(1,layer.length-1)}] as const)));
}
export function diagramEdges(n:Network):DiagramEdge[]{
 const positions=diagramPositions(n);
 return n.layers.flatMap(l=>l.neurons.flatMap(neuron=>neuron.weights.map(w=>{const a=positions.get(w.from)!,b=positions.get(neuron.id)!;return {id:w.id,from:w.from,to:neuron.id,value:w.value,x1:a.x+27,y1:a.y,x2:b.x-30,y2:b.y};})));
}
/** Euclidean segment hit test in world coordinates; deterministic first tie. */
export function closestDiagramEdge(edges:readonly DiagramEdge[],x:number,y:number,tolerance:number){
 let best:DiagramEdge|undefined,distance=tolerance*tolerance;
 for(const e of edges){const dx=e.x2-e.x1,dy=e.y2-e.y1,t=Math.max(0,Math.min(1,((x-e.x1)*dx+(y-e.y1)*dy)/(dx*dx+dy*dy))),d=(x-e.x1-t*dx)**2+(y-e.y1-t*dy)**2;if(d<distance){distance=d;best=e;}}
 return best;
}
export const DIAGRAM_PIXEL_LIMIT=4_000_000;
export function diagramRasterExtent(width:number,height:number){const scale=Math.min(1,Math.sqrt(DIAGRAM_PIXEL_LIMIT/(width*height))),pixelsX=Math.max(1,Math.floor(width*scale)),pixelsY=Math.max(1,Math.floor(height*scale));return {width:pixelsX,height:pixelsY,scaleX:pixelsX/width,scaleY:pixelsY/height};}
