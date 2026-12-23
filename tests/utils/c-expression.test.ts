import { describe, it, expect } from 'vitest';
import { ModeOption } from '../../src/model/expression';
import { compileC } from '../../src/utils/c-expression';
import { validateExpression } from '../../src/utils/expression-validator';
import { toPlayerCode } from '../../src/utils/player-code';

function sampler(source: string): (t: number) => number {
  const result = compileC(source);
  if (!result.ok) throw new Error(result.message);
  return new Function(result.js)();
}

const sample = (source: string, t = 0) => sampler(source)(t);

describe('compileC', () => {
  // Expected values computed with gcc -fwrapv
  it('computes with 32-bit ints and doubles', () => {
    expect(sample('t/3*4', 5)).toBe(4);
    expect(sample('t*t*t>>8', 300000)).toBe(128);
    expect(sample('t/10.*4', 5)).toBe(2);
    expect(sample('sin(t/10)*50+128', 5)).toBe(128);
    expect(sample('t*((t>>12&3)||4)', 7)).toBe(7);
    expect(sample('-t/3&63', 7)).toBe(62);
    expect(sample('t*0x10+010', 1)).toBe(24);
    expect(sample('abs(100-t%200)', 150)).toBe(50);
    expect(sample('-(t*1.5)', 1)).toBe(255);
    expect(sample('t- -1', 1)).toBe(2);
  });

  it('keeps the value of variables between samples', () => {
    const next = sampler('a+=t&3,b=a*2,a+b;');
    expect([0, 1, 2, 3, 4].map(next)).toEqual([0, 3, 9, 18, 18]);
  });

  it('truncates the doubles assigned to variables', () => {
    expect(sample('a=t*1.5,a&64', 50)).toBe(64);
    expect(sample('a=t*.5,a*2', 3)).toBe(2);
  });

  it('casts with the precedence of C', () => {
    expect(sample('(int)(t*1.5)&64', 50)).toBe(64);
    expect(sample('(int)t*1.5', 5)).toBe(7);
    expect(sample('( int )-1.5*t', 5)).toBe(251);
    expect(sample('(double)t/2*2', 5)).toBe(5);
    expect(sample('(double)(t/2)*2', 5)).toBe(4);
    expect(sample('(int)(double)t%3', 5)).toBe(2);
  });

  it('ignores comments', () => {
    expect(sample('/* (long) typeof 0xe+1 */ t // (int)', 5)).toBe(5);
  });

  it('gives 0 for a division by zero', () => {
    expect(sample('t/0+t%0', 5)).toBe(0);
  });

  it.each([
    ['t*1.5&64', '&'],
    ['t%1e3', '%'],
    ['~1.5', '~'],
    ['t>>>4', '>>>'],
    ['2**t', '**'],
    ['t??1', '??'],
    ['t===1', '==='],
    ['floor(t/3.)&7', '&'],
    ['int(t*1.5)', 'int'],
    ['random()', 'random'],
    ['(int)t*1.5&64', '&'],
    ['(unsigned)t', 'casts'],
    ['(unsigned char)t', 'casts'],
    ['(int)', 'Parse error'],
    ['sinvoid=1,sin(int)', '"int"'],
    ['void t', 'syntax'],
    ['typeof t', 'syntax'],
    ['Math.sin(t)', 'function'],
    ['pow(t)', '2 arguments'],
    ['PI*t', 'PI'],
    ['t*[1,2][t&1]', 'arrays'],
    ['t*"12"[t&1]', 'arrays'],
    ['t<<09', '09'],
    ['0xe+t', 'space'],
    ['t<!--1', 'spaces'],
    ['2147483648', 'too large'],
    ['(a=t)+a', 'assignments'],
    ['t=3,t', 'changing t'],
    ['long=3,long', 'long'],
    ['t=>t', 'syntax'],
    ['t;t', 'single expression'],
    ['if(t)t', 'statements'],
    ['t+é', 'ASCII'],
    ['t+', 'Parse error'],
    ['/* t */', 'expects an expression'],
    ['constructor(t)', 'constructor'],
    ['toString', 'toString'],
  ])('refuses %s', (source, message) => {
    const result = compileC(source);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain(message);
  });

  it('refuses too many nested levels', () => {
    expect(compileC('('.repeat(8000) + 't' + ')'.repeat(8000)).ok).toBe(false);
  });
});

describe('C mode', () => {
  it('locates the error in the expression', () => {
    expect(validateExpression('t+(t*1.5&64)', ModeOption.C)).toEqual({
      valid: false,
      issues: [{ message: 'C does not allow "&" on a decimal number.', start: 3, end: 11 }],
    });
    expect(validateExpression('t+(t*1.5&64)', ModeOption.Uint8).valid).toBe(true);
  });

  it('never sends the source of an invalid expression to the player', () => {
    expect(() => toPlayerCode('fetch("/")', ModeOption.C)).toThrow('"fetch"');
    expect(toPlayerCode('fetch("/")', ModeOption.Uint8)).toBe('fetch("/")');
  });
});
