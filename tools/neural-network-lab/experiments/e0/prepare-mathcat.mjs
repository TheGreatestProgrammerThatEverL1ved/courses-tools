import { mkdir, writeFile, readFile, cp } from 'node:fs/promises';
import { createHash } from 'node:crypto';
// Офіційна незмінна WASM-збірка; вихідні файли не редагуються й не комітяться.
const commit = 'dc49a1383d30d6c8eec5f829e0ab3e68908a0d58';
const files = ['index.html','index-a46e1d452c1defac.css','math_cat_demo-d319f23e5f009e4d.js','math_cat_demo-d319f23e5f009e4d_bg.wasm'];
const expected = ['be55885a3cb273c841d045943aa051e4157fe593395ca9559713de318c32a93f','7981f2d0e46196cc4ba8a81a04995c16e373d4856fab8a007bc5b1599b765537','45418f28c13056b3a6c5cedf6028c8cf13cde82f5eafeeaf437a013c986c3748','2415cb137d5ccd91623b25f3fcfc084696e17135d388ea8dfec3f286e247dcaf'];
const directory = new URL('./artifacts/mathcat/MathCATDemo/',import.meta.url);
await mkdir(directory,{recursive:true});
const hashes = {};
for(const file of files) {
  const response = await fetch(`https://raw.githubusercontent.com/daisy/MathCATDemo/${commit}/${file}`, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error(`${file}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  hashes[file] = createHash('sha256').update(bytes).digest('hex');
  if(hashes[file] !== expected[files.indexOf(file)]) throw Error(`sha256 mismatch: ${file}`);
  await writeFile(new URL(file,directory),bytes);
}
await writeFile(new URL('./artifacts/mathcat/index.html',import.meta.url),'<!doctype html><a href="/MathCATDemo/">MathCAT E0</a>');
// Адаптована локальна копія з окремим шляхом; оригінали вище лишаються незмінними.
const local = new URL('./artifacts/mathcat-local/',import.meta.url);
await cp(new URL('./artifacts/mathcat/',import.meta.url),local,{recursive:true});
const source=await readFile(new URL('MathCATDemo/index.html',local),'utf8');
await writeFile(new URL('MathCATDemo/index.html',local),source
  .replace('https://cdn.jsdelivr.net/npm/mathjax@4/tex-mml-chtml.js','/mathjax/tex-mml-chtml.js')
  .replace("'[tex]/mhchem', ",'').replace("tex: {packages: {'[+]': ['mhchem']}},",'tex: {},')
  .replace('MathJax = {',"MathJax = { output: {fontPath: '/mathjax-fonts/%%FONT%%-font'},"));
await cp(new URL('../../../../node_modules/mathjax/',import.meta.url),new URL('mathjax/',local),{recursive:true});
await cp(new URL('../../../../node_modules/@mathjax/mathjax-newcm-font/',import.meta.url),new URL('mathjax-fonts/mathjax-newcm-font/',local),{recursive:true});
console.log(JSON.stringify({commit,hashes},null,2));
