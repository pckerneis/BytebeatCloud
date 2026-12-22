import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useCurrentWeeklyChallenge } from './useCurrentWeeklyChallenge';
import { useSupabaseAuth } from './useSupabaseAuth';
import {
  castVote,
  getMyWeeklyVotes,
  removeVote,
  type MyWeeklyVotes,
} from '../services/votesClient';

interface WeeklyVotes extends MyWeeklyVotes {
  /** Null when the user is signed out or the current challenge has no votes */
  votesLeft: number | null;
  toggleVote: (postId: string) => Promise<void>;
}

const NO_VOTES: MyWeeklyVotes = { votedPostIds: [], receivedVotes: {} };

const WeeklyVotesContext = createContext<WeeklyVotes>({
  ...NO_VOTES,
  votesLeft: null,
  toggleVote: async () => {},
});

export function WeeklyVotesProvider({ children }: Readonly<{ children: ReactNode }>) {
  const { user } = useSupabaseAuth();
  const { id: challengeId, votesPerPerson } = useCurrentWeeklyChallenge();
  const userId = user?.id;
  // Votes loaded for another user or another week are ignored
  const key = userId && votesPerPerson !== null ? `${userId}/${challengeId}` : null;
  const [loaded, setLoaded] = useState<{ key: string; votes: MyWeeklyVotes } | null>(null);
  const votes = loaded !== null && loaded.key === key ? loaded.votes : null;

  const load = useCallback(
    () =>
      getMyWeeklyVotes().then((result) => {
        if (key !== null && result) setLoaded({ key, votes: result });
      }),
    [key],
  );

  useEffect(() => {
    if (key !== null) void load();
  }, [key, load]);

  const toggleVote = useCallback(
    async (postId: string) => {
      if (!userId || !votes) return;
      const { error } = votes.votedPostIds.includes(postId)
        ? await removeVote(userId, postId)
        : await castVote(userId, postId);
      if (error) console.warn('Error updating vote', error.message);
      // Votes can also change in another tab, so the database has the last word
      await load();
    },
    [userId, votes, load],
  );

  const value = useMemo<WeeklyVotes>(
    () => ({
      ...(votes ?? NO_VOTES),
      votesLeft:
        votes && votesPerPerson !== null
          ? Math.max(0, votesPerPerson - votes.votedPostIds.length)
          : null,
      toggleVote,
    }),
    [votes, votesPerPerson, toggleVote],
  );

  return <WeeklyVotesContext.Provider value={value}>{children}</WeeklyVotesContext.Provider>;
}

export function useWeeklyVotes() {
  return useContext(WeeklyVotesContext);
}
