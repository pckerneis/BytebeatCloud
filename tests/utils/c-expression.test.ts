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
    expect(sample('0b1011+t', 1)).toBe(12);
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

  it('computes with unsigned ints', () => {
    const melody = 't*(0xdeadbeef>>(t>>11)&15)/2|t>>3|t>>(t>>10)';
    expect([5000, 15000, 19999].map(sampler(melody))).toEqual([125, 223, 235]);
    expect(sample('0xdeadbeef>>28')).toBe(13);
    expect(sample('(int)0xdeadbeef>>28')).toBe(253);
    expect(sample('0xffffffff/2>>24')).toBe(127);
    expect(sample('-1<0xffffffff')).toBe(0);
    expect(sample('(unsigned)-t>>28', 5)).toBe(15);
    expect(sample('(unsigned int)-t/3', 5)).toBe(83);
    expect(sample('a=0xffffffff,a/2')).toBe(0);
  });

  it('reads the characters of strings', () => {
    const steps = sampler(`("00001111"[t>>14 & 7] - '0')`);
    expect([0, 3, 4, 7, 8].map((step) => steps(step << 14))).toEqual([0, 0, 1, 1, 0]);
    expect(sample('"12"[t]', 1)).toBe(50);
    expect(sample('"12"[t]', 2)).toBe(0);
    expect(sample('"12"[t]', 3)).toBe(0);
    // What looks like code in a string is only text
    expect(sample('"//(int)0xe+typeof<!--"[t]', 0)).toBe(47);
    expect(sample(`"'"[0]+'"'`)).toBe(39 + 34);
    expect(sample(`/* it's */ t // "`, 5)).toBe(5);
  });

  it('accepts any character in comments and strings', () => {
    expect(sample('/* été 🌧️ \\o/ */ t // 夜の雨', 5)).toBe(5);
    // The bytes of "é" are 0xc3 and 0xa9, and characters are signed
    expect([0, 1, 2].map((t) => sample('"é"[t]', t))).toEqual([0xc3, 0xa9, 0]);
    expect(sample('"é"[t]/2', 0)).toBe(226);
  });

  it('reads the elements of arrays', () => {
    const steps = sampler('(int[]){10,20.9,t,}[t]');
    // What is outside the array is undefined in C
    expect([0, 1, 2, 3].map(steps)).toEqual([10, 20, 2, 0]);
    expect(sample('(int[]){10}[-1]')).toBe(0);
    expect(sample('(double[]){1.5,2.5}[t]*2', 1)).toBe(5);
    expect(sample('(unsigned[]){-1}[t]>>28')).toBe(15);
    expect(sample('(int[]){(int[]){7,8}[t],9}[0]', 1)).toBe(8);
  });

  it('assigns variables inside an expression', () => {
    expect(sample('(a=t*2.5)+a', 3)).toBe(14);
    expect(sample('a=b=t,(a+=1)*b', 3)).toBe(12);
    expect(sample('a=t,a++*10+a', 3)).toBe(34);
    expect(sample('a=t,--a*10+a', 3)).toBe(22);
    expect(sample('t?(a=5):(a=6),a', 0)).toBe(6);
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
    ['(long)t', 'casts'],
    ['delete t', 'syntax'],
    ['(unsigned char)t', 'casts'],
    ['(int)', 'Parse error'],
    ['sinvoid=1,sin(int)', '"int"'],
    ['void t', 'syntax'],
    ['typeof t', 'syntax'],
    ['Math.sin(t)', 'function'],
    ['pow(t)', '2 arguments'],
    ['pow(t,2,)', 'comma'],
    ['PI*t', 'PI'],
    ['t*[1,2][t&1]', 'In C, write (int[]){'],
    ['(int[]){1,2}', 'read an element'],
    ['(char[]){1,2}[0]', 'this array'],
    ['(int[2]){1,2}[0]', 'this array'],
    ['(int[]){{1},{2}}[0]', 'this array'],
    ['(int[]){}[0]', 'empty'],
    ['(int[]){1,,2}[0]', 'missing'],
    ['(int[]){1,2}[1.5]', 'decimal'],
    ['(int[]){1,2}.length', 'In C'],
    ['(int[]){...t}[0]', 'syntax'],
    ['"12"(int[]){0}', 'syntax'],
    ['(int[]){1,2}(int[]){0}', 'syntax'],
    ['t(int[]){0}', 'properties'],
    ['"12"', 'characters'],
    ['t*"12"', 'characters'],
    ['"12"[t/2.]', 'decimal'],
    ['"12".length', 'properties'],
    ['"12"[0][0]', 'properties'],
    ["'12'[t&1]", 'properties'],
    ["t*'12'", 'one ASCII character'],
    ["t*''", 'one ASCII character'],
    ['"\\x01"[0]', 'backslashes'],
    ['"12[0]', 'Parse error'],
    ['t<<09', '09'],
    ['0xe+t', 'space'],
    ['t<!--1', 'spaces'],
    ['2147483648', '0x80000000'],
    ['0x100000000', '32 bits'],
    ['a+(a=t)', 'before or after'],
    ['(a=t)+(a=2)', 'before or after'],
    ['a+=(a=t)', 'before or after'],
    ['a+a++', 'before or after'],
    ['t++', 'changing t'],
    ['1++', 'Parse error'],
    ['pow((a=t),a)', 'before or after'],
    ['(int[]){a=t,a}[0]', 'before or after'],
    ['(int[]){1,2}[a=t&1]+(t=3)', 'changing t'],
    ['t?a=1:a=2', 'parentheses'],
    ['(a+1)=2', 'Parse error'],
    ['"12"[0]=2', 'to variables'],
    ['a=1,b', '"b" is not defined'],
    ['t=3,t', 'changing t'],
    ['long=3,long', 'long'],
    ['t=>t', 'syntax'],
    ['t;t', 'single expression'],
    ['if(t)t', 'statements'],
    ['t+é', 'in comments and in strings'],
    ['été=t,été', 'in comments and in strings'],
    ['t\u00a0+1', 'in comments and in strings'],
    ["'é'", 'one ASCII character'],
    ['t // \\\n+1', 'end of a line'],
    ['t\\', 'backslashes'],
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
