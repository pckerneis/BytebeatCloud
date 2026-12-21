import { execSync } from 'node:child_process';

function supabaseStatus() {
  try {
    const out = execSync('supabase status -o json', { encoding: 'utf-8' });
    return JSON.parse(out);
  } catch {
    return null;
  }
}

export default async function globalSetup() {
  const status = supabaseStatus();

  process.env.NEXT_PUBLIC_SUPABASE_URL = status.API_URL;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = status.PUBLISHABLE_KEY;
  process.env.E2E_SUPABASE_SERVICE_ROLE_KEY = status.SERVICE_ROLE_KEY;

  if (!status) {
    throw new Error('Supabase must be running before starting e2e tests.');
  }

  // Tests expect an empty database. On CI, `supabase start` has just created it without seed.
  if (!process.env.CI) {
    execSync('supabase db reset --no-seed', { stdio: 'inherit' });
  }
}
