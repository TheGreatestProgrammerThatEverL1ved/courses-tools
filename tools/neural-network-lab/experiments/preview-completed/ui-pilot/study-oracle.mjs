import assert from 'node:assert/strict';
export const value=(id,x)=>id==='line'?x-12:id==='square'?x*x:id==='pole'?1/x:1/(1+Math.exp(-1e6*(x-.123456789)));
export function union(ranges) {
  const out=[];for(const [l,r] of ranges.filter(([l,r])=>r>l).sort((a,b)=>a[0]-b[0])) {
    if(out.length&&l<=out.at(-1)[1])out.at(-1)[1]=Math.max(r,out.at(-1)[1]);else out.push([l,r]);
  }return out;
}
export const span=rs=>rs.reduce((n,[l,r])=>n+r-l,0);
export const intersection=(a,b)=>union(a.flatMap(([l,r])=>b.map(([x,y])=>[Math.max(l,x),Math.min(r,y)])));
export function visible(id,v) {
  const {xMin:l,xMax:r,yMin:a,yMax:b}=v;let rs;
  if(id==='line')rs=[[a+12,b+12]];
  if(id==='square')rs=b<0?[]:[[-Math.sqrt(b),-Math.sqrt(Math.max(0,a))],[Math.sqrt(Math.max(0,a)),Math.sqrt(b)]];
  if(id==='pole')rs=[...(a<0?[[b>=0?-Infinity:1/b,1/a]]:[]),...(b>0?[[1/b,a<=0?Infinity:1/a]]:[])];
  if(id==='sigmoid') {
    const inv=y=>.123456789+Math.log(y/(1-y))/1e6;
    rs=b<=0||a>=1?[]:[[a<=0?-Infinity:inv(a),b>=1?Infinity:inv(b)]];
  }
  return intersection(rs,[[l,r]]);
}
// Independent parametric segment/rectangle intersection, no product clip import.
export function clippedRanges(segments,v) {
  const rs=[];for(const s of segments)for(let i=1;i<s.length;i++) {
    const p=s[i-1],q=s[i];let lo=0,hi=1;
    for(const [j,min,max] of [[0,v.xMin,v.xMax],[1,v.yMin,v.yMax]]) {
      const d=q[j]-p[j];if(!d){if(p[j]<min||p[j]>max){hi=-1;break;}}
      else {const a=(min-p[j])/d,b=(max-p[j])/d;lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));}
    }
    if(hi>lo)rs.push([p[0]+lo*(q[0]-p[0]),p[0]+hi*(q[0]-p[0])]);
  }return union(rs);
}
export function inspect(id,stats,baseline,initial,checkBaseline=true) {
  const v={xMin:stats.box[0],xMax:stats.box[2],yMin:stats.box[3],yMax:stats.box[1],width:stats.width,height:stats.height};
  const segments=stats.curves.map(c=>c.x.map((x,i)=>[x,c.y[i]]));
  const actual=clippedRanges(segments,v),expected=visible(id,v),b=clippedRanges(baseline,v),full=span(expected);
  const covered=span(intersection(actual,expected)),loss=span(b)-span(intersection(b,actual));
  if(checkBaseline)assert.ok(loss<=1e-9,'independent B union lost: '+loss);
  let maxError=0,maxExtraError=0,poleBridges=0;
  for(const s of segments)for(let i=0;i<s.length;i++) {
    for(const f of i?[0,.25,.5,.75,1]:[1]) {
      const p=s[Math.max(0,i-1)],q=s[i],x=p[0]*(1-f)+q[0]*f,y=p[1]*(1-f)+q[1]*f;
      const error=Math.abs(y-value(id,x))*v.height/(v.yMax-v.yMin);maxError=Math.max(error,maxError);
      if(!b.some(([l,r])=>x>=l-1e-10&&x<=r+1e-10))maxExtraError=Math.max(error,maxExtraError);
    }
    if(i&&id==='pole'&&s[i-1][0]<=0&&s[i][0]>=0)poleBridges++;
  }
  assert.equal(poleBridges,0);assert.ok(maxExtraError<=.505,'extra geometry pixel oracle: '+maxExtraError);
  const baselineScaleOK=v.width/(v.xMax-v.xMin)<=initial.width/(initial.xMax-initial.xMin)
    &&v.height/(v.yMax-v.yMin)<=initial.height/(initial.yMax-initial.yMin);
  if(baselineScaleOK)assert.ok(maxError<=.505,'all geometry pixel oracle: '+maxError);
  return {coverage:full?covered/full:null,empty:full>0&&covered<=1e-12,incomplete:full>0&&covered<full-1e-9,
    maxError,maxExtraError,baselineScaleOK,loss,checkBaseline,vertices:segments.reduce((n,s)=>n+s.length,0)};
}
