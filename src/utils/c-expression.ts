import * as acorn from 'acorn';

// C mode: the source is a C expression, with int (32 bits) and double values, as in
//   for (int t = 0; ; t++) putchar(<expression>);
// It is parsed as JavaScript, whose syntax is the same for the accepted subset, then translated
// to JavaScript code that computes what C does.

type Type = 'int' | 'double';

interface Typed {
  type: Type;
  js: string;
}

// Any acorn node: the types of acorn have no common shape for the fields read here
type Node = acorn.Node & { [key: string]: any };

export type CCompilation =
  | { ok: true; js: string }
  | { ok: false; message: string; start: number; end: number };

// JavaScript code of the functions of math.h, and their number of arguments when it is not 1
const MATH_FUNCTIONS: Record<string, string> = {
  sin: 'Math.sin',
  cos: 'Math.cos',
  tan: 'Math.tan',
  asin: 'Math.asin',
  acos: 'Math.acos',
  atan: 'Math.atan',
  atan2: 'Math.atan2',
  sinh: 'Math.sinh',
  cosh: 'Math.cosh',
  tanh: 'Math.tanh',
  exp: 'Math.exp',
  log: 'Math.log',
  log2: 'Math.log2',
  log10: 'Math.log10',
  sqrt: 'Math.sqrt',
  cbrt: 'Math.cbrt',
  pow: 'Math.pow',
  floor: 'Math.floor',
  ceil: 'Math.ceil',
  trunc: 'Math.trunc',
  fabs: 'Math.abs',
  fmod: 'fmod',
  round: 'round',
};
const ARITY: Record<string, number> = { atan2: 2, pow: 2, fmod: 2 };

/** Functions available in C mode */
export const C_FUNCTIONS = ['abs', ...Object.keys(MATH_FUNCTIONS)];

// Words that JavaScript accepts as variable names, but not C
const RESERVED = new Set(
  (
    'auto char const double enum extern float goto inline int long register restrict short signed ' +
    'sizeof static struct typedef union unsigned volatile asm typeof main putchar ' +
    'NULL EOF stdin stdout stderr NAN INFINITY'
  ).split(' '),
);

const INT_LITERAL = /^(0[xX][\da-fA-F]+|0[0-7]*|[1-9]\d*)$/;
const DOUBLE_LITERAL = /^(\d+\.\d*|\.\d+|\d+(?=[eE]))([eE][+-]?\d+)?$/;
const INT_MAX = 2147483647;

// Cases that C leaves undefined follow x86, except the division by zero, which gives 0 instead
// of stopping the program.
const RUNTIME = `
const d2i = (x) => (x > -2147483649 && x < 2147483648 ? Math.trunc(x) | 0 : -2147483648);
const div = (a, b) => (b === 0 ? 0 : (a / b) | 0);
const mod = (a, b) => (b === 0 ? 0 : a % b | 0);
const fmod = (a, b) => a % b;
const round = (x) => {
  const whole = Math.trunc(x);
  return Math.abs(x - whole) >= 0.5 ? whole + Math.sign(x) : whole;
};
`;

class CError extends Error {
  constructor(
    message: string,
    readonly start: number,
    readonly end: number,
  ) {
    super(message);
  }
}

function fail(message: string, node: Node): never {
  throw new CError(message, node.start, node.end);
}

const int = (js: string): Typed => ({ type: 'int', js });
const double = (js: string): Typed => ({ type: 'double', js });
const toInt = (value: Typed) => (value.type === 'int' ? value.js : `d2i(${value.js})`);

// JavaScript has no casts, but it has unary operators with the same precedence. Neither exists in
// C, so they can stand for casts once the source is known not to use them.
const CAST_OPERATORS: Record<string, string> = { int: 'void', double: 'typeof' };

