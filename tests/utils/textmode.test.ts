import { describe, it, expect } from 'vitest';
import { toTextmodeProgram } from '../../src/model/textmode';

describe('toTextmodeProgram', () => {
  const program = { code: '(x, y, t) => "#"', cols: 80, rows: 25, fps: 30 };

  it('keeps a program that has code', () => {
    expect(toTextmodeProgram(program)).toEqual(program);
  });

  it('counts a program without code as no visualizer', () => {
    expect(toTextmodeProgram({ ...program, code: '' })).toBeNull();
    expect(toTextmodeProgram({ ...program, code: '\n \n' })).toBeNull();
  });

  it('refuses anything else', () => {
    expect(toTextmodeProgram(null)).toBeNull();
    expect(toTextmodeProgram(undefined)).toBeNull();
    expect(toTextmodeProgram({ code: 'x' })).toBeNull();
  });
});
