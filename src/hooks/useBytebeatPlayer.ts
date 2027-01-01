import { useCallback, useEffect, useMemo, useState } from 'react';
import { ModeOption } from '../model/expression';
import { toPlayerCode } from '../utils/player-code';

interface BytebeatPlayer {
  isPlaying: boolean;
  lastError: string | null;
  // Error raised while starting the audio engine, shared by all hook instances.
  startError: string | null;
  dismissStartError: () => void;
  // Resolves to true only when this call started playback.
  toggle: (expression: string, mode: ModeOption, sampleRate: number) => Promise<boolean>;
  stop: () => Promise<void>;
  level: number;
  waveform: Float32Array | null;
  updateExpression: (expression: string, mode: ModeOption, sampleRate: number) => Promise<void>;
  masterGain: number;
  setMasterGain: (value: number) => void;
  fadeGain: number;
  setFadeGain: (value: number) => void;
}

// Module-level singletons so the audio engine is shared across the whole app.
let audioContext: AudioContext | null = null;
let audioContextPromise: Promise<AudioContext> | null = null;
let workletNode: AudioWorkletNode | null = null;
let workletConnected = false;
let globalGainNode: GainNode | null = null;
let fadeGainNode: GainNode | null = null;
let analyserNode: AnalyserNode | null = null;
let analyserData: Float32Array | null = null;
let analyserTimerId: number | null = null;
let analyserTapGain: GainNode | null = null;

const ANALYSER_INTERVAL = 80;

// Global playback state so multiple hook instances stay in sync.
let globalIsPlaying = false;
const isPlayingListeners = new Set<(value: boolean) => void>();

// Guard to prevent overlapping toggle calls that can desynchronize
// the audio context state from the global playing flag.
let toggleInProgress = false;

// Whether the app itself wants sound. The system can pause and resume the audio context
// on its own (lock screen buttons, phone call), which must be reflected in the UI.
let playbackRequested = false;

function setGlobalIsPlaying(value: boolean) {
  globalIsPlaying = value;
  isPlayingListeners.forEach((listener) => listener(value));
}

let globalStartError: string | null = null;
const startErrorListeners = new Set<(value: string | null) => void>();

function setGlobalStartError(value: string | null) {
  globalStartError = value;
  startErrorListeners.forEach((listener) => listener(value));
}

/** Shows why a post cannot be played, in the same bar as when audio cannot start */
export function reportStartError(message: string) {
  setGlobalStartError(message);
}

// Global RMS level for visualizers.
let globalLevel = 0;
const levelListeners = new Set<(value: number) => void>();

function setGlobalLevel(value: number) {
  globalLevel = value;
  levelListeners.forEach((listener) => listener(value));
}

let globalMasterGain = 1;
const masterGainListeners = new Set<(value: number) => void>();

function setGlobalMasterGain(value: number) {
  const clamped = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
  globalMasterGain = clamped;
  if (globalGainNode) {
    globalGainNode.gain.value = clamped;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem('bytebeat-master-gain', String(clamped));
    } catch {
      // Ignore storage errors.
    }
  }
  masterGainListeners.forEach((listener) => listener(clamped));
}

let globalFadeGain = 1;
const fadeGainListeners = new Set<(value: number) => void>();

function setGlobalFadeGain(value: number) {
  const clamped = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
  globalFadeGain = clamped;
  if (fadeGainNode) {
    fadeGainNode.gain.value = clamped;
  }
  fadeGainListeners.forEach((listener) => listener(clamped));
}

let globalWaveform: Float32Array | null = null;
const waveformListeners = new Set<(value: Float32Array | null) => void>();

function setGlobalWaveform(value: Float32Array | null) {
  globalWaveform = value;
  waveformListeners.forEach((listener) => listener(value));
}