function parse(source: string): Node {
  // Every replacement keeps the length of the text, so that errors are located in the source
  const blank = (text: string) => text.replace(/[^\n\r]/g, ' ');
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n\r]*/g, blank);

  // Texts that C and JavaScript would not split into the same tokens
  const failOnMatch = (pattern: RegExp, message: string, text = code) => {
    const match = pattern.exec(text);
    if (match) throw new CError(message, match.index, match.index + match[0].length);
  };
  failOnMatch(
    /[^\t\n\r\x20-\x7e]|\\/,
    'C mode only accepts ASCII characters, without backslashes.',
    source,
  );
  failOnMatch(/<!--|-->/, 'Add spaces: JavaScript reads this as a comment.');
  failOnMatch(
    /\b0[xX][\da-fA-F]*[eE][+-]/,
    'Add a space before the sign: C reads this as a single number.',
  );
  failOnMatch(/\b(void|typeof)\b/, 'C mode does not support this syntax.');
  failOnMatch(
    /\(\s*(unsigned|signed|char|short|long|float)\b[\w\s]*\)/,
    'C mode only supports the casts (int) and (double).',
  );
  const withoutCasts = code.replace(/(?<!\w)\(\s*(int|double)\s*\)/g, (cast, type) =>
    CAST_OPERATORS[type].padEnd(cast.length),
  );

  let program: Node;
  try {
    program = acorn.parse(withoutCasts, { ecmaVersion: 2021, sourceType: 'script' });
  } catch (e) {
    const { pos = 0, message } = e as { pos?: number; message: string };
    throw new CError(`Parse error: ${message}`, pos, pos + 1);
  }

  const [statement, extra] = program.body as Node[];
  if (!statement) throw new CError('C mode expects an expression.', 0, source.length);
  if (statement.type !== 'ExpressionStatement') {
    fail('C mode only accepts an expression, without statements.', statement);
  }
  if (extra) fail('C mode only accepts a single expression.', extra);
  return statement.expression;
}

function translateBinary(operator: string, a: Typed, b: Typed, node: Node): Typed {
  const areInts = a.type === 'int' && b.type === 'int';
  switch (operator) {
    // The spaces keep signs apart: "a- -1"
    case '+':
    case '-':
      return areInts
        ? int(`(${a.js} ${operator} ${b.js}|0)`)
        : double(`(${a.js} ${operator} ${b.js})`);
    case '*':
      return areInts ? int(`Math.imul(${a.js},${b.js})`) : double(`(${a.js}*${b.js})`);
    case '/':
      return areInts ? int(`div(${a.js},${b.js})`) : double(`(${a.js}/${b.js})`);
    case '==':
    case '!=':
    case '<':
    case '>':
    case '<=':
    case '>=':
      return int(`(${a.js}${operator}${b.js}?1:0)`);
    case '%':
    case '&':
    case '|':
    case '^':
    case '<<':
    case '>>':
      if (!areInts) fail(`C does not allow "${operator}" on a decimal number.`, node);
      return int(operator === '%' ? `mod(${a.js},${b.js})` : `(${a.js}${operator}${b.js})`);
  }
  return fail(`"${operator}" does not exist in C.`, node);
}

function translateLiteral(node: Node): Typed {
  if (typeof node.value !== 'number') fail('C mode only accepts numbers.', node);
  if (INT_LITERAL.test(node.raw)) {
    if (node.value > INT_MAX) fail('This number is too large for an int.', node);
    return int(String(node.value));
  }
  if (DOUBLE_LITERAL.test(node.raw)) {
    if (!Number.isFinite(node.value)) fail('This number is too large.', node);
    return double(String(node.value));
  }
  return fail(`"${node.raw}" is not a number in C.`, node);
}

