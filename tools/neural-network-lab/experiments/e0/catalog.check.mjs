import { mkdir, writeFile } from 'node:fs/promises';
import { engine } from './math.mjs';
import { catalog } from './catalog.mjs';
const ce = engine();
const results = catalog.map(row => {
  if (!row.ast) return { ...row, status: `mapped-for-${row.phase}; not executed here` };
  try {
    const value = ce.box(row.ast).N();
    return { ...row, observed: value.json, status: Number.isFinite(value.re) && value.im === 0 && Math.abs(value.re-row.expected) <= 1e-10 ? 'native-positive-pass' : 'adapter-required' };
  } catch (error) { return { ...row, status: 'adapter-required', diagnostic: error.message }; }
});
await mkdir(new URL('./artifacts/',import.meta.url),{recursive:true});
await writeFile(new URL('./artifacts/catalog.json',import.meta.url),JSON.stringify(results,null,2));
console.log(JSON.stringify({cases:results.length,nativePositivePass:results.filter(r=>r.status==='native-positive-pass').length,
  adapterRequired:results.filter(r=>r.status==='adapter-required').map(r=>({name:r.name,observed:r.observed})),
  note:'Boundary/error cases are specified for E2/E7, not counted as executed conformance tests.'},null,2));
