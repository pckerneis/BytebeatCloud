import { AUDIO_SANDBOX_HTML } from '../lib/audioSandboxHtml';
import { ModeOption } from '../model/expression';
import { toPlayerCode } from './player-code';

export interface RenderAudioOptions {
  expression: string;
  mode: ModeOption;
  sampleRate: number;
  duration: number; // seconds
  fadeInSeconds?: number; // seconds
  fadeOutSeconds?: number; // seconds
}

export interface StereoSamples {
  left: Float32Array;
  right: Float32Array;
}

/** Computes the samples in a sandboxed iframe, where the expression cannot reach the page */
function renderInSandbox(
  options: Pick<RenderAudioOptions, 'expression' | 'mode' | 'sampleRate' | 'duration'>,
): Promise<StereoSamples> {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.hidden = true;
  iframe.srcdoc = AUDIO_SANDBOX_HTML;

  let onMessage: (event: MessageEvent) => void;

  return new Promise<StereoSamples>((resolve, reject) => {
    onMessage = (event) => {
      if (event.source !== iframe.contentWindow) return;
      const { left, right, error } = event.data ?? {};
      if (left instanceof Float32Array && right instanceof Float32Array) {
        resolve({ left, right });
      } else {
        reject(new Error(typeof error === 'string' ? error : 'Export failed'));
      }
    };
    window.addEventListener('message', onMessage);
    // The sandbox has an opaque origin, which can only be targeted with '*'
    iframe.addEventListener('load', () => iframe.contentWindow?.postMessage(options, '*'), {
      once: true,
    });
    document.body.appendChild(iframe);
  }).finally(() => {
    window.removeEventListener('message', onMessage);
    iframe.remove();
  });
}

export async function renderExpressionToSamples(
  options: RenderAudioOptions,
): Promise<StereoSamples> {
  const { expression, mode, sampleRate, duration, fadeInSeconds = 0, fadeOutSeconds = 0 } = options;

  const { left, right } = await renderInSandbox({
    expression: toPlayerCode(expression, mode),
    mode,
    sampleRate,
    duration,
  });
  const totalSamples = left.length;
  const fadeInSamples = Math.floor(sampleRate * fadeInSeconds);
  const fadeOutSamples = Math.floor(sampleRate * fadeOutSeconds);

  // Apply fades
  if (fadeInSamples > 0 || fadeOutSamples > 0) {
    const fadeOutStart = totalSamples - fadeOutSamples;
    for (let i = 0; i < totalSamples; i++) {
      let gain = 1;

      // Fade in
      if (fadeInSamples > 0 && i < fadeInSamples) {
        gain = i / fadeInSamples;
      }

      // Fade out
      if (fadeOutSamples > 0 && i >= fadeOutStart) {
        gain = (totalSamples - i) / fadeOutSamples;
      }

      left[i] *= gain;
      right[i] *= gain;
    }
  }

  return { left, right };
}
