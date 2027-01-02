import { describe, it, expect } from 'vitest';
import { ModeOption } from '../../src/model/expression';
import { AUDIO_SANDBOX_SCRIPT } from '../../src/lib/audioSandboxHtml';
import { toPlayerCode } from '../../src/utils/player-code';

const renderSamples = new Function(`${AUDIO_SANDBOX_SCRIPT}; return renderSamples;`)() as (
  options: object,
) => { left: Float32Array; right: Float32Array };

function render(expression: string, mode: string) {
  const { left, right } = renderSamples({ expression, mode, sampleRate: 4, duration: 1 });
  return { left: [...left], right: [...right] };
}

describe('renderSamples', () => {
  it('converts each mode to samples between -1 and 1', () => {
    expect(render('t*64', 'uint8').left).toEqual([-1, -0.5, 0, 0.5]);
    expect(render('t*64', 'int8').left).toEqual([0, 0.5, -1, -0.5]);
    expect(render('t-1.5', 'float').left).toEqual([-1, -0.5, 0.5, 1]);
  });

  it('runs the code generated for a C expression', () => {
    const code = toPlayerCode('a+=t/2*64,a', ModeOption.C);
    expect(render(code, 'c').left).toEqual([-1, -1, -0.5, 0]);
  });

  it('runs Funcbeat code once, then the function it returns', () => {
    const play = (code: string) => render(toPlayerCode(code, ModeOption.Funcbeat), 'funcbeat');

    expect(play('return (t, sampleRate) => [t, sampleRate / 8]')).toEqual({
      left: [0, 0.25, 0.5, 0.75],
      right: [0.5, 0.5, 0.5, 0.5],
    });
    expect(play('let n = 0; return () => n++ / 4').left).toEqual([0, 0.25, 0.5, 0.75]);
    expect(play('return t => t * 8 - 2').left).toEqual([-1, 0, 1, 1]);
    // Names of the player can be declared again, and a comment can end the code
    expect(play('const TAU = 2, t = 1\nreturn () => min(TAU, t) / SR // end').left).toEqual([
      0.25, 0.25, 0.25, 0.25,
    ]);
    expect(() => play('return 1')).toThrow('must return a function');
  });

  it('supports stereo, Math functions and the sample rate', () => {
    expect(render('[t/SR, cos(0)]', 'float')).toEqual({
      left: [0, 0.25, 0.5, 0.75],
      right: [1, 1, 1, 1],
    });
  });

  it('is silent for invalid values and empty expressions', () => {
    expect(render('NaN', 'float').left).toEqual([0, 0, 0, 0]);
    expect(render('', 'float').left).toEqual([0, 0, 0, 0]);
  });
});
