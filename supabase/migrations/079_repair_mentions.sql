-- Turn mentions that were saved as plain text (@username) into the stored format (@[userId]).
--
-- The website used to miss usernames with uppercase letters (fixed in April 2026), hyphens
-- (May 2026), dots, or more than 30 characters (#110). These mentions had no link and sent
-- no notification.
--
-- Usernames are matched exactly, like in src/utils/mentions.ts. Unknown usernames, URLs and
-- drafts (converted when they are published) are left as they are, and so are texts that
-- would exceed the maximum length.
--
-- People mentioned in the last 7 days are notified, unless they already received a
-- notification for the same comment or post. Older mentions are repaired silently.

BEGIN;

-- It would notify for every repaired post, whatever its age
ALTER TABLE public.posts DISABLE TRIGGER trg_notify_mentions_update;

DO $$
DECLARE
  item record;
  mentioned record;
  repaired text;
  mentioned_ids uuid[];
  repaired_count int := 0;
  notified_count int := 0;
  row_count int;
BEGIN
  FOR item IN
    SELECT 'mention' AS event_type, id, id AS post_id, profile_id AS author_id,
           COALESCE(published_at, created_at) AS written_at, description::text AS content,
           1024 AS max_length
    FROM public.posts
    WHERE description LIKE '%@%' AND is_draft = false
    UNION ALL
    SELECT 'comment_mention', c.id, c.post_id, c.author_id, c.created_at, c.content, 256
    FROM public.comments c
    WHERE c.content LIKE '%@%' AND c.deleted_at IS NULL
    ORDER BY written_at
  LOOP
    repaired := item.content;
    mentioned_ids := ARRAY[]::uuid[];

    FOR mentioned IN
      SELECT DISTINCT p.id, p.username
      FROM regexp_matches(item.content, '(?<![A-Za-z0-9_/-])@([A-Za-z0-9_.-]+)', 'g') AS m
      -- A username cannot end with a dot: final dots are punctuation
      JOIN public.profiles p ON p.username = rtrim(m[1], '.')
    LOOP
      repaired := regexp_replace(
        repaired,
        '(?<![A-Za-z0-9_/-])@' || replace(mentioned.username, '.', '\.')
          || '(?=\.*([^A-Za-z0-9_.-]|$))',
        '@[' || mentioned.id || ']',
        'g'
      );
      mentioned_ids := mentioned_ids || mentioned.id;
    END LOOP;

    CONTINUE WHEN repaired = item.content OR char_length(repaired) > item.max_length;

    IF item.event_type = 'mention' THEN
      UPDATE public.posts SET description = repaired WHERE id = item.id;
    ELSE
      UPDATE public.comments SET content = repaired WHERE id = item.id;
    END IF;
    repaired_count := repaired_count + 1;

    IF item.written_at >= now() - interval '7 days' THEN
      INSERT INTO public.notifications (user_id, actor_id, event_type, post_id)
      SELECT mentions.user_id, item.author_id, item.event_type, item.post_id
      FROM unnest(mentioned_ids) AS mentions(user_id)
      WHERE mentions.user_id <> item.author_id
        AND NOT EXISTS (
          SELECT 1
          FROM public.notifications n
          WHERE n.user_id = mentions.user_id
            AND n.actor_id = item.author_id
            AND n.post_id = item.post_id
            AND n.event_type IN ('mention', 'comment', 'comment_mention')
            -- A comment sends none if the same person sent one in the hour before
            AND n.created_at >= item.written_at - interval '1 hour'
        );
      GET DIAGNOSTICS row_count = ROW_COUNT;
      notified_count := notified_count + row_count;
    END IF;
  END LOOP;

  RAISE NOTICE 'Repaired % posts and comments, sent % notifications', repaired_count, notified_count;
END;
$$;

ALTER TABLE public.posts ENABLE TRIGGER trg_notify_mentions_update;

COMMIT;
