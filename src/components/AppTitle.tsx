import Link from 'next/link';
import { CSSProperties, MouseEvent, useEffect, useRef } from 'react';
import { useNewYear } from '../hooks/useNewYear';
import { APP_NAME, letterHueShift, NEW_YEAR } from '../model/newYear';
import { startFireworks } from '../utils/fireworks';

function FireworksCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    return startFireworks(canvasRef.current, String(NEW_YEAR));
  }, []);

  return <canvas ref={canvasRef} className="fireworks" aria-hidden="true" />;
}

function ColoredLetters({ count }: Readonly<{ count: number }>) {
  return [...APP_NAME].map((letter, index) => (
    <span
      key={index}
      className={index < count ? 'app-title-letter lit' : 'app-title-letter'}
      style={{ '--hue-shift': letterHueShift(index) } as CSSProperties}
    >
      {letter}
    </span>
  ));
}

export function AppTitle() {
  const { active, letters, running, advance, toggle } = useNewYear();

  if (!active) {
    return (
      <div className="app-title">
        <Link href="/">
          <h1>
            <span className="app-title-text">{APP_NAME}</span>
            <span className="app-title-icon" aria-hidden="true" />
          </h1>
        </Link>
      </div>
    );
  }

  const unlocked = letters >= APP_NAME.length;

  // The title remains a link to the home page. Opening it in a new tab does not count.
  const handleClick = (e: MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    advance();
  };

  return (
    <div className={unlocked ? 'app-title new-year unlocked' : 'app-title new-year'}>
      <Link href="/" onClick={handleClick}>
        <h1>
          <span className="sr-only">{APP_NAME}</span>
          <span className="app-title-text" aria-hidden="true">
            <ColoredLetters count={letters} />
          </span>
          <span className="app-title-icon" aria-hidden="true">
            <ColoredLetters count={letters} />
          </span>
        </h1>
      </Link>
      {unlocked && (
        <button
          type="button"
          className="fireworks-toggle"
          onClick={toggle}
          aria-label={running ? 'Stop the fireworks' : 'Start the fireworks'}
          title={running ? 'Stop the fireworks' : 'Start the fireworks'}
        >
          {running ? '■' : '✺'}
        </button>
      )}
      {running && <FireworksCanvas />}
    </div>
  );
}
