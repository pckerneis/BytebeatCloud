import { execSync } from 'node:child_process';

/**
 * Starts the captures from an empty database, like the E2E tests.
 *
 * `supabase db reset` sometimes fails with a 502 while restarting the containers, after the
 * migrations were applied. The reset itself has succeeded then: wait for the API instead of
 * failing.
 */
export default async function globalSetup() {
  try {
    execSync('supabase db reset --no-seed', { stdio: 'inherit' });
  } catch {
    console.warn('[capture] supabase db reset reported an error, waiting for the API to recover');
  }

  const status = JSON.parse(execSync('supabase status -o json', { encoding: 'utf-8' }));
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${status.API_URL}/rest/v1/`, {
        headers: { apikey: status.PUBLISHABLE_KEY },
      });
      if (response.ok) return;
    } catch {
      // Not ready yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('[capture] Supabase API did not come back after the database reset');
}
