import type {RealAst} from './contract.ts';
export interface ContinuousDomain {readonly site:string;readonly min:number;readonly max:number;readonly minClosed:boolean;readonly maxClosed:boolean}
export function hasContinuousAst(ast:unknown):boolean{
 const pending=[ast];while(pending.length){const node=pending.pop();if(!Array.isArray(node))continue;if(node[0]==='Interval'||node[0]==='KeyedInterval')return true;pending.push(...node.slice(1));}return false;
}
export interface ContinuousValue {readonly site:string;readonly value:number;readonly symbolic:RealAst}
