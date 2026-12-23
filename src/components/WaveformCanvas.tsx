import { useContext, useEffect, useRef } from 'react';
import { ThemeContext } from '../theme/ThemeContext';
import { useBytebeatPlayer } from '../hooks/useBytebeatPlayer';

interface WaveformCanvasProps {
  // Size of the drawing in pixels. CSS can display it at another size.
  width: number;
  height: number;
  lineWidth?: number;
  // Draw a faint flat line while nothing is playing.
  showIdleLine?: boolean;
}

// Waveform of the sound being played, in the colors of the current theme.
export function WaveformCanvas({
  width,
  height,
  lineWidth = 1,
  showIdleLine = false,
}: WaveformCanvasProps) {
  const { isPlaying, waveform } = useBytebeatPlayer();
  const theme = useContext(ThemeContext);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    // Defer drawing to the next animation frame so that the theme effect
    // has applied the new body class before we read CSS variables.
    const frame = window.requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;

      const style = window.getComputedStyle(canvas);
      const cssColor = (name: string) => style.getPropertyValue(name).trim();

      ctx.fillStyle = cssColor('--card-bg-color') || '#fff';
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = cssColor('--accent-text-color') || cssColor('--accent-color') || '#000';
      ctx.lineWidth = lineWidth;
      ctx.beginPath();

      if (isPlaying && waveform && waveform.length > 0) {
        const points = Math.min(width, waveform.length);
        for (let i = 0; i < points; i += 1) {
          const sample = waveform[Math.floor((i / points) * waveform.length)]; // [-1, 1]
          ctx.lineTo((i / points) * width, height * 0.5 - sample * (height * 0.45));
        }
      } else if (showIdleLine) {
        ctx.globalAlpha = 0.4;
        ctx.moveTo(0, height * 0.5);
        ctx.lineTo(width, height * 0.5);
      }

      ctx.stroke();
      ctx.globalAlpha = 1;
    });

    return () => window.cancelAnimationFrame(frame);
  }, [isPlaying, waveform, theme, width, height, lineWidth, showIdleLine]);

  return <canvas ref={canvasRef} width={width} height={height} aria-hidden="true" />;
}
