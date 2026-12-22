# Database

## Adding a migration

Add a file to `migrations/` with the next number, and update `seed.sql` if the new schema needs demo data. Never edit
or remove a migration that is already on `main`: production will not run it again.

On each pull request that changes this directory, the `Migrations` check:

1. fails if an existing migration was edited or removed,
2. builds a database from `main`, with its demo data, and applies the new migrations to it,
3. rebuilds a database from scratch and loads `seed.sql`.

It never connects to production, so it cannot catch problems that depend on production data or on changes made by hand
in production.

Vercel deploys the frontend at the same time as the migrations run. A migration should therefore keep the previous
version of the frontend working; remove old columns or functions in a later pull request.

## Deploying to production

The `Deploy migrations` workflow runs when migrations reach `main`. One-time setup:

1. In the GitHub repository settings, create an environment named `production-db` and restrict it to the `main` branch.
2. Add an environment secret `SUPABASE_DB_URL`: the **Session pooler** connection string from the Supabase dashboard
   (Connect), with the database password percent-encoded. The direct connection string does not work, because GitHub
   runners have no IPv6.
3. Run the workflow by hand from the Actions tab, with "Apply" unchecked, and read the list of pending migrations.
4. If the list contains migrations that production already has, they were applied without being recorded. Record them
   (this does not run them), then repeat step 3:

   ```bash
   npx supabase migration repair --db-url "<connection string>" --status applied 000 001 002
   ```

5. Once the list is right, add a repository variable `AUTO_APPLY_MIGRATIONS` with the value `true`. Until then, merges
   only list the pending migrations.

## Weekly challenge themes

Every Saturday at 20:05 UTC, `start_new_weekly_challenge()` takes a theme from `theme_ideas` and removes it from the
table: the theme scheduled for that day if there is one, otherwise a random theme among those without a date. If there
is neither, no challenge starts.

This repository is public, so upcoming themes must not appear in it. Manage them in the production SQL editor:

```sql
-- Add themes to the random draw
insert into public.theme_ideas (idea) values ('Theme A'), ('Theme B')
on conflict (idea) do nothing;

-- Force the theme of a week, new or already in the table. The date is the Saturday when the challenge starts.
insert into public.theme_ideas (idea, scheduled_for) values ('Theme C', '2030-01-05')
on conflict (idea) do update set scheduled_for = excluded.scheduled_for;

-- Put a scheduled theme back in the random draw
update public.theme_ideas set scheduled_for = null where idea = 'Theme C';

-- See what is coming: scheduled themes first, then the random draw
select idea, scheduled_for from public.theme_ideas order by scheduled_for nulls last, idea;
```

## Announcements

An announcement is a banner at the top of the site for signed-in users. Each user sees it until they dismiss it, on
any device. If several are current, a user sees the latest one they have not dismissed. The message is plain text, with
links written as `[label](/page)` or `[label](https://example.com)`. Manage announcements in the production SQL editor:

```sql
-- Publish now, until dismissed
insert into public.announcements (message) values ('Search has new filters. [See what is new](/changelog)');

-- Publish later, and stop showing it after a while
insert into public.announcements (message, starts_at, ends_at)
values ('Message', '2030-01-05 20:10+00', '2030-01-19 20:00+00');

-- Stop showing an announcement
update public.announcements set ends_at = now() where id = '...';

-- See announcements and how many users dismissed them
select a.*, (select count(*) from public.announcement_dismissals d where d.announcement_id = a.id) as dismissals
from public.announcements a order by starts_at desc;
```

## Online test database

The `Reset test database` workflow erases the `BytebeatCloud DEV` project and rebuilds it with the migrations and demo
data of a branch. It runs on pull requests that change this directory and when they reach `main`. There is one test
database, so the last run wins; to pick a branch, run the workflow by hand from the Actions tab. One-time setup:

1. Resume the DEV project in the Supabase dashboard. Free projects pause after about a week without activity.
2. Add a repository secret `SUPABASE_TEST_DB_URL`: the **Session pooler** connection string of the DEV project, with the
   database password percent-encoded. The workflow refuses any other project.
3. In Vercel, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to the values of the DEV project, for
   the **Preview** environment only.
4. In the DEV project, under Authentication > URL Configuration, allow the Vercel preview URLs as redirect URLs.

The demo users have no real mailbox, so they cannot sign in online. Sign in with your own address: Supabase only sends
emails to members of its team, two per hour. Each reset also deletes the account created that way.
