/** Random C expressions. The same seed always gives the same ones. */
export class RandomExpressions {
  constructor(private seed: number) {}

  private below(max: number): number {
    this.seed = (Math.imul(this.seed, 1103515245) + 12345) >>> 0;
    return (this.seed >>> 8) % max;
  }

  private pick<T>(values: readonly T[]): T {
    return values[this.below(values.length)];
  }

  private leaf(): string {
    const numbers =
      '0 1 3 7 42 255 010 0x1f 65535 2147483647 0x7fffffff 0x80000000 0xdeadbeef 0xffffffff 0b1011 ' +
      "037777777777 1.5 .25 2. 3e2 1e-3 M_PI '0' 'a' '/'";
    return this.pick(['t', 't', 't', 'a', 'b', 'c', this.pick(numbers.split(' '))]);
  }

  expression(depth: number): string {
    if (depth <= 0) return this.leaf();
    const sub = (less = 1) => this.expression(depth - less);
    const anyOperator = '+ - * / % & | ^ < > <= >= == != && ||'.split(' ');
    return this.pick([
      () => `(${sub()}${this.pick(anyOperator)}${sub()})`,
      // Without parentheses, to check the precedence of operators
      () => `${sub()} ${this.pick(anyOperator)} ${sub(2)}`,
      () => `(${sub()}${this.pick(['<<', '>>'])}(${sub(2)}&31))`,
      () => `${this.pick(['- ', '+ ', '~', '!'])}${sub()}`,
      () =>
        `${this.pick(['(int)', '(unsigned)', '(unsigned int)', '(double)', '( int )'])}${sub()}`,
      () => `(${sub()}?${sub()}:${sub()})`,
      () => `${sub(2)}?${sub()}:${sub()}`,
      () => `(${sub()},${sub()})`,
      () => `"${this.pick(['01234567', '//(int)', "a'0xe+/*"])}"[${sub()}&7]`,
      () =>
        `(${this.pick(['int', 'unsigned', 'double', 'unsigned int'])}[]){${sub()},${sub(2)},${sub(2)}${this.pick(['', ','])}}[abs(${sub(2)})%3]`,
      () => `(${this.pick(['a', 'b', 'c'])}${this.pick(['=', '=', '+=', '^='])}${sub()})`,
      () => this.pick(['a++', 'b--', '++c', '--a']),
      // Only functions with an exact result: the last digit of the others depends on the version
      // of the C library and of the browser
      () => `${this.pick('abs floor ceil round trunc fabs sqrt'.split(' '))}(${sub()})`,
      () => `fmod(${sub()},${sub(2)})`,
    ])();
  }

  program(): string {
    const depth = 1 + this.below(4);
    const assignment = () =>
      `${this.pick(['a', 'b'])}${this.pick('= += -= *= /= %= &= |= ^='.split(' '))}${this.expression(depth)}`;
    return this.pick([
      () => this.expression(depth),
      () => `${assignment()},${this.expression(depth)}`,
      () => `${assignment()},${assignment()},a^b;`,
      () => `a=b=c=t,${this.expression(depth + 1)}`,
      () => this.alter(this.expression(depth)),
    ])();
  }

  /** Removes, replaces or adds a few characters, which often gives something that is not valid */
  private alter(source: string): string {
    const extras =
      '( ) t 1 0 . e x + - * / & | < > = ? : , ; a (int) sin( 0x 08 1.5 " [ ] { } (int[]){1,2}'.split(
        ' ',
      );
    const position = this.below(source.length);
    const end = position + this.below(3);
    return source.slice(0, position) + this.pick(extras) + source.slice(end);
  }
}
