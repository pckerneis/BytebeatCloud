import { useEffect, useState } from 'react';
import Link from 'next/link';
import Head from 'next/head';
import { supabase } from '../lib/supabaseClient';
import { PostList, type PostRow } from '../components/PostList';
import { useSupabaseAuth } from '../hooks/useSupabaseAuth';
import { enrichWithTags } from '../utils/tags';
import { validateExpression } from '../utils/expression-validator';
import { PostExpressionPlayer } from '../components/PostExpressionPlayer';
import { useBytebeatPlayer } from '../hooks/useBytebeatPlayer';
import { usePlayerStore } from '../hooks/usePlayerStore';
import { FeaturedPosts } from '../components/FeaturedPosts';
import { getRandomPlaylistPosts } from '../services/playlistsClient';
import { canBeListed, selectPostList } from '../services/postExpressions';
import { POST_LIST_CODE_HEIGHT } from '../constants';
import { getPostList, postListKey, savePostList } from '../services/postListCache';
import { LatestWeeklyPodium } from '../components/WeeklyPodium';
import { useCurrentWeeklyChallenge } from '../hooks/useCurrentWeeklyChallenge';
import { formatPostByAuthor } from '../utils/post-format';

const FEATURED_PLAYLIST_ID = process.env.NEXT_PUBLIC_FEATURED_PLAYLIST_ID;
const FEATURED_COUNT = 5;

function shortenVersion(version: string | undefined): string | undefined {
  return version?.slice(0, 7);
}

