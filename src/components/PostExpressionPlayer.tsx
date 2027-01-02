import { useRef, type MouseEventHandler } from 'react';
import { useIsCropped } from '../hooks/useIsCropped';
import type { ModeOption } from '../model/expression';
import { ReadonlyExpression } from './ExpressionEditor';

interface PostExpressionPlayerProps {
  expression: string;
  mode: ModeOption;
  /** Set when `expression` is only the beginning of the code of this post */
  truncatedPostId?: string;
  isActive: boolean;
  onTogglePlay: () => void | Promise<void>;
  height?: number;
  disableCopy?: boolean;
  skipMinification?: boolean;
}

export function PostExpressionPlayer({
  expression,
  mode,
  truncatedPostId,
  isActive,
  onTogglePlay,
  height,
  disableCopy,
  skipMinification,
}: PostExpressionPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const isCropped = useIsCropped(containerRef, { enabled: Boolean(height) });

  const handleClick = () => {
    void onTogglePlay();
  };

  const handleButtonClick: MouseEventHandler<HTMLButtonElement> = (e) => {
    e.stopPropagation();
    void onTogglePlay();
  };

  return (
    <div
      ref={containerRef}
      className="post-expression"
      onClick={handleClick}
      style={
        height
          ? {
              maxHeight: `${height}px`,
              overflow: 'hidden',
            }
          : {}
      }
    >
      <ReadonlyExpression
        expression={expression}
        mode={mode}
        truncatedPostId={truncatedPostId}
        disableCopy={disableCopy}
        skipMinification={skipMinification}
      />
      {isCropped && <div className="post-expression-crop-fade" aria-hidden="true" />}
      {!isActive && (
        <div className="post-expression-overlay" aria-hidden="true">
          <button type="button" className="post-expression-play-button" onClick={handleButtonClick}>
            ▶
          </button>
        </div>
      )}
    </div>
  );
}
