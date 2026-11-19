import { fail } from './contract.ts';
import type { NumericPoint, RuntimeValue } from './contract.ts';
import { GEOMETRY_OPERATORS } from './geometry-operators.ts';
export { GEOMETRY_NAMES, GEOMETRY_OPERATORS, isGeometryOperator } from './geometry-operators.ts';
export type GeometryValue=RuntimeValue;
export function scalarValue(value:GeometryValue):number{
  if(typeof value!=='number')fail('invalid-type','Потрібне scalar-число.');return value;
}
function pointValue(value:GeometryValue):NumericPoint{
  if(typeof value==='number'||value.kind!=='point')fail('invalid-type','Потрібна двовимірна точка.');return value;
}
const finite=(value:number)=>{if(!Number.isFinite(value))fail('nonfinite-result','Координата або відстань не є скінченною.');return value;};
const point=(coordinates:[number,number]):NumericPoint=>Object.freeze({kind:'point',coordinates:Object.freeze(coordinates)});
const mean=(a:number,b:number)=>Math.sign(a)===Math.sign(b)?a+(b-a)/2:a/2+b/2;
// An exact orientation of the supplied Float64 coordinates. Scaling every
// finite binary64 by 2^1074 yields an integer; no tolerance turns a thin polygon
// into a line, and neither overflow nor cancellation changes collinearity.
function dyadic(value:number):bigint{
  if(value===0)return 0n;
  const view=new DataView(new ArrayBuffer(8));view.setFloat64(0,value);
  const bits=view.getBigUint64(0),exponent=Number((bits>>52n)&2047n),fraction=bits&((1n<<52n)-1n);
  const magnitude=exponent===0?fraction:((1n<<52n)|fraction)<<BigInt(exponent-1);
  return bits>>63n?-magnitude:magnitude;
}
export function geometryOperation(op:keyof typeof GEOMETRY_OPERATORS,values:readonly GeometryValue[],charge:()=>void):GeometryValue{
  if(op==='Coordinate'){const axis=scalarValue(values[1]);if(axis!==0&&axis!==1)fail('invalid-input','Невідома вісь точки.');return pointValue(values[0]).coordinates[axis];}
  if(op==='Point')return point([scalarValue(values[0]),scalarValue(values[1])]);
  const points=values.map(pointValue);
  if(op==='Polygon'&&points.length>1000)fail('operation-budget','polygon перевищує ліміт 1000 вершин.');
  if(op==='Polygon'&&points.length<3)fail('invalid-arity','polygon потребує щонайменше трьох вершин.');
  if(op==='Midpoint')return point([mean(points[0].coordinates[0],points[1].coordinates[0]),mean(points[0].coordinates[1],points[1].coordinates[1])]);
  if(op==='Distance')return finite(Math.hypot(points[0].coordinates[0]-points[1].coordinates[0],points[0].coordinates[1]-points[1].coordinates[1]));
  const vertices=points.map(p=>p.coordinates),origin=vertices[0],other=vertices.find(p=>p[0]!==origin[0]||p[1]!==origin[1]);
  let degenerate=true;
  if(other){
    const ax=dyadic(origin[0]),ay=dyadic(origin[1]),dx=dyadic(other[0])-ax,dy=dyadic(other[1])-ay;
    for(const p of vertices){charge();if(dx*(dyadic(p[1])-ay)!==dy*(dyadic(p[0])-ax)){degenerate=false;break;}}
  }
  return Object.freeze({kind:'polygon',vertices:Object.freeze(vertices),degenerate});
}
