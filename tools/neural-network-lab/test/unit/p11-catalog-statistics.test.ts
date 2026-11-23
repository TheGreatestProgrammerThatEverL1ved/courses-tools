import assert from 'node:assert/strict';
import test from 'node:test';
import {evaluateAnalysis} from '../../src/workers/analysis-evaluate.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isAnalysisEntries,isComputeResponse} from '../../src/workers/protocol.ts';

const viewport={xMin:-4,xMax:8,yMin:-2,yMax:7,width:650,height:450};
const identity={type:'result',documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0,sessionId:'s',requestId:'r'};
const run=createSnapshotEvaluator();
const near=(actual:number,expected:number,tolerance=2e-10)=>
  assert.ok(Math.abs(actual-expected)<=tolerance,`${actual} ≠ ${expected} ± ${tolerance}`);

async function project(sources:readonly string[],plot=false){
  const rows=sources.map((source,i)=>({id:`r${i}`,source}));
  const analysis=await evaluateAnalysis({rows,viewport});
  assert.equal(analysis.diagnostic,undefined);
  assert.ok(isAnalysisEntries(analysis.entries));
  const out=await run({rows,analysis:analysis.entries,...(plot?{plot:{curves:[],automatic:true,viewport}}:{})},()=>false);
  assert.ok(out?.result.ok,JSON.stringify(out));
  assert.ok(isComputeResponse({...identity,...out}));
  return {rows:out.result.value.rows.map(row=>row.result),geometry:out.geometry};
}

type Row = Awaited<ReturnType<typeof project>>['rows'][number];
function scalar(row:Row,expected:number){
  assert.ok(row.ok&&row.value.kind==='scalar',JSON.stringify(row));
  near(row.value.value,expected);
}
async function triple(good:string,expected:number,edge:string,boundary:number,bad:string){
  const {rows:[positive,limit,error,control]}=await project([good,edge,bad,'2+3']);
  scalar(positive,expected);scalar(limit,boundary);scalar(control,5);
  assert.ok(!error.ok,bad);
}

const descriptive=[
  ['mean','[1,2,3]',2,'[1]',1,'[]'],
  ['median','[1,2,3]',2,'[1,2]',1.5,'[]'],
  ['min','[1,2,3]',1,'[1]',1,'[]'],
  ['max','[1,2,3]',3,'[1]',1,'[]'],
  ['var','[1,2,3]',1,'[2,2]',0,'[1]'],
  ['stdev','[1,2,3]',1,'[2,2]',0,'[1]'],
  ['total','[1,2,3]',6,'[]',0,'[(1,2)]'],
  ['count','[1,2,3]',3,'[]',0,'1'],
  ['stdevp','[1,2,3]',Math.sqrt(2/3),'[1]',0,'[]'],
  ['varp','[1,2,3]',2/3,'[1]',0,'[]'],
  ['quartile','[1,2,3,4,5],2',3,'[1,2,3],4',3,'[1,2,3],5'],
  ['quantile','[1,2,3],.5',2,'[1,2,3],0',1,'[1,2,3],-.1'],
  ['cov','[1,2,3],[2,4,6]',2,'[1,1],[2,4]',0,'[1,2],[1]'],
  ['covp','[1,2,3],[2,4,6]',4/3,'[1],[2]',0,'[1,2],[1]'],
  ['mad','[1,2,3]',2/3,'[1,1]',0,'[]'],
  ['corr','[1,2,3],[2,4,6]',1,'[1,2,3],[3,2,1]',-1,'[1,1],[1,2]'],
  ['spearman','[1,2,3],[3,2,1]',-1,'[1,2,2],[1,2,3]',Math.sqrt(3)/2,'[1,1],[1,2]'],
] as const;
for(const [name,good,value,edge,boundary,bad] of descriptive) test(`P11 ${name}: редуктор з авторського рядка`,()=>
  triple(`${name}(${good})`,value,`${name}(${edge})`,boundary,`${name}(${bad})`));

