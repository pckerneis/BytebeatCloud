import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getLatestPodium, type PodiumEntry } from '../services/votesClient';
import { formatPostByAuthor } from '../utils/post-format';

export function WeeklyPodium({ title, entries }: { title: string; entries: PodiumEntry[] }) {
  if (entries.length === 0) return null;

  return (
    <div className="weekly-podium">
      <p>{title}</p>
      <ol>
        {entries.map((entry) => (
          // A deleted post leaves its rank empty
          <li key={entry.post_id} value={entry.rank}>
            <Link href={`/post/${entry.post_id}`}>
              {formatPostByAuthor(entry.title, entry.author_username)}
            </Link>{' '}
            <span className="secondary-text">
              — {entry.votes_count} vote{entry.votes_count === 1 ? '' : 's'}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function LatestWeeklyPodium() {
  const [entries, setEntries] = useState<PodiumEntry[]>([]);

  useEffect(() => {
    let cancelled = false;
    void getLatestPodium().then((podium) => {
      if (!cancelled) setEntries(podium);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return <WeeklyPodium title="Last week's votes:" entries={entries} />;
}
