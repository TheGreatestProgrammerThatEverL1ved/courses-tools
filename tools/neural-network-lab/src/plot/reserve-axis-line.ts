import type { PreparedSpatialCurve } from '../calculator/dependencies.ts';
import type { RealAst } from '../math/contract.ts';
import { coordinateSettings } from './coordinates/transform.ts';
import { isViewport } from './sampling/contract.ts';
import type { PlotViewport, Point } from './sampling/contract.ts';

export type ReserveAxisLine = Readonly<{ axis: 'x' | 'y'; value: number }>;
const decimal='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const decimalAst=new RegExp(`^${decimal}$`);
const canonicalSource=new RegExp(`^\\s*([xy])\\s*=\\s*(${decimal})\\s*$`);

export function isLinearRectangle(viewport: PlotViewport): boolean {
  const settings=coordinateSettings(viewport);
  return settings.grid!=='polar'&&settings.x.scale==='linear'&&settings.y.scale==='linear';
}

function literal(node: RealAst): number | undefined {
  const negative=Array.isArray(node)&&node.length===2&&node[0]==='Negate';
  const inner=negative?node[1]:node;
  const value=typeof inner==='number'?inner:inner&&typeof inner==='object'&&'num' in inner
    &&typeof inner.num==='string'&&decimalAst.test(inner.num)?Number(inner.num):NaN;
  if(Number.isFinite(value))return value===0?0:negative?-value:value;
}

/** The normal implicit preparer represents equality by Subtract(lhs, rhs).
 * Only a bare axis and one scalar literal prove this entire zero set. No
 * observed chords, transformed inequalities, or compound expressions qualify. */
export function proveReserveAxisLine(prepared: PreparedSpatialCurve): ReserveAxisLine | undefined {
  const ast=prepared.rawAst;
  if(prepared.kind!=='implicit-curve'||!Array.isArray(ast)||ast.length!==3||ast[0]!=='Subtract'
    ||ast[1]!=='x'&&ast[1]!=='y')return;
  const axis=ast[1], value=literal(ast[2]);
  if(value!==undefined){
    const line={axis,value};
    if(axisLineMatchesSource(line,prepared.source))return line;
  }
}

/** Wire cross-check only: the worker must still prove the prepared AST. */
export function axisLineMatchesSource({axis,value}:ReserveAxisLine,source:string): boolean {
  const match=canonicalSource.exec(source);
  return !!match&&axis===match[1]&&value===Number(match[2]);
}

/** Zero or one complete segment, derived directly from finite bounds. */
export function axisLineSegments({axis,value}:ReserveAxisLine,v:PlotViewport): readonly (readonly Point[])[] | undefined {
  if(!isViewport(v)||!isLinearRectangle(v)||!Number.isFinite(value))return;
  const min=axis==='x'?v.xMin:v.yMin,max=axis==='x'?v.xMax:v.yMax;
  if(!Number.isFinite(min-value)||!Number.isFinite(max-value))return;
  if(value<min||value>max)return [];
  return axis==='x'?[[[value,v.yMin],[value,v.yMax]]]:[[[v.xMin,value],[v.xMax,value]]];
}