test('P11 stats: п’ять полів, singleton і порожній список',async()=>{
  const {rows:[positive,edge,error]}=await project(['stats([1,2,3,4,5])','stats([7])','stats([])']);
  const summary=(r:Row)=>{
    assert.ok(r.ok&&r.value.kind==='statistics',JSON.stringify(r));
    const {min,q1,median,q3,max}=r.value;return [min,q1,median,q3,max];
  };
  assert.deepEqual(summary(positive),[1,2,3,4,5]);
  assert.deepEqual(summary(edge),[7,7,7,7,7]);
  assert.ok(!error.ok);
});

// Column order: pdf(1), cdf(1), inversecdf(.5); the second vector is
// a support/tail endpoint per method. Invalid constructors are exercised
// separately for each method; an out-of-range probability also reaches inverseCDF.
const distributions=[
  ['normaldist','0,1','0,0',[Math.exp(-.5)/Math.sqrt(2*Math.PI),.841344746068543,0],[[-40,0],[-40,0],[0,null]]],
  ['tdist','1','0',[1/(2*Math.PI),.75,0],[[-1e20,0],[0,.5],[1,null]]],
  ['chisqdist','2','0',[.5*Math.exp(-.5),1-Math.exp(-.5),2*Math.LN2],[[-1,0],[0,0],[0,0]]],
  ['uniformdist','0,1','1,1',[1,1,.5],[[0,1],[-1,0],[1,1]]],
  ['binomialdist','2,.5','2,2',[.5,.75,1],[[.5,0],[2,1],[0,0]]],
  ['poissondist','1','-1',[Math.exp(-1),2*Math.exp(-1),1],[[-1,0],[-1,0],[0,0]]],
  ['geodist','.5','-1',[.5,.5,1],[[0,0],[0,0],[0,1]]],
  ['discretedist','[0,1],[1,3]','[0,1],[0,0]',[.75,1,1],[[.5,0],[-1,0],[1,1]]],
] as const;
for(const [name,args,bad,values,limits] of distributions) for(const [i,method] of ['pdf','cdf','inversecdf'].entries()){
  test(`P11 ${name}.${method}: авторський postfix, межа і відмова`,async()=>{
    const at=method==='inversecdf'?'.5':'1', [edge,expected]=limits[i];
    const cases=[`${name}(${args}).${method}(${at})`,`${name}(${args}).${method}(${edge})`,`${name}(${bad}).${method}(${at})`];
    if(method==='inversecdf')cases.push(`${name}(${args}).inversecdf(1.1)`);
    const {rows:[positive,limit,error,probability]}=await project(cases);
    scalar(positive,values[i]);
    if(expected===null){assert.ok(!limit.ok);assert.equal(limit.diagnostic.reason,'distribution-nonfinite');}
    else scalar(limit,expected);
    assert.ok(!error.ok,cases[2]);
    if(probability)assert.ok(!probability.ok,cases[3]);
  });
}

