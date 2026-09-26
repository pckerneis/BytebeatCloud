-- Votes for weekly challenge posts: a separate signal from favorites.
-- One vote per (profile, post), no self-voting, only for posts currently
-- participating in the active weekly challenge.

create table if not exists votes (
  id uuid default gen_random_uuid() not null primary key,
  profile_id uuid not null references profiles(id) on delete cascade,
  post_id uuid not null references posts(id) on delete cascade,
  created_at timestamptz default now() not null
);

create index votes_post_id_idx on votes (post_id);
create index votes_profile_id_idx on votes (profile_id);
create unique index votes_profile_post_uidx on votes (profile_id, post_id);

alter table votes enable row level security;

-- Voter sees their own vote rows (so the UI knows "did I vote"); the post's
-- author sees all vote rows on their own posts (so they see their true count).
-- Nobody else can see vote rows they didn't cast on posts they don't own.
create policy "Votes are readable by voter or post author"
on votes for select
to authenticated
using (
  auth.uid() = profile_id
  or exists (select 1 from posts p where p.id = votes.post_id and p.profile_id = auth.uid())
);

create policy "Users can vote for other authors' active challenge posts"
on votes for insert
to authenticated
with check (
  auth.uid() = profile_id
  and exists (
    select 1
    from posts p
      join post_tags pt on pt.post_id = p.id
      join tags t on t.id = pt.tag_id
      join weekly_challenges wc on wc.tag = t.name
    where p.id = votes.post_id
      and p.is_draft = false
      and p.profile_id <> auth.uid()
      and p.created_at >= wc.starts_at and p.created_at < wc.ends_at
      and now() >= wc.starts_at and now() < wc.ends_at
  )
);

create policy "Users can remove their own votes"
on votes for delete
to authenticated
using (auth.uid() = profile_id);

grant all on table votes to anon;
grant all on table votes to authenticated;
grant all on table votes to service_role;
