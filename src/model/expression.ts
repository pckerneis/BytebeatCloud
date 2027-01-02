import type { FilterOption } from './filterOptions';

export enum ModeOption {
  Uint8 = 'uint8',
  Int8 = 'int8',
  Float = 'float',
  C = 'c',
  Funcbeat = 'funcbeat',
}

// Order in which the mode button of the editor goes through the modes
const MODE_CYCLE = [
  ModeOption.Uint8,
  ModeOption.Int8,
  ModeOption.Float,
  ModeOption.C,
  ModeOption.Funcbeat,
];

export function nextMode(mode: ModeOption): ModeOption {
  return MODE_CYCLE[(MODE_CYCLE.indexOf(mode) + 1) % MODE_CYCLE.length];
}

export function formatMode(mode: ModeOption): string {
  return mode === ModeOption.C ? 'C' : mode;
}

/** What the search can be filtered by */
export const MODE_FILTERS: FilterOption<ModeOption>[] = MODE_CYCLE.map((mode) => ({
  value: mode,
  label: formatMode(mode),
}));

export const MIN_SAMPLE_RATE = 8000;
export const MAX_SAMPLE_RATE = 96000;
export const DEFAULT_SAMPLE_RATE = 8000;

export const SAMPLE_RATE_PRESETS = [8000, 11025, 16000, 22050, 32000, 44100, 48000];

// Sample rates are stored with a precision of 3 decimals
const SAMPLE_RATE_PRECISION = 1000;

// Rounds to the nearest thousandth and clamps to the allowed range
export function normalizeSampleRate(sr: number): number {
  const rounded = Math.round(sr * SAMPLE_RATE_PRECISION) / SAMPLE_RATE_PRECISION;
  return Math.min(MAX_SAMPLE_RATE, Math.max(MIN_SAMPLE_RATE, rounded));
}

export function formatSampleRate(sr: number): string {
  // Rounding to the mHz hides floating point noise introduced by the division
  return Number((sr / 1000).toFixed(6)) + 'kHz';
}
