import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/router';
import { supabase } from '../lib/supabaseClient';

interface SignOutButtonProps {
  className: string;
}

/** "Sign out" button that asks for a confirmation, as signing in again takes a new email link. */
export function SignOutButton({ className }: Readonly<SignOutButtonProps>) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  const close = () => {
    if (!pending) setOpen(false);
  };

  const handleConfirm = async () => {
    setPending(true);
    try {
      await supabase.auth.signOut();
      await router.push('/');
    } finally {
      setPending(false);
      setOpen(false);
    }
  };

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        Sign out
      </button>
      {open &&
        // In the body, as the styles of the navigation would apply to the dialog
        createPortal(
          <div className="modal-backdrop">
            <div
              className="modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="sign-out-title"
              aria-describedby="sign-out-description"
              onKeyDown={(e) => {
                if (e.key === 'Escape') close();
              }}
            >
              <h2 id="sign-out-title">Sign out?</h2>
              <p id="sign-out-description">
                To sign in again, you will need to request a new link by email.
              </p>
              <div className="modal-actions">
                <button
                  type="button"
                  className="button secondary"
                  onClick={close}
                  disabled={pending}
                  autoFocus
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="button danger"
                  onClick={() => void handleConfirm()}
                  disabled={pending}
                >
                  {pending ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
