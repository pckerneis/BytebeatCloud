import * as acorn from 'acorn';

// C mode: the source is a C expression, with int, unsigned int (32 bits) and double values, as in
//   for (int t = 0; ; t++) putchar(<expression>);
// It is parsed as JavaScript, whose syntax is the same for the accepted subset, then translated
// to JavaScript code that computes what C does.
//
// Posts are stored as they were written, so a change here also applies to the published ones.
// Accepting more syntax is safe, but accepted expressions must keep their sound and stay
// accepted. tests/c-mode compares them with gcc.

type Type = 'int' | 'unsigned' | 'double';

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
  asinh: 'Math.asinh',
  acosh: 'Math.acosh',
  atanh: 'Math.atanh',
  exp: 'Math.exp',
  expm1: 'Math.expm1',
  log: 'Math.log',
  log1p: 'Math.log1p',
  log2: 'Math.log2',
  log10: 'Math.log10',
  sqrt: 'Math.sqrt',
  cbrt: 'Math.cbrt',
  pow: 'Math.pow',
  hypot: 'Math.hypot',
  floor: 'Math.floor',
  ceil: 'Math.ceil',
  trunc: 'Math.trunc',
  fabs: 'Math.abs',
  fmod: 'fmod',
  round: 'round',
};
const ARITY: Record<string, number> = { atan2: 2, pow: 2, hypot: 2, fmod: 2 };

/** Functions available in C mode */
export const C_FUNCTIONS = ['abs', ...Object.keys(MATH_FUNCTIONS)];

// Words that JavaScript accepts as variable names, but not C
const RESERVED = new Set(
  (
    'auto char const double enum extern float goto inline int long register restrict short signed ' +
    'sizeof static struct typedef union unsigned volatile asm typeof main putchar ' +
    'NULL EOF stdin stdout stderr NAN INFINITY M_PI'
  ).split(' '),
);

const INT_LITERAL = /^(0[xX][\da-fA-F]+|0[bB][01]+|0[0-7]*|[1-9]\d*)$/;
const DOUBLE_LITERAL = /^(\d+\.\d*|\.\d+|\d+(?=[eE]))([eE][+-]?\d+)?$/;
const INT_MAX = 0x7fffffff;
const UNSIGNED_MAX = 0xffffffff;

