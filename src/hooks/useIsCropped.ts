import { useEffect, useState, type RefObject } from 'react';

/** Whether the content of an element is taller than the element. Checked again when `content` changes. */
export function useIsCropped(
  ref: RefObject<HTMLElement | null>,
  { enabled = true, content }: { enabled?: boolean; content?: string } = {},
) {
  const [isCropped, setIsCropped] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const observer = new ResizeObserver(() => {
      setIsCropped(el.scrollHeight > el.clientHeight);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      setIsCropped(false);
    };
  }, [ref, enabled, content]);

  return isCropped;
}
