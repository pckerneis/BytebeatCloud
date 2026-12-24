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