const z='ztest(1,4,1,0)',equal='ztest(1,4,1,1)';
const inference=[
  ['ztest',`${z}.score`,2,`${equal}.p`,1,'ztest(1,4,0).score'],
  ['ttest','ttest(1,2,1,0).score',Math.SQRT2,'ttest(1,2,1,1).p',1,'ttest(1,1,1).score'],
  ['zproptest','zproptest(60,100,.5).score',2,'zproptest(0,100).estimate',0,'zproptest(0,100,0).score'],
  ['chisqtest','chisqtest([[2,8],[4,6]]).score',20/21,'chisqtest([[3,7],[3,7]]).score',0,'chisqtest([[0,8],[0,6]]).score'],
  ['chisqgof','chisqgof([10,20],[15,15]).score',10/3,'chisqgof([10,10],[10,10]).score',0,'chisqgof([10,20],[0,30]).score'],
  ['two-sample-z','ztesttwo(0,4,1,0,4,1).score',0,'ztesttwo(1,4,1,0,4,2).stderr',Math.sqrt(5)/2,'ztesttwo(0,1,1,0,4,1).score'],
  ['two-sample-t','ttesttwo(0,4,1,0,4,1).score',0,'ttesttwo(0,4,1,0,4,2).dof',75/17,'ttesttwo(0,4,0,0,4,0).score'],
  ['two-sample-proportion','zproptesttwo(50,100,50,100).score',0,'zproptesttwo(0,10,10,10).estimate',-1,'zproptesttwo(0,0,2,10).score'],
  ['test.null',`${z}.null(0).score`,2,`${z}.null(1).score`,0,`${z}.null([1]).score`],
  ['test.p',`${z}.p`,.0455002638963584,`${equal}.p`,1,'u.p'],
  ['test.pleft',`${z}.pleft`,.9772498680518208,'ztest(-12,4,2).pleft',1.776482112077653e-33,'u.pleft'],
  ['test.pright',`${z}.pright`,.0227501319481792,'ztest(12,4,2).pright',1.776482112077653e-33,'u.pright'],
  ['test.score',`${z}.score`,2,`${equal}.score`,0,'ztest(1,4,0).score'],
  ['test.dof','ttest(1,2,1).dof',1,'chisqtest([[1,2,3],[3,2,1]]).dof',2,`${z}.dof`],
  ['test.stderr',`${z}.stderr`,.5,'ztest(0,4,1e-20).stderr',5e-21,'ztest(1,0,1).stderr'],
  ['test.conf.lower',`${z}.conf(.95).lower`,.020018007729973,'ztest(1,4,1,0,1).conf(.95).lower',.1775731865242638,'ztest(1,4,1,0,-1).conf(.95).lower'],
  ['test.conf.upper',`${z}.conf(.95).upper`,1.979981992270027,'ztest(1,4,1,0,-1).conf(.95).upper',1.8224268134757362,`${z}.conf(1).upper`],
  ['test.estimate',`${z}.estimate`,1,'zproptest(100,100).estimate',1,'u.estimate'],
] as const;
for(const [name,good,value,edge,boundary,bad] of inference) test(`P11 ${name}: тест або поле з авторського рядка`,async()=>{
  await triple(good,value,edge,boundary,bad);
  if(name==='test.pleft'||name==='test.pright'||name==='test.stderr'){
    const {rows:[result]}=await project([edge]);
    assert.ok(result.ok&&result.value.kind==='scalar');
    near(result.value.value,boundary,boundary*2e-10);
  }
});

test('P11 test.conf: типізований інтервал, межі рівня і відмова',async()=>{
  const {rows:[positive,low,high,error]}=await project([`${z}.conf(.95)`,`${z}.conf(.0001)`,`${z}.conf(.9999)`,`${z}.conf(1)`]);
  for(const [result,margin] of [[positive,.979981992270027],[low,.000062665707029],[high,1.945295943206194]] as const){
    assert.ok(result.ok&&result.value.kind==='confidence',JSON.stringify(result));
    assert.ok(result.value.lower!==undefined&&result.value.upper!==undefined);
    near(result.value.lower,1-margin);near(result.value.upper,1+margin);
  }
  assert.ok(!error.ok);
});

