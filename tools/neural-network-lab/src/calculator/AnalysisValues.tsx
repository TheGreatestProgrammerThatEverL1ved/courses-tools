import type { CalculatorValue } from './dependencies.ts';
import { tableSymbol } from './tables/projection.ts';
import { useState } from 'react';

export function analysisSummary(value:CalculatorValue):string {
  if(value.kind==='measurement')return `= ${value.value} ± ${value.error} (оцінка похибки)`;
  if(value.kind==='complex')return `= ${value.re} ${value.im<0?'−':'+'} ${Math.abs(value.im)}i · (${value.re}, ${value.im})`;
  if(value.kind==='regression')return `${value.method==='linear'?'Лінійна':'Нелінійна'} регресія: ${value.parameters.map(p=>`${tableSymbol(p.name)} = ${p.value}`).join('; ')} · RMSE = ${value.rmse} · R² ${value.rSquared===null?'не визначено (сталий відгук)':`= ${value.rSquared}`}`;
  return '';
}
export function RegressionResiduals({value}:{value:Extract<CalculatorValue,{kind:'regression'}>}) {
  const [wanted,setPage]=useState(0),page=Math.min(wanted,Math.max(0,Math.ceil(value.residuals.length/50)-1)),start=page*50;
  return <details><summary>Залишки регресії ({value.residuals.length})</summary>
    <ol start={start+1}>{value.residuals.slice(start,start+50).map((r,i)=><li key={start+i}>{r}</li>)}</ol>
    {value.residuals.length>50&&<div className="list-pages">
      <button type="button" disabled={!page} onClick={()=>setPage(page-1)}>Попередні 50 залишків</button>
      <span>{start+1}–{Math.min(start+50,value.residuals.length)}</span>
      <button type="button" disabled={start+50>=value.residuals.length} onClick={()=>setPage(page+1)}>Наступні 50 залишків</button>
    </div>}
  </details>;
}
