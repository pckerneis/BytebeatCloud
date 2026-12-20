import { describe, it, expect } from 'vitest';
import {
  MAX_SAMPLE_RATE,
  MIN_SAMPLE_RATE,
  ModeOption,
  formatSampleRate,
  normalizeSampleRate,
} from '../../src/model/expression';
import { renderToWav } from '../../src/utils/wav-export';

describe('normalizeSampleRate', () => {
  it('keeps integers that are not multiples of 10', () => {
    expect(normalizeSampleRate(11025)).toBe(11025);
    expect(normalizeSampleRate(8001)).toBe(8001);
  });

  it('rounds to the nearest thousandth', () => {
    expect(normalizeSampleRate(35498.66666)).toBe(35498.667);
  });

  it('clamps to the allowed range', () => {
    expect(normalizeSampleRate(1)).toBe(MIN_SAMPLE_RATE);
    expect(normalizeSampleRate(1e9)).toBe(MAX_SAMPLE_RATE);
  });
});

describe('formatSampleRate', () => {
  it('formats in kHz without losing decimals', () => {
    expect(formatSampleRate(8000)).toBe('8kHz');
    expect(formatSampleRate(11025)).toBe('11.025kHz');
    expect(formatSampleRate(35498.667)).toBe('35.498667kHz');
  });
});

describe('renderToWav', () => {
  it('writes a consistent integer header for decimal sample rates', () => {
    const view = new DataView(
      renderToWav({
        expression: 't',
        mode: ModeOption.Uint8,
        sampleRate: 35498.667,
        duration: 1,
        fadeIn: 0,
        fadeOut: 0,
      }),
    );
    expect(view.getUint32(24, true)).toBe(35499);
    expect(view.getUint32(28, true)).toBe(35499 * 4);
  });
});
