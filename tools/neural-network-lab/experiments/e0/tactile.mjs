import { mkdir, writeFile } from 'node:fs/promises';
import { activations } from './network-fixture.mjs';
// Пробний фізичний формат SVG у mm; придатність для embossing перевіряє E9 на пристрої.
const lines = [];
for (const [index, shift] of [[0, 1], [1, 3]]) {
  const points = Array.from({ length: 201 }, (_, i) => {
    const x = i / 40;
    return `${20 + 32 * x},${150 - 100 * activations.sigmoid(5 * (x - shift))}`;
  }).join(' ');
  lines.push(`<polyline points="${points}" fill="none" stroke="black" stroke-width="0.8" ${index ? 'stroke-dasharray="3 3"' : ''}/>`);
}
// Реальні Unicode-клітинки MathCAT для 1/2, шість крапок як геометрія, без залежності від шрифту.
const cells = '⠼⠁⠌⠃', dots = [];
for (const [i, char] of [...cells].entries()) {
  const bits = char.codePointAt(0) - 0x2800;
  // Unicode Braille кодує крапки бітовою маскою; fixture використовує тільки крапки 1–6.
  for (let dot = 0; dot < 6; dot++) {
    if (bits & (1 << dot)) {
      dots.push(`<circle cx="${20 + i * 6.2 + (dot >= 3 ? 2.5 : 0)}" cy="${180 + (dot % 3) * 2.5}" r="0.75"/>`);
    }
  }
}
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="210mm" viewBox="0 0 210 210"><title>Проба тактильного формату E0</title><desc>Дві сигмоїди: суцільна та штрихова. Масштаб x: 32 mm/unit, y: 100 mm/unit. Braille fixture 1/2. Не перевірено на embossing-пристрої.</desc><path d="M20 20V150H190" fill="none" stroke="black" stroke-width="0.5"/>${lines.join('')}${dots.join('')}</svg>`;
await mkdir(new URL('./artifacts/',import.meta.url),{recursive:true});
await writeFile(new URL('./artifacts/tactile.svg',import.meta.url),svg);
console.log(JSON.stringify({format:'SVG',sizeMm:[210,210],curveStyles:2,brailleCells:cells.length,physicalValidation:'unverified'}));