export default function Home() {
  const { user, loading: authLoading } = useSupabaseAuth();
  const userId = user?.id;
  // Null while they load. Empty: no selection, trending posts are shown instead.
  const [featuredPosts, setFeaturedPosts] = useState<PostRow[] | null>(
    FEATURED_PLAYLIST_ID ? null : [],
  );
  const showTrending = featuredPosts?.length === 0;
  const [trendingPosts, setTrendingPosts] = useState<PostRow[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(true);
  const [trendingError, setTrendingError] = useState('');
  const [topPickPost, setTopPickPost] = useState<PostRow | null>(null);
  const [topPickLoading, setTopPickLoading] = useState(false);
  const [topPickError, setTopPickError] = useState('');
  const [timeLeftText, setTimeLeftText] = useState<string | null>(null);
  const {
    weekNumber: currentWeekNumber,
    theme: currentTheme,
    endsAt: challengeEndsAt,
  } = useCurrentWeeklyChallenge();

  const { toggle, stop, isPlaying } = useBytebeatPlayer();
  const { setPlaylist, setCurrentPostById } = usePlayerStore();
  const [activeTopPickId, setActiveTopPickId] = useState<string | null>(null);

  useEffect(() => {
    // Wait for auth, as the posts tell whether the viewer favorited them
    if (!FEATURED_PLAYLIST_ID || authLoading) return;

    const listKey = postListKey(userId, 'featured');
    const cached = getPostList(listKey);
    if (cached) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFeaturedPosts(cached.posts);
      return;
    }

    let cancelled = false;
    void getRandomPlaylistPosts(FEATURED_PLAYLIST_ID, FEATURED_COUNT).then((posts) => {
      if (cancelled) return;
      setFeaturedPosts(posts);
      // An empty list can be a failed request
      if (posts.length > 0) savePostList(listKey, { posts, page: 0, hasMore: false });
    });
    return () => {
      cancelled = true;
    };
  }, [userId, authLoading]);

  useEffect(() => {
    // Wait for auth, otherwise signed-in users load everything twice
    if (authLoading || !showTrending) return;

    const listKey = postListKey(userId, 'trending');
    const cached = getPostList(listKey);
    if (cached) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTrendingPosts(cached.posts);
      setTrendingLoading(false);
      return;
    }

    let cancelled = false;

    const loadTrending = async () => {
      setTrendingLoading(true);
      setTrendingError('');

      const rpcResult = await selectPostList((columns) =>
        supabase.rpc('get_global_feed', { page: 0 }).select(columns),
      );

      if (cancelled) return;

      if (rpcResult.error) {
        setTrendingError(rpcResult.error.message ?? String(rpcResult.error));
        setTrendingPosts([]);
        setTrendingLoading(false);
        return;
      }

      let rows = (rpcResult.data ?? []) as PostRow[];

      if (rows.length > 0) {
        rows = (await enrichWithTags(rows)) as PostRow[];
      }

      // Security: drop posts with invalid expressions
      rows = rows.filter(canBeListed);

      if (cancelled) return;
      setTrendingPosts(rows);
      savePostList(listKey, { posts: rows, page: 0, hasMore: false });
      setTrendingLoading(false);
    };

    void loadTrending();

    return () => {
      cancelled = true;
    };
  }, [userId, authLoading, showTrending]);

  useEffect(() => {
    // Wait for auth, otherwise signed-in users load everything twice
    if (authLoading) return;

    let cancelled = false;

    const loadWeekly = async () => {
      setTopPickLoading(true);
      setTopPickError('');
      setTopPickPost(null);

      // Load the most recent completed challenge with a winner.
      const { data: latestWinner, error: previousError } = await supabase.rpc(
        'get_latest_weekly_challenge_winner',
      );

      if (cancelled) return;

      const previousChallengeRow =
        latestWinner && Array.isArray(latestWinner) ? latestWinner[0] : latestWinner;

      if (previousError || !previousChallengeRow || !(previousChallengeRow as any).winner_post_id) {
        setTopPickPost(null);
        if (previousError) {
          setTopPickError('Unable to load featured post.');
        }
        setTopPickLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from('posts_with_meta')
        .select()
        .eq('id', (previousChallengeRow as any).winner_post_id)
        .eq('is_draft', false)
        .maybeSingle();

      if (cancelled) return;

      if (error || !data) {
        setTopPickPost(null);
        setTopPickError('Unable to load featured post.');
        setTopPickLoading(false);
        return;
      }

      let row = data as PostRow;

      if (!validateExpression(row.expression, row.mode).valid) {
        setTopPickPost(null);
        setTopPickError('Featured post has an invalid expression.');
        setTopPickLoading(false);
        return;
      }

      setTopPickPost(row);
      setTopPickLoading(false);
    };

    void loadWeekly();

    return () => {
      cancelled = true;
    };
  }, [userId, authLoading]);

  const handleTopPickPlay = async (post: PostRow) => {
    if (isPlaying && activeTopPickId === post.id) {
      await stop();
      setActiveTopPickId(null);
      setCurrentPostById(null);
      return;
    }

    await stop();

    if (!validateExpression(post.expression, post.mode).valid) {
      return;
    }

    const sr = post.sample_rate;

    await toggle(post.expression, post.mode, sr);
    setActiveTopPickId(post.id);
    setPlaylist([post], post.id);
    setCurrentPostById(post.id);
  };

  // Update time left text every minute
  useEffect(() => {
    if (!challengeEndsAt) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTimeLeftText(null);
      return;
    }

    const updateTimeLeft = () => {
      const now = new Date();
      const diff = challengeEndsAt.getTime() - now.getTime();

      if (diff <= 0) {
        setTimeLeftText(null);
        return;
      }

      const minutes = Math.floor(diff / (1000 * 60));
      const hours = Math.floor(diff / (1000 * 60 * 60));
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));

      if (days >= 1) {
        setTimeLeftText(`${days} day${days > 1 ? 's' : ''} left`);
      } else if (hours >= 1) {
        setTimeLeftText(`${hours} hour${hours > 1 ? 's' : ''} left`);
      } else {
        setTimeLeftText(`${minutes} minute${minutes > 1 ? 's' : ''} left`);
      }
    };

    updateTimeLeft();
    const interval = setInterval(updateTimeLeft, 60000); // Update every minute

    return () => clearInterval(interval);
  }, [challengeEndsAt]);

  const linkToDiscord = process.env.NEXT_PUBLIC_DISCORD_LINK;

  return (
    <>
      <Head>
        <title>Bytebeat Composer & Community Platform | BytebeatCloud</title>
        <meta
          name="description"
          content="Create bytebeat music online. Share, discover, and participate weekly challenges. The only social bytebeat platform with community features."
        />
        <meta property="og:type" content="website" />
        <meta property="og:title" content="BytebeatCloud" />
        <meta
          property="og:description"
          content="Create bytebeat music online. Share, discover, and participate weekly challenges. The only social bytebeat platform with community features."
        />
        <meta
          property="og:image"
          content={`${typeof window !== 'undefined' ? window.location.origin : ''}/api/og/default`}
        />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
      </Head>
      <section className="home-section">
        <h2>Welcome to BytebeatCloud!</h2>
        <p>
          A platform to <Link href="/explore">explore</Link> and <Link href="/create">share</Link>{' '}
          tiny musical expressions.
        </p>

        {FEATURED_PLAYLIST_ID && !showTrending && (
          <FeaturedPosts posts={featuredPosts} currentUserId={userId} />
        )}

        {currentTheme && (
          <fieldset>
            <legend>Bytebeat of the Week</legend>
            <>
              {topPickLoading && <p>Loading last week&apos;s top pick…</p>}
              {!topPickLoading && topPickError && <p className="error-message">{topPickError}</p>}
              {!topPickLoading && !topPickError && topPickPost && (
                <>
                  <p>
                    Last Week&apos;s Top Pick is{' '}
                    <Link href={`/post/${topPickPost.id}`}>
                      {formatPostByAuthor(topPickPost.title, topPickPost.author_username)}
                    </Link>
                  </p>
                  <PostExpressionPlayer
                    expression={topPickPost.expression}
                    mode={topPickPost.mode}
                    isActive={isPlaying && activeTopPickId === topPickPost.id}
                    onTogglePlay={() => handleTopPickPlay(topPickPost)}
                    height={75}
                    disableCopy={topPickPost.license === 'all-rights-reserved'}
                  />
                  <LatestWeeklyPodium />
                </>
              )}
            </>
            <p>
              Week #{currentWeekNumber}: theme is &quot;{currentTheme ?? 'TBA'}&quot;
              {timeLeftText && <span className="time-left"> — {timeLeftText}</span>}
            </p>
            <ul>
              <li>
                <Link href="/explore?tab=weekly">View entries</Link>
              </li>
              <li>
                <Link href="/create?weekly">Submit yours</Link>
              </li>
              <li>
                <Link href="/about-weekly">About</Link>
              </li>
            </ul>
          </fieldset>
        )}

        <fieldset>
          <legend>What is bytebeat?</legend>
          <p>
            Bytebeat is a minimalist music format where sounds are generated by small programs that
            use arithmetic and bitwise operations to create unique algorithmic soundscapes.
          </p>

          <p>
            <Link href="/what-is-bytebeat">Learn more about bytebeat</Link>
          </p>

          <p>
            <Link href="/explore">Browse existing bytebeats</Link> or{' '}
            <Link href="/create">create your own</Link>.
          </p>

          <p>
            BytebeatCloud is open-source and community-driven. Ideas and contributions welcome on{' '}
            <Link href="https://github.com/pckerneis/BytebeatCloud" target="_blank">
              GitHub
            </Link>
            !
          </p>

          {linkToDiscord && (
            <p>
              Join the community on <Link href={linkToDiscord}>Discord</Link> to exchange about
              bytebeat techniques, suggest features or report bugs.
            </p>
          )}
        </fieldset>

        {showTrending && (
          <section className="mt-30">
            <h3>Trending posts</h3>
            {trendingLoading && <p className="text-centered">Loading trending posts…</p>}
            {!trendingLoading && trendingError && <p className="error-message">{trendingError}</p>}
            {!trendingLoading && !trendingError && trendingPosts.length === 0 && (
              <p className="text-centered">No trending posts yet.</p>
            )}
            {!trendingLoading && !trendingError && trendingPosts.length > 0 && (
              <>
                <PostList
                  posts={trendingPosts}
                  currentUserId={user ? (user as any).id : undefined}
                  codeMaxHeight={POST_LIST_CODE_HEIGHT}
                />
                <p className="text-centered">
                  <Link href="/explore">Explore more posts →</Link>
                </p>
              </>
            )}
          </section>
        )}

        <div className="home-footer">
          <div>
            <div>BytebeatCloud</div>
            <div title={process.env.NEXT_PUBLIC_APP_VERSION ?? 'dev'}>
              {shortenVersion(process.env.NEXT_PUBLIC_APP_VERSION) ?? 'dev'}
            </div>
            <div>
              <Link href="/changelog">What&apos;s new</Link>
            </div>
          </div>
          <div>
            <div>
              <Link href="/terms">Terms of Service</Link>
            </div>
            <div>
              <Link href="/privacy">Privacy Policy</Link>
            </div>
            <div>
              <Link href="/legal-notice">Legal Notice</Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
