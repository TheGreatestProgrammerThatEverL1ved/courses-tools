// Каталог контрольних випадків E0, а не обіцянка реалізації E7.
// База: офіційні Supported Functions, Probability Distributions, Functions & Expressions.
// positive перевіряється в CE там, де задано AST; boundary/error — fixtures для адаптера E2/E7.
const scalar = [
  ['add','Add',[2,3],5,'0+0=0','unknown+1'], ['subtract','Subtract',[5,2],3,'0-1=-1','unknown-1'],
  ['multiply','Multiply',[2,3],6,'0*x при x=1 → 0','0*(1/0)'], ['divide','Divide',[6,2],3,'0/2=0','1/0'],
  ['power','Power',[2,3],8,'2^0=1','0^(-1)'], ['sqrt','Sqrt',[4],2,'sqrt(0)=0','sqrt(-1), real'],
  ['nthroot','Root',[8,3],2,'root(-8,3)=-2','root(-1,2), real'], ['abs','Abs',[-2],2,'abs(0)=0','abs(unknown)'],
  ['exp','Exp',[0],1,'exp(-1000)=0','exp(1000): nonfinite'], ['ln','Ln',[1],0,'ln(1e-10)','ln(0)'],
  ['log','Log',[100,10],2,'log(1)=0','log(-1), real'], ['log-base','Log',[8,2],3,'log_2(1)=0','log_1(8)'],
  ['sin','Sin',[0],0,'sin(pi)=0','sin(unknown)'], ['cos','Cos',[0],1,'cos(pi/2)=0','cos(unknown)'],
  ['tan','Tan',[0],0,'tan(-pi/4)=-1','tan(pi/2)'], ['csc','Csc',[['Divide','Pi',2]],1,'csc(-pi/2)=-1','csc(0)'],
  ['sec','Sec',[0],1,'sec(pi)=-1','sec(pi/2)'], ['cot','Cot',[['Divide','Pi',4]],1,'cot(pi/2)=0','cot(0)'],
  ['arcsin','Arcsin',[0],0,'arcsin(1)=pi/2','arcsin(2), real'], ['arccos','Arccos',[1],0,'arccos(-1)=pi','arccos(2), real'],
  ['arctan','Arctan',[0],0,'arctan(1)=pi/4','arctan(unknown)'], ['arccsc','Arccsc',[1],Math.PI/2,'arccsc(-1)=-pi/2','arccsc(0)'],
  ['arcsec','Arcsec',[1],0,'arcsec(-1)=pi','arcsec(0)'], ['arccot','Arccot',[1],Math.PI/4,'arccot(0)=pi/2; гілка O-02','arccot(unknown)'],
  ['sinh','Sinh',[0],0,'sinh(-1)=-sinh(1)','sinh(1000): nonfinite'], ['cosh','Cosh',[0],1,'cosh(-1)=cosh(1)','cosh(1000): nonfinite'],
  ['tanh','Tanh',[0],0,'tanh(1000)=1','tanh(unknown)'], ['csch','Csch',[1],1/Math.sinh(1),'csch(-1)=-csch(1)','csch(0)'],
  ['sech','Sech',[0],1,'sech(1000)≈0','sech(unknown)'], ['coth','Coth',[1],1/Math.tanh(1),'coth(-1)=-coth(1)','coth(0)'],
  ['arsinh','Arsinh',[0],0,'arsinh(-1)=-arsinh(1)','arsinh(unknown)'], ['arcosh','Arcosh',[1],0,'arcosh(1)=0','arcosh(0), real'],
  ['artanh','Artanh',[0],0,'artanh(.5)=ln(3)/2','artanh(1)'], ['arcsch','Arcsch',[1],Math.asinh(1),'arcsch(-1)','arcsch(0)'],
  ['arsech','Arsech',[1],0,'arsech(.5)=arcosh(2)','arsech(2), real'], ['arcoth','Arcoth',[2],Math.atanh(.5),'arcoth(-2)','arcoth(1)'],
  ['floor','Floor',[-1.2],-2,'floor(-1)=-1','floor(unknown)'], ['ceil','Ceil',[-1.2],-1,'ceil(0)=0','ceil(unknown)'],
  ['round','Round',[1.2],1,'round(-1.5): правило ties узгодити з базою','round(1.2,noninteger-digits)'],
  ['sign','Sign',[-2],-1,'sign(0)=0','sign(unknown)'], ['factorial','Factorial',[5],120,'0!=1','(-1)!'],
  ['nPr','Permutation',[5,2],20,'nPr(0,0)=1','nPr(2,-1)'], ['nCr','Binomial',[5,2],10,'nCr(0,0)=1','nCr(2,-1)'],
  ['gcd','GCD',[12,18],6,'gcd(0,6)=6','gcd(1.2,2)'], ['lcm','LCM',[4,6],12,'lcm(0,6)=0','lcm(1.2,2)'],
  ['mod','Mod',[17,5],2,'mod(-1,5)=4','mod(1,0)'], ['sigmoid','sigmoid',[0],.5,'sigmoid(±1000)=0/1','sigmoid(unknown)'],
  ['relu','relu',[-1],0,'relu(0)=0','relu(unknown)'], ['identity','identity',[-2],-2,'identity(0)=0','identity(nonfinite)']
];
const rows = scalar.map(([name,op,args,expected,boundary,error]) => ({ group:'D-10',name,ast:[op,...args],expected,boundary,error,
  module:'math/catalog/scalar + domain guards',phase:'E2/E7',path:'CE native; якщо probe не проходить — локальна числова операція/формула в спільному реєстрі' }));
