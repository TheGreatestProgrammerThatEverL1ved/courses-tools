type Arity=readonly [number,number];
const reducers={
  mean:[1,1],median:[1,1],min:[1,1],max:[1,1],var:[1,1],stdev:[1,1],total:[1,1],count:[1,1],
  varp:[1,1],stdevp:[1,1],quantile:[2,2],quartile:[2,2],cov:[2,2],covp:[2,2],mad:[1,1],corr:[2,2],spearman:[2,2],stats:[1,1],
} as const;
const distributions={
  normaldist:[0,2],uniformdist:[0,2],tdist:[1,3],chisqdist:[1,1],binomialdist:[2,2],poissondist:[1,1],geodist:[1,1],discretedist:[1,2],
} as const;
const plots={histogram:[1,4],dotplot:[1,4],boxplot:[1,4]} as const;
const tests={
  ztest:[2,9],ztesttwo:[4,9],ttest:[1,6],ttesttwo:[2,8],ttestpaired:[2,5],
  zproptest:[2,5],zproptesttwo:[4,7],chisqtest:[2,128],chisqgof:[1,3],
} as const;
const members={
  pdf:[2,2],pmf:[2,2],cdf:[2,3],inversecdf:[2,2],
  statminimum:[1,1],statmaximum:[1,1],statq1:[1,1],statmedian:[1,1],statq3:[1,1],
  statcount:[1,1],statmean:[1,1],statstdev:[1,1],statstdevp:[1,1],
  testscore:[1,1],teststderr:[1,1],testp:[1,1],testpleft:[1,1],testpright:[1,1],
  testestimate:[1,1],testnull:[1,2],testdof:[1,1],testconf:[1,2],conflower:[1,1],confupper:[1,1],
} as const;
const random={random:[0,2],samplerandom:[1,3],randomkeyed:[2,5],distributionliteral:[1,1]} as const;
export type StatisticOperator=keyof typeof reducers;
export type DistributionOperator=keyof typeof distributions;
export type PlotOperator=keyof typeof plots;
export type TestOperator=keyof typeof tests;
export type MemberOperator=keyof typeof members;
export const STATISTICAL_OPERATORS={...reducers,...distributions,...plots,...tests,...members,...random} satisfies Record<string,Arity>;
export type StatisticalOperator=keyof typeof STATISTICAL_OPERATORS;
export const isStatistic=(s:unknown):s is StatisticOperator=>typeof s==='string'&&Object.hasOwn(reducers,s);
export const isDistributionOperator=(s:unknown):s is DistributionOperator=>typeof s==='string'&&Object.hasOwn(distributions,s);
export const isPlotOperator=(s:unknown):s is PlotOperator=>typeof s==='string'&&Object.hasOwn(plots,s);
export const isTestOperator=(s:unknown):s is TestOperator=>typeof s==='string'&&Object.hasOwn(tests,s);
export const isStatisticalOperator=(s:unknown):s is StatisticalOperator=>typeof s==='string'&&Object.hasOwn(STATISTICAL_OPERATORS,s);
export const isStatisticalAnalysis=(s:unknown)=>isStatistic(s)||isPlotOperator(s)||isTestOperator(s)||s==='testnull'||s==='testconf'||s==='discretedist';
export const statisticalSourceNames=Object.keys(STATISTICAL_OPERATORS).filter(name=>name!=='randomkeyed'&&name!=='distributionliteral');

const fields:Readonly<Record<string,MemberOperator|'samplerandom'>>={
  pdf:'pdf',pmf:'pmf',cdf:'cdf',inversecdf:'inversecdf',random:'samplerandom',
  min:'statminimum',minimum:'statminimum',max:'statmaximum',maximum:'statmaximum',q1:'statq1',median:'statmedian',q3:'statq3',
  count:'statcount',mean:'statmean',stdev:'statstdev',stdevp:'statstdevp',
  score:'testscore',stderr:'teststderr',p:'testp',pleft:'testpleft',pright:'testpright',
  estimate:'testestimate',null:'testnull',dof:'testdof',conf:'testconf',lower:'conflower',upper:'confupper',
};
export const methodName=(s:string)=>Object.hasOwn(fields,s)?fields[s]:undefined;
