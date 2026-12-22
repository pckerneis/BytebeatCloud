import { useState } from 'react';
import { useRouter } from 'next/router';
import { useCurrentWeeklyChallenge } from '../hooks/useCurrentWeeklyChallenge';
import { useSupabaseAuth } from '../hooks/useSupabaseAuth';
import { useWeeklyVotes } from '../hooks/useWeeklyVotes';
import type { PostRow } from './PostList';

/** Shown on the entries of the current weekly challenge only */
export function VoteButton({ post }: Readonly<{ post: PostRow }>) {
  const router = useRouter();
  const { user } = useSupabaseAuth();
  const { tag, startsAt, endsAt, votesPerPerson } = useCurrentWeeklyChallenge();
  const { votedPostIds, receivedVotes, votesLeft, toggleVote } = useWeeklyVotes();
  const [isPending, setIsPending] = useState(false);

  const createdAt = new Date(post.created_at);
  const isEntry =
    !post.is_draft &&
    tag !== null &&
    post.tags?.includes(tag) &&
    startsAt !== null &&
    createdAt >= startsAt &&
    endsAt !== null &&
    createdAt < endsAt;
  if (!isEntry || votesPerPerson === null) return null;

  if (user && user.id === post.profile_id) {
    const count = receivedVotes[post.id] ?? 0;
    return (
      <span className="vote-count-readonly" title="Only you can see this">
        {count} vote{count === 1 ? '' : 's'}
      </span>
    );
  }

  const isVoted = votedPostIds.includes(post.id);
  const isOutOfVotes = !isVoted && votesLeft === 0;

  const handleClick = async () => {
    if (!user) {
      await router.push('/login');
      return;
    }
    setIsPending(true);
    await toggleVote(post.id);
    setIsPending(false);
  };

  return (
    <button
      type="button"
      className={`vote-button${isVoted ? ' voted' : ''}${isPending ? ' pending' : ''}`}
      onClick={() => void handleClick()}
      disabled={isPending || isOutOfVotes}
      aria-pressed={isVoted}
      title={isOutOfVotes ? 'You have used all your votes this week' : undefined}
    >
      <svg
        className="vote-icon"
        width="64"
        height="64"
        viewBox="0 0 64 64"
        fill="currentColor"
        xmlns="http://www.w3.org/2000/svg"
      >
        <polygon points="32,2 39.05,22.29 60.53,22.73 43.41,35.71 49.63,56.27 32,44 14.37,56.27 20.59,35.71 3.47,22.73 24.95,22.29" />
      </svg>
      {isVoted ? 'Voted' : 'Vote'}
    </button>
  );
}
