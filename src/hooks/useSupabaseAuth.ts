import { useEffect, useState } from 'react';
import type { Session, AuthChangeEvent } from '@supabase/supabase-js';
import { supabase } from '../lib/supabaseClient';

// Supabase emits SIGNED_IN with a new session object each time the tab regains
// focus. Keep the same user object unless the user really changed, so that effects
// depending on it do not fetch their data again.
function keepUserIdentity(previous: Session | null, next: Session | null): Session | null {
  if (
    previous &&
    next &&
    previous.user.id === next.user.id &&
    previous.user.updated_at === next.user.updated_at
  ) {
    return { ...next, user: previous.user };
  }
  return next;
}

export function useSupabaseAuth() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    const init = async () => {
      const { data } = await supabase.auth.getSession();
      if (isMounted) {
        setSession(data.session ?? null);
        setLoading(false);
      }

      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((_event: AuthChangeEvent, newSession: Session | null) => {
        if (isMounted) {
          setSession((previous) => keepUserIdentity(previous, newSession));
        }
      });

      return () => {
        subscription.unsubscribe();
      };
    };

    const cleanupPromise = init();

    return () => {
      isMounted = false;
      void cleanupPromise;
    };
  }, []);

  const user = session?.user ?? null;

  return { session, user, loading };
}
