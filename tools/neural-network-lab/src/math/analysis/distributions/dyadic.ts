// A finite binary64 number is an integer in units of 2^-1074. Keeping
// those integer units until the last rounding preserves subnormal sums
// and affine blends with nearly cancelling terms.
const bits=new DataView(new ArrayBuffer(8));
export const ONE_UNITS=1n<<1074n;
export function floatUnits(x:number):bigint{
  bits.setFloat64(0,x);
  const b=bits.getBigUint64(0), e=Number((b>>52n)&0x7ffn), m=b&0xfffffffffffffn;
  const units=e===0?m:((1n<<52n)|m)<<BigInt(e-1);
  return x<0?-units:units;
}
export function binaryFraction(x:number):readonly [bigint,bigint]{
  const n=floatUnits(x),factor=n&-n;
  return [n/factor,ONE_UNITS/factor];
}

function nearest(n:bigint,d:bigint):number{
  const q=n/d, twice=2n*(n-q*d);
  return Number(twice>d||(twice===d&&(q&1n)!==0n)?q+1n:q);
}

/** Round a nonnegative ratio at most one once, with ties to even. */
export function probabilityRatio(n:bigint,d:bigint):number{
  if(n===0n)return 0;
  if(n===d)return 1;
  const gap=d.toString(2).length-n.toString(2).length;
  const shift=Math.min(1074,52+gap+((n<<BigInt(gap))<d?1:0));
  return nearest(n<<BigInt(shift),d)*2**-shift;
}

export function isExactProbabilityRatio(n:bigint,d:bigint,p:number):boolean{
  return (n<<1074n)===floatUnits(p)*d;
}

/** Least numerator whose ratio to d rounds to at least p, for 0 < p < 1. */
export function probabilityThreshold(p:number,d:bigint):bigint{
  const target=floatUnits(p),b=bits.getBigUint64(0);
  bits.setBigUint64(0,b-1n);
  // The midpoint with p's predecessor is included iff p is even.
  const midpoint=(target+floatUnits(bits.getFloat64(0)))*d;
  const below=midpoint>>1075n;
  return (b&1n)===0n&&(below<<1075n)===midpoint?below:below+1n;
}

export function affineBlend(a:number,b:number,p:number):number{
  if(p===0)return a;
  if(p===1)return b;
  const fraction=floatUnits(p);
  const value=floatUnits(a)*(ONE_UNITS-fraction)+floatUnits(b)*fraction;
  if(value===0n)return 0;
  const abs=value<0n?-value:value;
  // Multiplication of two values in units of 2^-1074 gives 2^-2148.
  const shift=Math.max(1074,abs.toString(2).length-53);
  return (value<0n?-1:1)*nearest(abs,1n<<BigInt(shift))*2**(shift-2148);
}