async function createAudioContext(): Promise<AudioContext> {
  const ctx = new AudioContext();
  try {
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH
      ? `/${process.env.NEXT_PUBLIC_BASE_PATH}`
      : '';
    const version = process.env.NEXT_PUBLIC_APP_VERSION ?? new Date().getTime().toString();
    await ctx.audioWorklet.addModule(`${basePath}/bytebeat-worklet.js?v=${version}`);
    return ctx;
  } catch (e) {
    // Browsers limit the number of open contexts, so don't leave one behind per failed attempt.
    void ctx.close().catch(() => {});
    throw e;
  }
}

async function ensureContextAndNodeBase() {
  if (typeof window === 'undefined') return null;

  if (!audioContext) {
    // Share the pending creation: the warm-up and the first click on Play usually overlap.
    audioContextPromise ??= createAudioContext().finally(() => {
      audioContextPromise = null;
    });
    audioContext = await audioContextPromise;
    audioContext.onstatechange = () => {
      if (playbackRequested) {
        setGlobalIsPlaying(audioContext?.state === 'running');
      }
    };
  }

  if (!workletNode && audioContext) {
    workletNode = new AudioWorkletNode(audioContext, 'bytebeat-processor', {
      outputChannelCount: [2],
    });
  }

  if (!globalGainNode && audioContext) {
    const gain = audioContext.createGain();
    gain.gain.value = globalMasterGain;
    globalGainNode = gain;
  }

  if (!fadeGainNode && audioContext) {
    const fg = audioContext.createGain();
    fg.gain.value = globalFadeGain;
    fadeGainNode = fg;
  }

  if (!analyserNode && audioContext && workletNode) {
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.8;
    analyserNode = analyser;
    analyserData = new Float32Array(analyser.fftSize);
    workletNode.connect(analyserNode);

    if (!analyserTapGain) {
      const tap = audioContext.createGain();
      tap.gain.value = 0;
      analyserTapGain = tap;
      analyserNode.connect(analyserTapGain);
      analyserTapGain.connect(audioContext.destination);
    }

    const updateWaveform = () => {
      if (!analyserNode || !analyserData || !globalIsPlaying) {
        // When not playing, propagate a single null once; repeated
        // calls with null will be ignored by React state since the
        // value is stable, avoiding unnecessary re-renders.
        setGlobalWaveform(null);
      } else {
        analyserNode.getFloatTimeDomainData(analyserData as any);
        setGlobalWaveform(new Float32Array(analyserData));
      }
      analyserTimerId = window.setTimeout(updateWaveform, ANALYSER_INTERVAL);
    };

    if (analyserTimerId == null) {
      analyserTimerId = window.setTimeout(updateWaveform, ANALYSER_INTERVAL);
    }
  }

  return { ctx: audioContext!, node: workletNode! };
}

// iOS mutes Web Audio in silent mode unless the page declares itself as a media player.
// This also pauses other apps' music, so only call it when playback starts, not on warm-up.
// The Audio Session API is only in Safari (16.4+) and missing from TypeScript's DOM types.
function declareMediaPlayback() {
  const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
  if (audioSession) {
    audioSession.type = 'playback';
  }
}

// Public warm-up function: can be called on first user gesture to hide
// the cost of creating the AudioContext and loading the worklet.
export async function warmUpBytebeatEngine(): Promise<void> {
  await ensureContextAndNodeBase();
}