const stats = [
  ['mean','Mean',2,'[1] → 1','[]'], ['median','Median',2,'[1,2] → 1.5','[]'], ['min','Min',1,'[1] → 1','[]'],
  ['max','Max',3,'[1] → 1','[]'], ['var','Variance',1,'[2,2] → 0','[1] sample'],
  ['stdev','StandardDeviation',1,'[2,2] → 0','[1] sample'], ['total','Sum',6,'[] → 0','non-numeric list'],
  ['count','Length',3,'[] → 0','non-list']
];
for(const [name,op,expected,boundary,error] of stats) rows.push({group:'D-13',name,ast:[op,['List',1,2,3]],expected,boundary,error,module:'math/analysis/statistics',phase:'E7',path:'CE probe; jStat/локальні reducers у разі розбіжності'});
const planned = (group,name,positive,boundary,error,module,path) => rows.push({group,name,positive,boundary,error,module,phase:group==='D-08'?'E6':'E7',path});
for(const [name,positive,boundary,error] of [
 ['stdevp','[1,2,3] → sqrt(2/3)','[1] → 0','[]'], ['varp','[1,2,3] → 2/3','[1] → 0','[]'],
 ['quartile','[1,2,3,4,5],2 → 3','q=0/4 → min/max','q=5'], ['quantile','[1,2,3],.5 → 2','p=0/1 → min/max','p<0'],
 ['cov','[1,2,3],[2,4,6] → 2','constant → 0','length mismatch'], ['covp','[1,2,3],[2,4,6] → 4/3','one pair → 0','length mismatch'],
 ['mad','[1,2,3] → 2/3','constant → 0','empty'], ['corr','[1,2,3],[2,4,6] → 1','negative linear → -1','zero variance'],
 ['spearman','[1,2,3],[3,2,1] → -1','ties: average ranks','zero rank variance'], ['stats','[1,2,3,4,5] → 1,2,3,4,5','single value','empty'],
 ['histogram','[0,1,1],width1 → bins 1,2','point at bin edge','width<=0'], ['dotplot','[1,1,2] → stacks 2,1','single point','width<=0'],
 ['boxplot','[1,2,3,4,5] → median3','all equal','empty']
]) planned('D-13',name,positive,boundary,error,'math/analysis/statistics + plot/geometry','jStat reducers + explicit quantile/rank/bin convention; статистичні графіки готує Worker');
for(const [name,params,support] of [['normaldist','0,1','real'],['tdist','1','real; shift/scale'],['chisqdist','2','x>=0'],['uniformdist','0,1','0<=x<=1'],['binomialdist','2,.5','0..2 integer'],['poissondist','1','nonnegative integer'],['geodist','.5','support convention; p=0 needs explicit semantics'],['discretedist','[0,1],[1,3]','finite declared values']]) {
  for(const method of ['pdf','cdf','inversecdf','random']) planned('D-13',`${name}.${method}`,`${name}(${params}).${method}(${method==='inversecdf'?'.5':method==='random'?'10':'1'})`,`${support}; p=0/1, tails`,method==='random'?'size>100000':'invalid distribution parameters/probability','math/analysis/distributions',`${name==='geodist'||name==='discretedist'?'локальна PMF/CDF':'jStat'} + discrete binary quantile + explicit materialization of random values`);
}
for(const [name,positive,boundary,error] of [
 ['ztest','mean1,n4,sigma1,null0 → score2,p≈.04550026','null equals mean → p1','sigma0/n<2'],
 ['ttest','mean1,n2,s1,null0 → score sqrt2,df1','null equals mean → p1','s0/n<2'],
 ['zproptest','60/100,null.5 → score2','0 or n successes','null p0/1: stderr0'],
 ['chisqtest','[[2,8],[4,6]] → score20/21,df1','independent table → score0','zero expected cell'],
 ['chisqgof','[10,20],expected[15,15] → score10/3','equal O/E → score0','expected<=0'],
 ['two-sample-z','means0/0 → score0','different variances','n<2'], ['two-sample-t','equal means → score0','Welch dof; paired variant separate','zero combined stderr'],
 ['two-sample-proportion','50/100 vs 50/100 → score0','pooled p; boundary0/1','n=0'],
 ['test.null','z score2 at null0','null shift changes score','invalid null'], ['test.p','z score2 → .0455002639','score0 → 1','unresolved test'],
 ['test.pleft','z score2 → .977249868','large negative tail','unresolved test'], ['test.pright','z score2 → .022750132','large positive tail','unresolved test'],
 ['test.score','z(mean1,n4,sigma1) → 2','score0','stderr0'], ['test.dof','t(n2) → 1','chi-square rows/columns','negative dof'],
 ['test.stderr','sigma1,n4 → .5','small positive sigma','n0'], ['test.conf','z(mean1,n4,sigma1),.95 → [.020018,1.979982]','confidence→0/1','confidence outside(0,1)'],
 ['test.conf.lower','previous interval → .020018','one-sided interval','invalid confidence'], ['test.conf.upper','previous interval → 1.979982','one-sided interval','invalid confidence'],
 ['test.estimate','mean1 → 1','proportion0/1','unresolved test']
]) planned('D-13',name,positive,boundary,error,'math/analysis/inference','explicit score/stderr/CI formulas + distribution CDF/SF; one/two sample semantics from Desmos Inference');
for(const [name,positive,boundary,error,path] of [
 ['with','x+1 with x=2 → 3; outer x unchanged','nested capture avoidance','dependency cycle','raw AST scope substitution'],
 ['recursion','factorial(5)=120; Fibonacci(40)=165580141','base n0/1','no base/depth>256','memoized, budgeted recurrence interpreter'],
 ['complex-add','(1+i)+(1-i)=2','zero','unresolved symbol','CE Complex'], ['complex-multiply','i²=-1','zero','nonfinite','CE Complex'],
 ['complex-divide','1/i=-i','1/(1+i)=(1-i)/2','division by zero','CE + raw domain'],
 ['conjugate','conj(1+i)=1-i','real unchanged','unknown symbol','CE Conjugate'], ['real','Re(1+i)=1','Re(i)=0','unknown symbol','CE Real'],
 ['imag','Im(1+i)=1','Im(1)=0','unknown symbol','CE Imaginary'], ['complex-abs','abs(3+4i)=5','abs(0)=0','unknown symbol','CE Abs'],
 ['arg','arg(i)=pi/2','negative real: branch','arg(0)','CE Arg + branch policy'], ['complex-roots','sqrt(-1)=i','principal square root and nth roots','real-mode sqrt(-1)','CE + explicit branch/real mode'],
 ['complex-exp-log','exp(i*pi)=-1','log(-1)=i*pi principal','log(0)','CE + principal branch'],
 ['complex-plot','1+i → (1,1)','zero at origin','unresolved/nonfinite coordinate','typed complex→point adapter E6/E7'],
 ['and','x>0 and x<2 at1 → true','at0 → false','non-boolean operand','lazy boolean raw AST'],
 ['or','x<0 or x>2 at3 → true','at1 → false','non-boolean operand','lazy boolean raw AST']
]) planned('D-14',name,positive,boundary,error,'math/runtime + math/analysis/recursion',path);
// Решта назв baseline 2D має явне місце реалізації; це mapping, не виконана conformance.
for(const [group,name,positive,boundary,error,module,path]of [
 ['D-03','rgb','rgb(255,0,0) → #ff0000','black/white','nonfinite channel','math/colors','channel normalization + typed color'],
 ['D-03','hsv','hsv(0,1,1) → red','hue wrap; saturation0','nonfinite','math/colors','piecewise HSV→RGB'],
 ['D-03','okhsv','okhsv(0,0,1) → white','black/white','nonfinite','math/colors','Oklab-based gamut mapping; reference fixtures needed'],
 ['D-03','oklab','oklab(0,0,0) → black','neutral L1 → white','nonfinite','math/colors','Oklab→linear sRGB matrices + explicit gamut policy'],
 ['D-03','oklch','oklch(0,0,0) → black','hue wrap','nonfinite','math/colors','polar→Oklab then same conversion'],
 ['D-08','repeat','repeat([2,4],[1,2]) → [2,4,4]','zero counts','negative/noninteger counts','math/collections','bounded list expansion'],
 ['D-08','join','join([1],[2]) → [1,2]','empty lists','non-list','math/collections','typed concatenation'],
 ['D-08','sort','sort([2,1,2]) → [1,2,2]','ties and sort keys','length mismatch','math/collections','stable keyed sort'],
 ['D-08','shuffle','shuffle([1,2,3]) preserves multiset','singleton','non-list','math/collections','Fisher–Yates + stored realized permutation'],
 ['D-08','unique','unique([1,2,1]) → [1,2]','empty','non-list','math/collections','stable typed equality'],
 ['D-08','for','x^2 for x=[1,2] → [1,4]','empty/continuous interval','unbounded enumeration','math/collections + plot/sampling','bounded comprehension scope; interval becomes sampled curve'],
 ['D-09','midpoint','midpoint((0,0),(2,4)) → (1,2)','same point','dimension mismatch','math/geometry','coordinate mean'],
 ['D-09','distance','distance((0,0),(3,4)) → 5','coincident → 0','nonfinite','math/geometry','hypot'],
 ['D-09','polygon','triangle (0,0),(1,0),(0,1)','collinear','invalid vertex','plot/geometry','closed vertex list + area fill'],
 ['D-09','r','r=2 → radius2','r0','nonfinite','plot/coordinates','polar parametric sampling'],
 ['D-09','theta','r=1 at theta=pi/2 → (0,1)','degrees/radians','unknown symbol','plot/coordinates','angle-mode adapter'],
 ['D-10','pi','pi≈3.141592653589793','sin(pi)≈0','assignment to reserved constant','math/catalog','CE Pi'],
 ['D-10','tau','tau=2*pi','cos(tau)≈1','assignment to reserved constant','math/catalog','constant alias 2*Pi'],
 ['D-10','e','e≈2.718281828459045','ln(e)=1','assignment to reserved constant','math/catalog','CE ExponentialE'],
 ['D-10','infinity','unbounded integral endpoint','finite domain restriction','infinity used as finite parameter','math/runtime','typed extended-real endpoint; numeric state stays finite'],
 ['D-10','viewport-width-height','1366x768 viewport → width1366,height768','resize invalidates dependents','negative dimension','math/runtime + plot/adapter','explicit read-only viewport symbols'],
 ['D-11','derivative','d/dx x² at2 → 4','abs corner','unsupported/nondifferentiable','math/analysis/calculus','CE D + guarded numerical fallback'],
 ['D-11','prime','f(x)=x²; f\u2032(2)=4','constant derivative0','recursive derivative','math/analysis/calculus','resolve user function before differentiation'],
 ['D-11','integral','integral0..1 x² → 1/3','reversed/zero interval','pole/nonconvergence','math/analysis/calculus','bounded adaptive Simpson; CE Measurement adapter'],
 ['D-11','summation','sum1..4 n=10','empty → 0','noninteger limits','math/analysis/calculus','bounded index scope'],
 ['D-11','product','prod1..4 n=24','empty → 1','overflow','math/analysis/calculus','bounded index scope'],
 ['D-12','linear-regression','2*x+1 → slope2,intercept1','constant response: R² undefined','rank deficient','math/analysis/regression','ml-matrix QR; residual SSE'],
 ['D-12','nonlinear-regression','2*exp(.5*x) → [2,.5]','ill-conditioned fit','nonconvergence','math/analysis/regression','ml-levenberg-marquardt + watchdog'],
 ['D-13','random-uniform','0<=random()<1','seed repeat; realized state persisted','invalid sample size','math/analysis/random','explicit PRNG state and materialized output'],
 ['D-13','random-list','[2,4].random() belongs to list','singleton','empty','math/analysis/random','bounded index sampling and materialization'],
 ['D-15','action','a=1; a→a+1 results2','one atomic update','cycle/invalid target','interaction/actions','typed command transaction'],
 ['D-15','tone','tone(440) has 440Hz','gain0 silence; explicit start','invalid frequency/gain','interaction/audio','Web Audio; bounds/semantics E8']
]){planned(group,name,positive,boundary,error,module,path);rows.at(-1).phase=({'D-03':'E6/E7','D-08':'E6','D-09':'E6','D-15':'E8'})[group]||'E7';}
export const catalog = rows;
