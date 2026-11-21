import type { CalculatorValue } from './dependencies.ts';
import { tableSymbol } from './tables/projection.ts';
import { useState } from 'react';
import type {Confidence,TestResult} from '../math/analysis/inference.ts';

const confidenceText=(c:Confidence)=>`${100*c.level}%: ${c.lower===undefined?'до '+c.upper:c.upper===undefined?'від '+c.lower:`[${c.lower}; ${c.upper}]`}`;

export function analysisSummary(value:CalculatorValue):string {
  if(value.kind==='measurement')return `= ${value.value} ± ${value.error} (оцінка похибки)`;
  if(value.kind==='complex')return `= ${value.re} ${value.im<0?'−':'+'} ${Math.abs(value.im)}i · (${value.re}, ${value.im})`;
  if(value.kind==='regression')return `${value.method==='linear'?'Лінійна':'Нелінійна'} регресія: ${value.parameters.map(p=>`${tableSymbol(p.name)} = ${p.value}`).join('; ')} · RMSE = ${value.rmse} · R² ${value.rSquared===null?'не визначено (сталий відгук)':`= ${value.rSquared}`}`;
  if(value.kind==='statistics')return `Мінімум ${value.min} · Q₁ ${value.q1} · медіана ${value.median} · Q₃ ${value.q3} · максимум ${value.max}`
    + (value.count===undefined?'':` · n = ${value.count}`)+(value.mean===undefined?'':` · середнє ${value.mean}`)
    + (value.stdev===undefined?'':` · s = ${value.stdev}`)+(value.stdevp===undefined?'':` · σ = ${value.stdevp}`);
  if(value.kind==='distribution')return `Розподіл ${value.name} · pdf / cdf / inversecdf / random`;
  if(value.kind==='statistic-plot')return `${{histogram:'Гістограма',dotplot:'Точкова діаграма',boxplot:'Ящик з вусами'}[value.name]} · ${value.paths.length} контурів, ${value.points.length} точок`;
  if(value.kind==='confidence')return `Довірчий інтервал ${confidenceText(value)}`;
  if(value.kind==='test-result'){
    const method=value.mode!=='location'?'χ²':({z:'z',t:'t',welch:'t (Велч)',paired:'парний t',proportion:'z для пропорції','proportion-two':'z для двох пропорцій'}[value.model.kind]);
    return `Тест ${method}: статистика = ${value.score} · p = ${value.p}${value.dof===undefined?'':` · df = ${value.dof}`}`;
  }
  return '';
}
export function TestDetails({value}:{value:TestResult}){
  if(value.mode==='location')return <details><summary>Поля тесту й довірчий інтервал</summary>
    <dl><dt>Оцінка</dt><dd>{value.estimate}</dd><dt>Нульова гіпотеза</dt><dd>{value.null}</dd>
      <dt>Альтернатива</dt><dd>{value.alternative===0?'двостороння':value.alternative===-1?'лівостороння':'правостороння'}</dd>
      <dt>Стандартна похибка</dt><dd>{value.stderr}</dd><dt>Ліва й права імовірності</dt><dd>{value.pleft}; {value.pright}</dd>
      <dt>Довірчий інтервал</dt><dd>{confidenceText(value.conf)}</dd></dl>
  </details>;
  return <details><summary>Спостережені й очікувані частоти</summary>
    <div className="list-pages">{value.observed.slice(0,12).map((row,i)=><div key={i}>{i+1}: {row.slice(0,12).map((x,j)=>`${x} (${value.expected[i][j]})`).join('; ')}{row.length>12?' …':''}</div>)}</div>
    {value.observed.length>12&&<p>Показано перші 12 рядків.</p>}
  </details>;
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