export function useBytebeatPlayer(options?: { enableVisualizer?: boolean }): BytebeatPlayer {
  const enableVisualizer = options?.enableVisualizer ?? true;
  const [isPlaying, setIsPlaying] = useState(globalIsPlaying);
  const [lastError, setLastError] = useState<string | null>(null);
  const [startError, setStartError] = useState(globalStartError);
  const [level, setLevel] = useState(globalLevel);
  const [waveform, setWaveform] = useState<Float32Array | null>(globalWaveform);
  const [masterGain, setMasterGainState] = useState(globalMasterGain);
  const [fadeGain, setFadeGainState] = useState(globalFadeGain);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    try {
      const stored = window.localStorage.getItem('bytebeat-master-gain');
      if (stored == null) return;

      const parsed = Number(stored);
      if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 1) {
        setGlobalMasterGain(parsed);
      }
    } catch {
      // Ignore storage errors.
    }
  }, []);

  useEffect(() => {
    const listener = (value: boolean) => {
      setIsPlaying(value);
    };
    isPlayingListeners.add(listener);
    return () => {
      isPlayingListeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    const listener = (value: string | null) => {
      setStartError(value);
    };
    startErrorListeners.add(listener);
    return () => {
      startErrorListeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!enableVisualizer) {
      return;
    }
    const listener = (value: number) => {
      setLevel(value);
    };
    levelListeners.add(listener);
    return () => {
      levelListeners.delete(listener);
    };
  }, [enableVisualizer]);

  useEffect(() => {
    const listener = (value: number) => {
      setMasterGainState(value);
    };
    masterGainListeners.add(listener);
    return () => {
      masterGainListeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    const listener = (value: number) => {
      setFadeGainState(value);
    };
    fadeGainListeners.add(listener);
    return () => {
      fadeGainListeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!enableVisualizer) {
      return;
    }
    const listener = (value: Float32Array | null) => {
      setWaveform(value);
    };
    waveformListeners.add(listener);
    return () => {
      waveformListeners.delete(listener);
    };
  }, [enableVisualizer]);

  const ensureContextAndNode = useCallback(async () => {
    const res = await ensureContextAndNodeBase();
    if (!res) return null;

    const { node } = res;
    // Attach error forwarding and level updates once per hook usage.
    node.port.onmessage = (event) => {
      const { type, message, rms } = event.data || {};
      if (type === 'compileError' || type === 'runtimeError') {
        setLastError(String(message || 'Unknown error'));
      } else if (type === 'level') {
        const v = typeof rms === 'number' && Number.isFinite(rms) ? rms : 0;
        setGlobalLevel(v);
      }
    };

    return res;
  }, []);

  const toggle = useCallback(
    async (expression: string, mode: ModeOption, sampleRate: number) => {
      if (toggleInProgress) {
        return false;
      }

      toggleInProgress = true;
      setGlobalStartError(null);

      try {
        const res = await ensureContextAndNode();
        if (!res) return false;

        const { node } = res;
        const ctx = (node.context as AudioContext) ?? audioContext!;

        const shouldStart = !globalIsPlaying;

        if (shouldStart) {
          if (!workletConnected) {
            if (globalGainNode) {
              node.connect(globalGainNode);
              // Ensure fade node exists and wire: master -> fade -> destination
              if (!fadeGainNode) {
                const fg = ctx.createGain();
                fg.gain.value = globalFadeGain;
                fadeGainNode = fg;
              }
              try {
                globalGainNode.disconnect();
              } catch {}
              try {
                fadeGainNode!.disconnect();
              } catch {}
              globalGainNode.connect(fadeGainNode!);
              fadeGainNode!.connect(ctx.destination);
            } else {
              node.connect(ctx.destination);
            }
            workletConnected = true;
          }
          // Ensure analyser branch is connected each time we start, because stop() calls node.disconnect()
          if (analyserNode) {
            try {
              node.connect(analyserNode);
            } catch {
              // ignore if already connected
            }
            if (!analyserTapGain) {
              try {
                const tap = ctx.createGain();
                tap.gain.value = 0;
                analyserTapGain = tap;
                analyserNode.connect(analyserTapGain);
                analyserTapGain.connect(ctx.destination);
              } catch {
                // ignore
              }
            }
          }
          // Pre-validate expression by attempting to construct a Function on the main thread.
          // This prevents starting playback when there is a compile error.
          let code: string;
          try {
            code = toPlayerCode(expression, mode);
            // We only care that this compiles; the worklet does the actual evaluation.
            void new Function('t', String(code));
          } catch (e) {
            setLastError(String((e as Error).message || e));
            return false;
          }

          setLastError(null);
          const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 8000;

          node.port.postMessage({
            type: 'setExpression',
            expression: code,
            sampleRate: sr,
            mode,
          });
          declareMediaPlayback();
          // Not only 'suspended': iOS uses 'interrupted' after a call or another app's audio.
          if (ctx.state !== 'running') {
            await ctx.resume();
          }
          playbackRequested = true;
          setGlobalIsPlaying(true);
          return true;
        } else {
          playbackRequested = false;
          if (ctx.state === 'running') {
            await ctx.suspend();
          }

          node.port.postMessage({ type: 'reset' });
          setGlobalIsPlaying(false);
          return false;
        }
      } catch (e) {
        console.warn('Error toggling playback:', e);
        setGlobalStartError(
          window.isSecureContext
            ? 'Audio could not start. Check your connection and try again.'
            : 'Audio could not start: this page must be opened over HTTPS.',
        );
        return false;
      } finally {
        toggleInProgress = false;
      }
    },
    [ensureContextAndNode],
  );

  const updateExpression = useCallback(
    async (expression: string, mode: ModeOption, sampleRate: number) => {
      if (!expression.trim()) return;

      const res = await ensureContextAndNode();
      if (!res) return;

      const { node } = res;

      // Pre-validate expression similarly to toggle, but without touching playback state.
      let code: string;
      try {
        code = toPlayerCode(expression, mode);
        void new Function('t', String(code));
      } catch (e) {
        setLastError(String((e as Error).message || e));
        return;
      }

      setLastError(null);
      const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 8000;
      node.port.postMessage({
        type: 'setExpression',
        expression: code,
        sampleRate: sr,
        mode,
      });
    },
    [ensureContextAndNode],
  );

  const stop = useCallback(async () => {
    try {
      const ctx = audioContext;
      const node = workletNode;
      const pausedBySystem = playbackRequested && ctx?.state !== 'running';
      playbackRequested = false;

      if (node) {
        try {
          node.port.postMessage({ type: 'reset' });
        } catch {
          // Ignore posting errors; we'll still try to silence via the context.
        }
      }

      if (ctx && ctx.state === 'running') {
        try {
          await ctx.suspend();
        } catch {
          // Ignore suspend errors; we'll fall back to disconnecting the node.
        }
      } else if (ctx && pausedBySystem) {
        // Suspend it ourselves too, otherwise the lock screen could still resume it.
        // Not awaited: during an interruption, iOS may only settle this once it ends.
        void ctx.suspend().catch(() => {});
      }

      if (ctx && node && workletConnected) {
        try {
          node.disconnect();
          if (globalGainNode) {
            try {
              globalGainNode.disconnect();
            } catch {
              // Ignore disconnect errors.
            }
          }
          if (fadeGainNode) {
            try {
              fadeGainNode.disconnect();
            } catch {
              // Ignore disconnect errors.
            }
          }
        } catch {
          // Ignore disconnect errors.
        }
        workletConnected = false;
      }
      // Ensure global playback state is updated so UI and toggle() stay in sync.
      setGlobalIsPlaying(false);
    } finally {
    }
  }, []);

  return useMemo(
    () => ({
      isPlaying,
      lastError,
      startError,
      dismissStartError: () => {
        setGlobalStartError(null);
      },
      toggle,
      stop,
      level,
      waveform,
      updateExpression,
      masterGain,
      setMasterGain: (value: number) => {
        setGlobalMasterGain(value);
      },
      fadeGain,
      setFadeGain: (value: number) => {
        setGlobalFadeGain(value);
      },
    }),
    [
      isPlaying,
      lastError,
      startError,
      toggle,
      stop,
      level,
      waveform,
      updateExpression,
      masterGain,
      fadeGain,
    ],
  );
}
