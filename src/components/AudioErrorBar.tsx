import { useBytebeatPlayer } from '../hooks/useBytebeatPlayer';

export function AudioErrorBar() {
  const { startError, dismissStartError } = useBytebeatPlayer({ enableVisualizer: false });

  if (!startError) return null;

  return (
    <div className="audio-error-bar" role="alert">
      <span>{startError}</span>
      <button
        type="button"
        className="button small ghost"
        onClick={dismissStartError}
        aria-label="Dismiss"
      >
        ✕
      </button>
    </div>
  );
}
