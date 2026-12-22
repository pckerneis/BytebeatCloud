import { useState } from 'react';

/** Shares the address of the page: with the share menu of the device on touch screens, or by copying it. */
export function ShareButton({ title }: Readonly<{ title: string }>) {
  const [copied, setCopied] = useState(false);

  const handleClick = async () => {
    const url = `${window.location.origin}${window.location.pathname}`;
    try {
      if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      // The share menu was closed, or access to the clipboard refused
    }
  };

  return (
    <button type="button" className="button secondary" onClick={() => void handleClick()}>
      {copied ? 'Link copied' : 'Share'}
    </button>
  );
}