// Cases that C leaves undefined follow x86, except the division by zero, which gives 0 instead
// of stopping the program.
const RUNTIME = `
const d2i = (x) => (x > -2147483649 && x < 2147483648 ? Math.trunc(x) | 0 : -2147483648);
const d2u = (x) => Math.trunc(x) >>> 0;
const div = (a, b) => (b === 0 ? 0 : (a / b) | 0);
const mod = (a, b) => (b === 0 ? 0 : a % b | 0);
const divu = (a, b) => (b === 0 ? 0 : (a / b) >>> 0);
const modu = (a, b) => (b === 0 ? 0 : a % b);
// The end of a string is a 0. What comes after is undefined in C
const char = (bytes, index) => (bytes.charCodeAt(index) << 24) >> 24;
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
const unsigned = (js: string): Typed => ({ type: 'unsigned', js });
const double = (js: string): Typed => ({ type: 'double', js });

function toInt({ type, js }: Typed): string {
  if (type === 'double') return `d2i(${js})`;
  return type === 'int' ? js : `(${js}|0)`;
}

function toUnsigned({ type, js }: Typed): string {
  if (type === 'double') return `d2u(${js})`;
  return type === 'unsigned' ? js : `(${js}>>>0)`;
}

// Type to which C converts two operands before an operation
function commonType(a: Typed, b: Typed): Type {
  if (a.type === 'double' || b.type === 'double') return 'double';
  return a.type === 'unsigned' || b.type === 'unsigned' ? 'unsigned' : 'int';
}

// A number of any type is a valid double as it is
function convert(value: Typed, type: Type): string {
  if (type === 'double') return value.js;
  return type === 'int' ? toInt(value) : toUnsigned(value);
}

// JavaScript has no casts, but it has unary operators with the same precedence. Neither exists in
// C, so they can stand for casts once the source is known not to use them.
const CAST_OPERATORS: Record<Type, string> = {
  int: 'void',
  unsigned: 'delete',
  double: 'typeof',
};

// A reading or an assignment of a variable
interface Access {
  name: string;
  position: number;
  isWrite: boolean;
}

interface Program {
  source: string;
  root: Node;
  /** The source as given to the JavaScript parser, with the same positions */
  code: string;
  /** Types of the elements of the arrays, by position of their opening brace */
  arrays: Map<number, Type>;
  accesses: Access[];
}

const ARRAY_HINT = 'write (int[]){1,2,3,4}[t>>12&3], with int, unsigned or double numbers.';

function parse(source: string): Program {
  // Every replacement keeps the length of the text, so that errors are located in the source
  const blank = (text: string) => text.replace(/[^\n\r]/g, ' ');
  // The content of strings, except backslashes, is hidden from the checks below. It is read in
  // the source afterwards.
  const code = source.replace(/"[^"\n\r]*"|'[^'\n\r]*'|\/\*[\s\S]*?\*\/|\/\/[^\n\r]*/g, (text) =>
    text.startsWith('/')
      ? blank(text)
      : text[0] + text.slice(1, -1).replace(/[^\\]/g, '_') + text[0],
  );

  // Texts that C and JavaScript would not split into the same tokens
  const failOnMatch = (pattern: RegExp, message: string, text = code) => {
    const match = pattern.exec(text);
    if (match) throw new CError(message, match.index, match.index + match[0].length);
  };
  // C joins the two lines, even in a comment
  failOnMatch(
    /\\[ \t]*[\n\r]/,
    'C mode does not support a backslash at the end of a line.',
    source,
  );
  failOnMatch(/\\/, 'C mode only supports backslashes in comments.');
  failOnMatch(
    /[^\t\n\r\x20-\x7e]+/,
    'C mode only accepts these characters in comments and in strings.',
  );
  failOnMatch(/<!--|-->/, 'Add spaces: JavaScript reads this as a comment.');
  failOnMatch(
    /\b0[xX][\da-fA-F]*[eE][+-]/,
    'Add a space before the sign: C reads this as a single number.',
  );
  failOnMatch(/\b(void|typeof|delete)\b/, 'C mode does not support this syntax.');
  failOnMatch(
    /\(\s*(?!unsigned(\s+int)?\s*\))(unsigned|signed|char|short|long|float)\b[\w\s]*\)/,
    'C mode only supports the casts (int), (unsigned) and (double).',
  );
  let translated = code.replace(
    /(?<!\w)\(\s*(int|unsigned|double)(?:(?<=unsigned)\s+int)?\s*\)/g,
    (cast, type: Type) => CAST_OPERATORS[type].padEnd(cast.length),
  );

  // (int[]){1,2} becomes [1,2]. The innermost arrays come first, as an element can read an array.
  const arrays = new Map<number, Type>();
  for (let previous = ''; previous !== translated; ) {
    previous = translated;
    translated = previous.replace(
      /(\(\s*(int|unsigned|double)(?:(?<=unsigned)\s+int)?\s*\[\s*\]\s*\)\s*)\{([^{}]*)\}/g,
      (_, prefix: string, type: Type, elements: string, position: number) => {
        arrays.set(position + prefix.length, type);
        return `${blank(prefix)}[${elements}]`;
      },
    );
  }
  failOnMatch(
    /\(\s*[a-z][\w\s]*\[[^()[\]{}]*\][^(){}]*\)\s*\{/,
    `C mode does not support this array: ${ARRAY_HINT}`,
    translated,
  );

  let program: Node;
  try {
    program = acorn.parse(translated, {
      ecmaVersion: 2021,
      sourceType: 'script',
      onTrailingComma: (position) => {
        // Unlike a call, an array can end with a comma
        if (/^\s*\]/.test(translated.slice(position + 1))) return;
        throw new CError('C does not allow a comma here.', position, position + 1);
      },
    });
  } catch (e) {
    if (e instanceof CError) throw e;
    const { pos = 0, message } = e as { pos?: number; message: string };
    throw new CError(`Parse error: ${message}`, pos, pos + 1);
  }

  const [statement, extra] = program.body as Node[];
  if (!statement) throw new CError('C mode expects an expression.', 0, source.length);
  if (statement.type !== 'ExpressionStatement') {
    fail('C mode only accepts an expression, without statements.', statement);
  }
  if (extra) fail('C mode only accepts a single expression.', extra);
  const root: Node = statement.expression;
  return { source, root, code: translated, arrays, accesses: findAccesses(root) };
}

/** Fails on the assignments that are not possible in C */
function findAccesses(root: Node): Access[] {
  const accesses: Access[] = [];
  const written = new Set<Node>();
  // Not recursive, for the expressions with many nested levels
  const nodes = [root];
  while (nodes.length > 0) {
    const node = nodes.pop()!;
    if (node.type === 'AssignmentExpression' || node.type === 'UpdateExpression') {
      const left = node.left ?? node.argument;
      if (left.type !== 'Identifier') fail('C mode only accepts assignments to variables.', left);
      if (left.name === 't') fail('C mode does not allow changing t.', left);
      if (RESERVED.has(left.name) || C_FUNCTIONS.includes(left.name) || left.name.includes('$')) {
        fail(`"${left.name}" cannot be the name of a variable in C.`, left);
      }
      written.add(left);
    }
    if (node.type === 'Identifier') {
      accesses.push({ name: node.name, position: node.start, isWrite: written.has(node) });
    }
    for (const value of Object.values(node)) {
      for (const child of Array.isArray(value) ? value : [value]) {
        if (typeof child?.type === 'string') nodes.push(child);
      }
    }
  }
  return accesses;
}

/**
 * C does not define which operand is computed first. Fails if `node` assigns a variable that
 * `other` uses, as the sound would depend on the compiler.
 */
function checkOrder(node: Node, other: Node, writes: Access[], accesses: Access[]) {
  const isIn = ({ start, end }: Node, { position }: Access) => position >= start && position < end;
  for (const write of writes) {
    if (!isIn(node, write)) continue;
    if (accesses.some((access) => access.name === write.name && isIn(other, access))) {
      fail(
        `C does not define if "${write.name}" is read before or after this assignment. Assign it first, followed by a comma.`,
        node,
      );
    }
  }
}

function translateBinary(operator: string, left: Typed, right: Typed, node: Node): Typed {
  const type = commonType(left, right);
  const a = convert(left, type);
  const b = convert(right, type);

  switch (operator) {
    // The spaces keep signs apart: "a- -1"
    case '+':
    case '-':
      if (type === 'double') return double(`(${a} ${operator} ${b})`);
      return type === 'int'
        ? int(`(${a} ${operator} ${b}|0)`)
        : unsigned(`(${a} ${operator} ${b}>>>0)`);
    case '*':
      if (type === 'double') return double(`(${a}*${b})`);
      return type === 'int' ? int(`Math.imul(${a},${b})`) : unsigned(`(Math.imul(${a},${b})>>>0)`);
    case '/':
      if (type === 'double') return double(`(${a}/${b})`);
      return type === 'int' ? int(`div(${a},${b})`) : unsigned(`divu(${a},${b})`);
    case '==':
    case '!=':
    case '<':
    case '>':
    case '<=':
    case '>=':
      return int(`(${a}${operator}${b}?1:0)`);
    case '%':
    case '&':
    case '|':
    case '^':
    case '<<':
    case '>>':
      if (type === 'double') fail(`C does not allow "${operator}" on a decimal number.`, node);
      if (operator === '<<' || operator === '>>') {
        // The result has the type of the left operand
        if (left.type === 'int') return int(`(${left.js}${operator}${right.js})`);
        return unsigned(
          operator === '>>' ? `(${left.js}>>>${right.js})` : `(${left.js}<<${right.js}>>>0)`,
        );
      }
      if (operator === '%') {
        return type === 'int' ? int(`mod(${a},${b})`) : unsigned(`modu(${a},${b})`);
      }
      return type === 'int'
        ? int(`(${a}${operator}${b})`)
        : unsigned(`((${a}${operator}${b})>>>0)`);
  }
  return fail(`"${operator}" does not exist in C.`, node);
}

function translateLiteral(node: Node, source: string): Typed {
  if (typeof node.value === 'string') {
    if (node.raw.startsWith('"')) {
      fail('C mode only accepts a string to read one of its characters: "0123"[t>>13&3]', node);
    }
    const text = source.slice(node.start + 1, node.end - 1);
    if (!/^[\x20-\x7e]$/.test(text)) {
      fail(
        "Single quotes are for one ASCII character in C: '0'. Use double quotes for a string.",
        node,
      );
    }
    return int(String(text.charCodeAt(0)));
  }
  if (typeof node.value !== 'number') fail('C mode only accepts numbers.', node);
  if (INT_LITERAL.test(node.raw)) {
    if (node.value <= INT_MAX) return int(String(node.value));
    // C only makes a number unsigned by itself when it is not decimal. In decimal, it would be a
    // 64-bit long.
    if (node.value <= UNSIGNED_MAX && node.raw.startsWith('0')) {
      return unsigned(String(node.value));
    }
    fail(
      node.value <= UNSIGNED_MAX
        ? `C mode does not support 64-bit numbers. Write 0x${node.value.toString(16)} instead.`
        : 'C mode does not support numbers of more than 32 bits.',
      node,
    );
  }
  if (DOUBLE_LITERAL.test(node.raw)) {
    if (!Number.isFinite(node.value)) fail('This number is too large.', node);
    return double(String(node.value));
  }
  return fail(`"${node.raw}" is not a number in C.`, node);
}

interface Context extends Program {
  /** Variables are static ints: they start at 0 and keep their value between samples */
  variables: Set<string>;
  writes: Access[];
}

function translateExpression(node: Node, context: Context): Typed {
  const { variables, source, code, arrays, writes, accesses } = context;
  const translate = (child: Node) => translateExpression(child, context);
  const checkAnyOrder = (nodes: Node[]) => {
    if (writes.length === 0) return;
    for (const a of nodes) {
      for (const b of nodes) if (a !== b) checkOrder(a, b, writes, accesses);
    }
  };

  switch (node.type) {
    case 'Literal':
      return translateLiteral(node, source);

    case 'Identifier':
      if (node.name === 't') return int('t');
      if (node.name === 'M_PI') return double(String(Math.PI));
      if (variables.has(node.name)) return int(`v_${node.name}`);
      return fail(`"${node.name}" is not defined in C mode.`, node);

    case 'UnaryExpression': {
      const value = translate(node.argument);
      switch (node.operator) {
        case CAST_OPERATORS.int:
          return int(toInt(value));
        case CAST_OPERATORS.unsigned:
          return unsigned(toUnsigned(value));
        case CAST_OPERATORS.double:
          return double(value.js);
        case '+':
          return value;
        case '-':
          if (value.type === 'double') return double(`(- ${value.js})`);
          return value.type === 'int' ? int(`(- ${value.js}|0)`) : unsigned(`(- ${value.js}>>>0)`);
        case '!':
          return int(`(${value.js}!=0?0:1)`);
        case '~':
          if (value.type === 'double') fail('C does not allow "~" on a decimal number.', node);
          return value.type === 'int' ? int(`(~${value.js})`) : unsigned(`(~${value.js}>>>0)`);
      }
      return fail(`"${node.operator}" does not exist in C.`, node);
    }

    case 'BinaryExpression':
      // The other order is common in bytebeats: (x=t>>4)*3+x. Compilers start from the left.
      checkOrder(node.right, node.left, writes, accesses);
      return translateBinary(node.operator, translate(node.left), translate(node.right), node);

    case 'LogicalExpression':
      if (node.operator === '??') fail('"??" does not exist in C.', node);
      return int(
        `(${translate(node.left).js}!=0${node.operator}${translate(node.right).js}!=0?1:0)`,
      );

    case 'ConditionalExpression': {
      if (
        node.alternate.type === 'AssignmentExpression' &&
        /:\s*$/.test(code.slice(node.consequent.end, node.alternate.start))
      ) {
        fail('C needs parentheses around this assignment.', node.alternate);
      }
      const test = translate(node.test);
      const a = translate(node.consequent);
      const b = translate(node.alternate);
      const type = commonType(a, b);
      return { type, js: `(${test.js}!=0?${convert(a, type)}:${convert(b, type)})` };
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
      checkAnyOrder(node.arguments);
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

    case 'AssignmentExpression': {
      const variable = `v_${node.left.name}`;
      const operator = node.operator.slice(0, -1);
      checkOrder(node.right, node.left, writes, accesses);
      const right = translate(node.right);
      const value = operator ? translateBinary(operator, int(variable), right, node) : right;
      return int(`(${variable}=${toInt(value)})`);
    }

    case 'UpdateExpression': {
      const variable = `v_${node.argument.name}`;
      const [sign, opposite] = node.operator === '++' ? ['+', '-'] : ['-', '+'];
      const updated = `(${variable}=(${variable} ${sign} 1|0))`;
      return int(node.prefix ? updated : `(${updated} ${opposite} 1|0)`);
    }

    case 'MemberExpression': {
      const { object, property } = node;
      const isString = object.type === 'Literal' && object.raw.startsWith('"');
      const arrayType = object.type === 'ArrayExpression' && arrays.get(object.start);
      if (node.computed && (isString || arrayType)) {
        // The brackets of an array that follows something, not of an index: "12"(int[]){0}
        const bracket = code.indexOf('[', object.end);
        if (arrays.has(bracket)) fail('C mode does not support this syntax.', node);
        const index = translate(property);
        if (index.type === 'double') fail('C does not allow a decimal number here.', property);
        if (arrayType) {
          const elements = object.elements as (Node | null)[];
          if (elements.length === 0) fail('C does not allow an empty array.', object);
          const values = elements.map(
            (element) => element ?? fail('C does not allow a missing element.', object),
          );
          checkAnyOrder([...values, property]);
          const list = values.map((value) => convert(translate(value), arrayType)).join(',');
          // What is outside the array is undefined in C
          return { type: arrayType, js: `([${list}][${index.js}]??0)` };
        }
        // Characters are the bytes of the UTF-8 encoding, from -128 to 127
        const bytes = new TextEncoder().encode(source.slice(object.start + 1, object.end - 1));
        const text = JSON.stringify(String.fromCharCode(...bytes));
        return int(`char(${text},${index.js})`);
      }
      if (object.type === 'ArrayExpression') fail(`In C, ${ARRAY_HINT}`, node);
      return fail('C mode does not support properties, nor this kind of array.', node);
    }

    case 'ArrayExpression':
      return fail(`C mode only accepts an array to read an element: ${ARRAY_HINT}`, node);
  }
  return fail('C mode does not support this syntax.', node);
}

function translateProgram(source: string): string {
  const program = parse(source);
  const { root, accesses } = program;
  const writes = accesses.filter((access) => access.isWrite);
  const variables = new Set(writes.map((write) => write.name));
  const context: Context = { ...program, variables, writes };

  const items: Node[] = root.type === 'SequenceExpression' ? root.expressions : [root];
  const values = items.map((item) => translateExpression(item, context));

  const last = values.pop()!;
  const steps = [...values.map((value) => value.js), `${toInt(last)}&255`];
  const declarations = [...variables].map((name) => `let v_${name}=0;\n`).join('');
  return `${RUNTIME}${declarations}return (t) => (${steps.join(',')});`;
}

/**
 * Translates a C expression to the body of a JavaScript function, which returns the function
 * that computes the sample t, from 0 to 255. Fails on anything outside the accepted syntax: the
 * result only contains code written here, and from the source only numbers, names of variables
 * prefixed with v_ and quoted strings.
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