function translateExpression(node: Node, variables: Set<string>): Typed {
  const translate = (child: Node) => translateExpression(child, variables);

  switch (node.type) {
    case 'Literal':
      return translateLiteral(node);

    case 'Identifier':
      if (node.name === 't') return int('t');
      if (variables.has(node.name)) return int(`v_${node.name}`);
      return fail(`"${node.name}" is not defined in C mode.`, node);

    case 'UnaryExpression': {
      const value = translate(node.argument);
      switch (node.operator) {
        case CAST_OPERATORS.int:
          return int(toInt(value));
        case CAST_OPERATORS.double:
          return double(value.js);
        case '+':
          return value;
        case '-':
          return value.type === 'int' ? int(`(- ${value.js}|0)`) : double(`(- ${value.js})`);
        case '!':
          return int(`(${value.js}!=0?0:1)`);
        case '~':
          if (value.type !== 'int') fail('C does not allow "~" on a decimal number.', node);
          return int(`(~${value.js})`);
      }
      return fail(`"${node.operator}" does not exist in C.`, node);
    }

    case 'BinaryExpression':
      return translateBinary(node.operator, translate(node.left), translate(node.right), node);

    case 'LogicalExpression':
      if (node.operator === '??') fail('"??" does not exist in C.', node);
      return int(
        `(${translate(node.left).js}!=0${node.operator}${translate(node.right).js}!=0?1:0)`,
      );

    case 'ConditionalExpression': {
      const test = translate(node.test);
      const a = translate(node.consequent);
      const b = translate(node.alternate);
      const type = a.type === 'int' && b.type === 'int' ? 'int' : 'double';
      return { type, js: `(${test.js}!=0?${a.js}:${b.js})` };
    }

    case 'CallExpression': {
      const name: string = node.callee.type === 'Identifier' ? node.callee.name : '';
      if (name === 'int') fail('In C, write (int)(...) instead of int(...).', node.callee);
      if (node.optional || !C_FUNCTIONS.includes(name)) {
        fail(`${name ? `"${name}"` : 'This'} is not a function in C mode.`, node.callee);
      }
      const arity = ARITY[name] ?? 1;
      if (node.arguments.length !== arity) {
        fail(`"${name}" expects ${arity} argument${arity > 1 ? 's' : ''}.`, node);
      }
      const args = (node.arguments as Node[]).map(translate);
      if (name === 'abs') return int(`(Math.abs(${toInt(args[0])})|0)`);
      return double(`${MATH_FUNCTIONS[name]}(${args.map((arg) => arg.js).join(',')})`);
    }

    case 'SequenceExpression': {
      const values = (node.expressions as Node[]).map(translate);
      return {
        type: values[values.length - 1].type,
        js: `(${values.map((value) => value.js).join(',')})`,
      };
    }

    case 'AssignmentExpression':
      return fail('C mode only accepts assignments separated by commas: a=t>>4,b=a*3,a^b', node);

    case 'ArrayExpression':
    case 'MemberExpression':
      return fail('C mode does not support arrays and properties.', node);
  }
  return fail('C mode does not support this syntax.', node);
}

function translateProgram(source: string): string {
  const root = parse(source);
  const items: Node[] = root.type === 'SequenceExpression' ? root.expressions : [root];

  // Variables are static ints: they start at 0 and keep their value between samples
  const variables = new Set<string>();
  for (const { type, left } of items) {
    if (type !== 'AssignmentExpression') continue;
    if (left.type !== 'Identifier') fail('C mode only accepts assignments to variables.', left);
    if (left.name === 't') fail('C mode does not allow changing t.', left);
    if (RESERVED.has(left.name) || C_FUNCTIONS.includes(left.name) || left.name.includes('$')) {
      fail(`"${left.name}" cannot be the name of a variable in C.`, left);
    }
    variables.add(left.name);
  }

  const values = items.map((item) => {
    if (item.type !== 'AssignmentExpression') return translateExpression(item, variables);
    const variable = `v_${item.left.name}`;
    const operator = item.operator.slice(0, -1);
    const right = translateExpression(item.right, variables);
    const value = operator ? translateBinary(operator, int(variable), right, item) : right;
    return int(`(${variable}=${toInt(value)})`);
  });

  const last = values.pop()!;
  const steps = [...values.map((value) => value.js), `${toInt(last)}&255`];
  const declarations = [...variables].map((name) => `let v_${name}=0;\n`).join('');
  return `${RUNTIME}${declarations}return (t) => (${steps.join(',')});`;
}

/**
 * Translates a C expression to the body of a JavaScript function, which returns the function
 * that computes the sample t, from 0 to 255. Fails on anything outside the accepted syntax: the
 * result only contains code written here, never the text of the source.
 */
export function compileC(source: string): CCompilation {
  try {
    return { ok: true, js: translateProgram(source) };
  } catch (e) {
    if (e instanceof CError) {
      return { ok: false, message: e.message, start: e.start, end: e.end };
    }
    if (e instanceof RangeError) {
      // Stack overflow
      const message = 'This expression has too many nested levels.';
      return { ok: false, message, start: 0, end: source.length };
    }
    throw e;
  }
}
