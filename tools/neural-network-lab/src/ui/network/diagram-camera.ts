export interface DiagramCamera { readonly x:number; readonly y:number; readonly scale:number }
export const DIAGRAM_SCALE={min:1/256,max:16} as const;
export function zoomDiagram(camera:DiagramCamera,anchor:{x:number;y:number},factor:number):DiagramCamera{
  if(![anchor.x,anchor.y,factor].every(Number.isFinite)||factor<=0)return camera;
  const scale=Math.max(DIAGRAM_SCALE.min,Math.min(DIAGRAM_SCALE.max,camera.scale*factor));
  const ratio=scale/camera.scale;
  const x=anchor.x+(camera.x-anchor.x)*ratio,y=anchor.y+(camera.y-anchor.y)*ratio;
  return [x,y,scale].every(Number.isFinite)?{scale,x,y}:camera;
}
