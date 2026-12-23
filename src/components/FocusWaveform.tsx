import { useEffect, useRef, useState } from 'react';
import { WaveformCanvas } from './WaveformCanvas';

// Full-width waveform, drawn at the resolution of the screen.
export function FocusWaveform() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0, pixelRatio: 1 });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new ResizeObserver(() => {
      const pixelRatio = window.devicePixelRatio || 1;
      setSize({
        width: Math.round(container.clientWidth * pixelRatio),
        height: Math.round(container.clientHeight * pixelRatio),
        pixelRatio,
      });
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="focus-waveform">
      <WaveformCanvas
        width={size.width}
        height={size.height}
        lineWidth={1.5 * size.pixelRatio}
        showIdleLine
      />
    </div>
  );
}
