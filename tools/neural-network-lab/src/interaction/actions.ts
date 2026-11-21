import type { EvaluatedRow } from '../calculator/dependencies.ts';
import { scalarLiteral } from '../calculator/scalar-literal.ts';
import type { DocumentCommand } from '../state/commands.ts';
import type { LabDocument } from '../state/document.ts';
import type { SliderSettings } from '../state/items.ts';
import type { Action } from './model.ts';

export type ValueCommand=Extract<DocumentCommand,{type:'set-item-value'}>;
export type CurrentRows=ReadonlyMap<string,EvaluatedRow>;

export function writableSlider(document:LabDocument, rows:CurrentRows, id:string):{value:number;settings:SliderSettings;boundDependencies:readonly string[]}{
  const item=document.items.find(i=>i.id===id),row=rows.get(id);
  const literal=item?.kind==='math'&&!item.binding&&!item.featureBinding?scalarLiteral(item.source):undefined;
  if(item?.kind!=='math'||!literal||row?.source!==item.source||row.kind!=='variable'||
    !row.result.ok||row.result.value.kind!=='scalar'||row.result.value.value!==literal.value)
    throw Error('Ціль має бути актуальним числовим визначенням, наприклад a=2.');
  if(item.sliderBounds&&(!row.sliderResult?.ok||JSON.stringify(row.sliderBounds)!==JSON.stringify(item.sliderBounds)))
    throw Error('Межі слайдера не визначені.');
  return {value:literal.value,settings:item.sliderBounds&&row.sliderResult?.ok?row.sliderResult.value:
    item.slider??{min:Math.min(-10,literal.value),max:Math.max(10,literal.value),step:1},
    boundDependencies:row.sliderDependencies??[]};
}

export function dependencyClosure(rows:CurrentRows,from:readonly string[]):Set<string>{
  const seen=new Set<string>(),pending=[...from];
  while(pending.length){
    const id=pending.pop()!;if(seen.has(id))continue;
    seen.add(id);
    for(const dependency of rows.get(id)?.dependencies??[])if(!seen.has(dependency))pending.push(dependency);
  }
  return seen;
}

/** All operands are read from one accepted, pre-command snapshot. No parser,
 * dynamic invocation or side effects; caller publishes at most one batch. */
export function planAction(action:Action,document:LabDocument,rows:CurrentRows):readonly ValueCommand[]{
  if(!action.assignments.length)throw Error('Дія не має присвоєнь.');
  const targets=new Set<string>(),edges=new Map<string,Set<string>>();
  for(const {targetId} of action.assignments){
    if(targetId===null)throw Error('Оберіть ціль дії.');
    if(targets.has(targetId))throw Error('Дія має повторену ціль.');
    targets.add(targetId);
  }
  const commands=action.assignments.map(({targetId,operation,operand}):ValueCommand=>{
    const id=targetId!;
    const target=writableSlider(document,rows,id);
    if([...dependencyClosure(rows,target.boundDependencies)].some(dependency=>targets.has(dependency)))
      throw Error('Ціль залежить від межі, яку ця сама дія змінює.');
    let right:number;
    if('value' in operand)right=operand.value;
    else {
      const row=rows.get(operand.itemId);
      if(!row?.result.ok||row.result.value.kind!=='scalar')throw Error('Операнд має бути актуальним числовим рядком.');
      right=row.result.value.value;
      edges.set(id,dependencyClosure(rows,[operand.itemId]));
    }
    const value=operation==='set'?right:operation==='add'?target.value+right:target.value*right;
    if(!Number.isFinite(value)||value<target.settings.min||value>target.settings.max)throw Error('Результат дії поза межами слайдера.');
    return {type:'set-item-value',id,value};
  });
  const active=new Set<string>(),done=new Set<string>();
  function visit(id:string){
    if(active.has(id))throw Error('Цикл між цілями дії.');
    if(done.has(id))return;
    active.add(id);
    for(const next of edges.get(id)??[])if(targets.has(next))visit(next);
    active.delete(id);done.add(id);
  }
  for(const id of targets)visit(id);
  return commands;
}