const plots=[
  ['histogram','histogram([0,1,1],1,0,1)','histogram([.5,1],1,0,1)','histogram([1],0)'],
  ['dotplot','dotplot([1,1,2])','dotplot([1])','dotplot([1],0)'],
  ['boxplot','boxplot([1,2,3,4,5])','boxplot([3,3,3])','boxplot([])'],
] as const;
for(const [name,good,edge,bad] of plots) test(`P11 ${name}: геометрія, межа і помилка з формули`,async()=>{
  const {rows,geometry}=await project([good,edge,bad],true);
  assert.ok(!rows[2].ok,bad);
  const get=(id:string)=>{
    const result=geometry?.curves.find(curve=>curve.id===id)?.result;
    assert.ok(result?.ok&&'segments' in result.value);
    assert.equal(result.value.statistic,name);return result.value.segments;
  };
  const [positive,boundary]=[get('r0'),get('r1')];
  if(name==='histogram'){
    assert.deepEqual(positive.map(bin=>Math.max(...bin.map(p=>p[1]))),[1,2]);
    assert.deepEqual(boundary.map(bin=>[bin[0][0],Math.max(...bin.map(p=>p[1]))]),[[0,1],[1,1]]);
  }else if(name==='dotplot'){
    assert.deepEqual(positive,[[[1,1]],[[1,2]],[[2,1]]]);assert.deepEqual(boundary,[[[1,1]]]);
  }else{
    assert.ok(positive.some(segment=>segment.length>=2&&segment.every(([x])=>x===3)));
    assert.ok(boundary.flat().length>0&&boundary.flat().every(([x])=>x===3));
  }
});

for(const [name,args,bad] of distributions) test(`P11 ${name}.random: порожня вибірка та відмова розміру`,async()=>{
  for(const size of [0,100001]){
    const source=`${name}(${args}).random(${size},17)`;
    const out=await run({rows:[{id:'r',source}],realizeRandom:'r'},()=>false);
    assert.ok(out?.result.ok&&isComputeResponse({...identity,...out}));
    if(size===0)assert.deepEqual(out.result.value.randomProposal?.[0]?.samples[0]?.values,[]);
    else {assert.equal(out.result.value.rows[0].result.ok,false);assert.equal(out.result.value.randomProposal?.length??0,0);}
  }
  const invalid=await run({rows:[{id:'r',source:`${name}(${bad}).random(1,17)`}],realizeRandom:'r'},()=>false);
  assert.ok(invalid?.result.ok);
  assert.equal(invalid.result.value.rows[0].result.ok,false);
  assert.equal(invalid.result.value.randomProposal?.length??0,0);
});

test('P11 random-uniform і random-list: scalar без n, singleton та невалідні дані',async()=>{
  for(const [source,bad] of [['random()','random(-1)'],['[4].random()','[].random()']]){
    const sample=await run({rows:[{id:'r',source}],realizeRandom:'r'},()=>false);
    assert.ok(sample?.result.ok&&isComputeResponse({...identity,...sample}));
    const result=sample.result.value.rows[0].result;
    assert.ok(result.ok&&result.value.kind==='scalar',JSON.stringify(result));
    if(source==='random()')assert.ok(result.value.value>=0&&result.value.value<1);
    else assert.equal(result.value.value,4);
    const invalid=await run({rows:[{id:'r',source:bad}],realizeRandom:'r'},()=>false);
    assert.ok(invalid?.result.ok);
    assert.equal(invalid.result.value.rows[0].result.ok,false);
    assert.equal(invalid.result.value.randomProposal?.length??0,0);
  }
});

test('P11 geodist.random: підтримка від 1 і вироджені параметри p=1 та p=0',async()=>{
  for(const p of [.5,1,0]){
    const out=await run({rows:[{id:'r',source:`geodist(${p}).random(10,17)`}],realizeRandom:'r'},()=>false);
    assert.ok(out?.result.ok);
    const result=out.result.value.rows[0].result;
    if(p===0){
      assert.ok(!result.ok);assert.equal(out.result.value.randomProposal?.length??0,0);
    }else{
      assert.ok(result.ok&&result.value.kind==='list',JSON.stringify(result));
      const {values}=result.value;
      assert.equal(values.length,10);
      assert.ok(values.every(x=>typeof x==='number'&&Number.isInteger(x)&&x>=1&&(p!==1||x===1)));
    }
  }
});
