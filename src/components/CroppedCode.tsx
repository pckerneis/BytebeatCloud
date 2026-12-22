import { useRef } from 'react';
import { useIsCropped } from '../hooks/useIsCropped';
import { HighlightedCode } from './HighlightedCode';

interface CroppedCodeProps {
  code: string;
  /** Must set the height */
  className: string;
}

/** Read-only code in a block of fixed height, which fades out like the post cards when it is cut. */
export function CroppedCode({ code, className }: Readonly<CroppedCodeProps>) {
  const ref = useRef<HTMLDivElement>(null);
  const isCropped = useIsCropped(ref, { content: code });

  return (
    <div ref={ref} className={`cropped-code ${className}`}>
      <HighlightedCode code={code} />
      {isCropped && <div className="post-expression-crop-fade" aria-hidden="true" />}
    </div>
  );
}
