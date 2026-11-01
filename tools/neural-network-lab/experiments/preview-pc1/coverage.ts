export const ranges = segments => {
  const result: number[][] = [];
  for (const s of segments) {
    if (s.length < 2) continue;
    const a=s[0][0], b=s.at(-1)[0], last=result.at(-1);
    if (last && a<=last[1]) last[1]=Math.max(last[1],b);
    else result.push([a,b]);
  }
  return result;
};
export const contains = (next, old) => old.every(([a,b])=>next.some(([c,d])=>c<=a && d>=b));
export const accepts = (m,key,last,live=true) => live && m.key===key && Number.isSafeInteger(m.sequence) && m.sequence>last;
