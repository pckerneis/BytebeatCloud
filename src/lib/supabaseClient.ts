import { createClient } from '@supabase/supabase-js';
import { changesPostLists, clearPostLists } from '../services/postListCache';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const authStorageKey = process.env.NEXT_PUBLIC_AUTH_STORAGE_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    'Supabase env vars are missing. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local',
  );
}

// Here rather than after each write, so that no write can leave outdated lists behind
const fetchAndExpireLists: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const url = input instanceof Request ? input.url : String(input);
  if (changesPostLists(init?.method ?? 'GET', url)) clearPostLists();
  return response;
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    ...(authStorageKey ? { storageKey: authStorageKey } : {}),
  },
  global: { fetch: fetchAndExpireLists },
});
