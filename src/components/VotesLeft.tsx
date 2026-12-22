import { useCurrentWeeklyChallenge } from '../hooks/useCurrentWeeklyChallenge';
import { useWeeklyVotes } from '../hooks/useWeeklyVotes';

export function VotesLeft() {
  const { votesPerPerson } = useCurrentWeeklyChallenge();
  const { votesLeft } = useWeeklyVotes();

  if (votesPerPerson === null) return null;

  return (
    <div className="votes-left">
      {votesLeft === null
        ? `Vote for your ${votesPerPerson} favorite entries: the one with the most votes wins.`
        : votesLeft === 0
          ? 'You have used all your votes. Take one back to vote for another entry.'
          : `You have ${votesLeft} of ${votesPerPerson} votes left.`}
    </div>
  );
}
