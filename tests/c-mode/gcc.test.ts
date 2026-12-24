import { describe, it, expect } from 'vitest';
import { compileC, C_FUNCTIONS } from '../../src/utils/c-expression';
import { compareWithGcc, hasGcc } from './gcc';
import { RandomExpressions } from './random-expressions';

// Add here any expression that did not behave like C
const EXPRESSIONS = [
  't',
  't*(42&t>>10)',
  't*((t>>12|t>>8)&63&t>>4)',
  '(t*5&t>>7)|(t*3&t>>10)',
  't*(t>>5|t>>8)>>(t>>16&31)',
  't*(0xdeadbeef>>(t>>11&31)&15)/2|t>>3|t>>(t>>10&31)',
  't/3*4',
  't*t*t>>8',
  't*t%255',
  't*((t>>12&3)||4)',
  't*1.5',
  '(int)(t*1.5)&64',
  '(int)t*1.5',
  '(double)t/3*2',
  '-t/3&63',
  '-t%7',
  '(unsigned)-t/3',
  '(unsigned)-t%7',
  '-1<0xffffffff',
  't-3000000<0x80000000',
  't?-1:0xffffffff',
  '(t&1?-1:0xffffffff)/2',
  '(t&1?t:1.5)*3',
  't*0x10+010',
  'abs(100-t%200)',
  'abs(-1.9)+t',
  'a+=t&3,a>>4;',
  'a=t*1.5,a&64',
  'a=t>>4,b=a*3,a^b',
  'a=0xffffffff,a/2',
  'a^=0xdeadbeef,a>>3',
  'a*=1.5,a+=t&1,a',
  't- -1',
  't+ +1',
  '- -t',
  '!t+!1.5+~t',
  `("00001111"[t>>14 & 7] - '0')`,
  '"0123"[t%5]',
  '"36364689"[(unsigned)t>>13&7]*t>>4',
  `t*("//(int)0xe+"[t>>10&7]&15)|'a'`,
  `/* it's */ t*"'"[0]`,
  '/* été 🌧️ \\o/ */ t*3 // 夜の雨',
  't*"é夜🌧️"[t>>10&7]>>4',
  't /* comment */ +1 // end',
  't&128?t:t>>1,t*3',
  't*(int[]){1,2,3,4}[t>>12&3]',
  '(int[]){1.9,-1.9,t,}[t%3]*9',
  '(unsigned[]){-1,2}[t&1]/2>>8',
  '(unsigned int []) { 1, 2 } [t&1]*t',
  't*(double[]){1,1.125,1.25,1.5}[t>>12&3]',
  '-(int)(double[]){1.5,2.5}[(int[]){0,1}[t&1]]*t',
  't*(int[]){"0123"[t>>10&3]-48,(int[]){5,6}[t>>11&1]}[t>>12&1]',
  '(a=b=t>>4)+a*b',
  't&1024&&(a=t>>3),a',
  't*(0b1011101101>>(t>>13&7)&3)+(0B11111111111111111111111111111111>>28)',
  '(a=t&32767)/(a/300+1)*(a>>(a&7))',
  '(a=t)+(t>>(a&7))',
  't%5||++a,b--,a++*3-b-- -a',
  't&1024?a=t:(b=t/2),a^b',
  '(a=(b=t*3,b>>2))|a>>4',
  'sin((a=t>>4)/9.)*50+a',
  // Classics with constructs that are rare elsewhere, by rez and ryg
  '((t*("36364689"[t>>13&7]&15))/12&128)+(((((t>>12)^(t>>12)-2)%11*t)/4|t>>13)&127)',
  '((int)(3e3/(y=t&16383))&1)*35+(x=t*"6689"[t>>16&3]/24&127)*y/4e4+((t>>8^t>>10|t>>14|x)&63)',
];

const MATH_ARGUMENTS: Record<string, string> = {
  acosh: '1+t%50/10.',
  asin: 't%20/10.-1',
  acos: 't%20/10.-1',
  atanh: 't%19/10.-.9',
  log: '1+t%1000/10.',
  log2: '1+t%1000/10.',
  log10: '1+t%1000/10.',
  log1p: 't%1000/10.',
  sqrt: 't%1000/10.',
  atan2: 't%100-50,3.7',
  hypot: 't%100/10.,3.7',
  pow: '1+t%12/12.,2.3',
  fmod: 't%100/10.-5,1.7',
};

// GitHub sets CI: the tests must not be skipped there
describe.runIf(hasGcc || process.env.CI)('C mode compared with gcc', { timeout: 120_000 }, () => {
  it('gives the same samples for known expressions', () => {
    const { same, differences } = compareWithGcc(EXPRESSIONS);
    expect(differences).toEqual([]);
    expect(same).toBeGreaterThan(EXPRESSIONS.length * 3);
  });

  it('gives the same samples for every function', () => {
    const calls = C_FUNCTIONS.map(
      // The offset keeps results away from whole numbers, where the last digit would matter
      (name) => `${name}(${MATH_ARGUMENTS[name] ?? 't%60/10.-3'})*20+100.0137`,
    );
    const { differences, undefinedInC } = compareWithGcc([...calls, 'sin(t*2*M_PI/100)*99.7+128']);
    expect(differences).toEqual([]);
    expect(undefinedInC).toBe(0);
  });

  it('gives the same samples for random expressions, and only accepts valid C', () => {
    const random = new RandomExpressions(1);
    const accepted: string[] = [];
    while (accepted.length < 2500) {
      const source = random.program();
      if (compileC(source).ok) accepted.push(source);
    }
    const { same, differences } = compareWithGcc(accepted);
    expect(differences).toEqual([]);
    expect(same).toBeGreaterThan(5000);
  });
});
