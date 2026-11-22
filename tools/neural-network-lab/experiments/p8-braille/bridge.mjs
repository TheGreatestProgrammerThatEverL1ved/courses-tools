// Test-only proof of the existing parser/runtime boundary, not a product adapter.
// Only serializes inert AST nodes produced by this probe.
const group = value => `{${value}}`;
const additive = ast => Array.isArray(ast) && (ast[0] === 'Add' || ast[0] === 'Subtract');
const operand = (ast, text) => additive(ast) ? `(${text})` : text;

export function sourceFor(ast) {
  if (typeof ast === 'number') return String(ast);
  if (typeof ast === 'string') {
    if (ast === 'e' || ast === 'i') throw new Error(`Reserved product symbol: ${ast}`);
    return ast;
  }
  const [head, ...args] = ast;
  if (head === 'Subscript') return `${args[0]}_${group(args[1])}`;
  if (head === 'Which') {
    const rows = [];
    for (let i = 0; i < args.length; i += 2) rows.push(`${sourceFor(args[i + 1])}&${sourceFor(args[i])}`);
    return `\\begin{cases}${rows.join('\\\\')}\\end{cases}`;
  }
  const [a, b] = args.map(sourceFor);
  switch (head) {
    case 'Divide': return `\\frac${group(a)}${group(b)}`;
    case 'Power': return `${a}^${group(b)}`;
    case 'Sqrt': return `\\sqrt${group(a)}`;
    case 'Root': return `\\sqrt[${b}]${group(a)}`;
    case 'Negate': return `-${a}`;
    case 'Add': return `${operand(args[0], a)}+${operand(args[1], b)}`;
    case 'Subtract': return `${operand(args[0], a)}-${operand(args[1], b)}`;
    case 'Less': return `${a}<${b}`;
    case 'Greater': return `${a}>${b}`;
    case 'Equal': return `${a}=${b}`;
    default: throw new Error(`Unexpected probe AST head: ${head}`);
  }
}
