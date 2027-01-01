import { useRouter } from 'next/router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ExportWavModal } from './ExportWavModal';
import { ModeOption } from '../model/expression';
import { LICENSE_OPTIONS } from '../model/postEditor';
import { supabase } from '../lib/supabaseClient';
import { useSupabaseAuth } from '../hooks/useSupabaseAuth';
import { useCurrentUserProfile } from '../hooks/useCurrentUserProfile';
import { PostList, type PostRow } from './PostList';
import { PostLineage } from './PostLineage';
import Link from 'next/link';
import { enrichWithTags } from '../utils/tags';
import { validateExpression } from '../utils/expression-validator';
import { useCurrentWeeklyChallenge } from '../hooks/useCurrentWeeklyChallenge';
import {
  renderDescriptionWithTagsAndMentions,
  extractMentionUserIds,
  extractPostIds,
  type PostInfo,
} from '../utils/description-renderer';
import { formatPostTitle, formatAuthorUsername, hasVisibleTitle } from '../utils/post-format';
import { COMMENT_MAX } from '../constants';
import { AutocompleteTextarea } from './AutocompleteTextarea';
import { CommentEditButton } from './CommentEditButton';
import { CommentEditForm } from './CommentEditForm';
import { setCommentPinned, type EditedComment } from '../services/commentsClient';
import { convertMentionsToIds, convertMentionsToUsernames } from '../utils/mentions';
import { formatRelativeTime } from '../utils/time';
import { PlaylistCard } from './PlaylistCard';
import { getPlaylistsOfPost, type PlaylistSummary } from '../services/playlistsClient';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import { BackButton } from './BackButton';
import { searchLink } from '../model/searchFilters';
import { countForks } from '../services/searchClient';

interface Comment {
  id: string;
  content: string;
  created_at: string;
  edited_at: string | null;
  pinned_at: string | null;
  author_id: string;
  author_username: string | null;
  reply_to_comment_id: string | null;
}

interface Playlist {
  id: string;
  name: string;
  description: string;
  created_at: string;
  author_id: string;
  author_username: string | null;
  postsCount?: number;
}

interface PostDetailViewProps {
  postId: string;
  baseUrl?: string;
  scrollToComments?: boolean;
}

export function PostDetailView({
  postId,
  baseUrl,
  scrollToComments,
}: Readonly<PostDetailViewProps>) {
  const router = useRouter();

  const [posts, setPosts] = useState<PostRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mentionUserMap, setMentionUserMap] = useState<Map<string, string>>(new Map());
  const [postMap, setPostMap] = useState<Map<string, PostInfo>>(new Map());
  const [showExportModal, setShowExportModal] = useState(false);
  const [shareButtonText, setShareButtonText] = useState('Share');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportCategory, setReportCategory] = useState('');
  const [reportDetails, setReportDetails] = useState('');
  const [hasReported, setHasReported] = useState(false);
  const [reportPending, setReportPending] = useState(false);
  const [reportError, setReportError] = useState('');
  const [activeTab, setActiveTab] = useState<'comments' | 'playlists' | 'lineage'>('comments');

  const [comments, setComments] = useState<Comment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [commentPending, setCommentPending] = useState(false);
  const [commentError, setCommentError] = useState('');
  const [commentMentionUserMap, setCommentMentionUserMap] = useState<Map<string, string>>(
    new Map(),
  );
  const [commentPostMap, setCommentPostMap] = useState<Map<string, PostInfo>>(new Map());
  const [reportedCommentIds, setReportedCommentIds] = useState<Set<string>>(new Set());
  const [commentReportOpen, setCommentReportOpen] = useState<string | null>(null);
  const [commentReportCategory, setCommentReportCategory] = useState('');
  const [commentReportDetails, setCommentReportDetails] = useState('');
  const [commentReportPending, setCommentReportPending] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState<string | null>(null);
  const [deleteConfirmAuthorId, setDeleteConfirmAuthorId] = useState<string | null>(null);
  const [deleteAlsoReport, setDeleteAlsoReport] = useState(false);
  const [deleteReportCategory, setDeleteReportCategory] = useState('');
  const [deletePending, setDeletePending] = useState(false);
  const [editing, setEditing] = useState<{ commentId: string; text: string } | null>(null);
  const [pinPending, setPinPending] = useState(false);
  const [pinError, setPinError] = useState<{ commentId: string; message: string } | null>(null);
  const [replyToCommentId, setReplyToCommentId] = useState<string | null>(null);
  const [replyToUsername, setReplyToUsername] = useState<string | null>(null);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);
  useRef<HTMLDivElement | null>(null);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [byteCount, setByteCount] = useState<number>(0);
  const [forksCount, setForksCount] = useState(0);

  useEffect(() => {
    let cancelled = false;

    setForksCount(0);
    void countForks(postId).then((count) => {
      if (!cancelled) setForksCount(count);
    });
    return () => {
      cancelled = true;
    };
  }, [postId]);

  const tabs = ['comments', 'playlists', 'lineage'] as const;

  // Handle swipe gestures to switch tabs
  const handleSwipeLeft = () => {
    const currentIndex = tabs.indexOf(activeTab);
    if (currentIndex < tabs.length - 1) {
      const nextTab = tabs[currentIndex + 1];
      setActiveTab(nextTab as typeof activeTab);
    }
  };

  const handleSwipeRight = () => {
    const currentIndex = tabs.indexOf(activeTab);
    if (currentIndex > 0) {
      const prevTab = tabs[currentIndex - 1];
      setActiveTab(prevTab as typeof activeTab);
    }
  };

  const swipeState = useSwipeGesture({
    onSwipeLeft: handleSwipeLeft,
    onSwipeRight: handleSwipeRight,
    threshold: 100,
    enabled: true,
  });
  const [playlistsLoading, setPlaylistsLoading] = useState(false);
  const [addToPlaylistOpen, setAddToPlaylistOpen] = useState(false);
  const [addToPlaylistPending, setAddToPlaylistPending] = useState(false);
  const [addToPlaylistError, setAddToPlaylistError] = useState<string>('');

  // Playlists that include this post (for the tab display)
  const [postPlaylists, setPostPlaylists] = useState<PlaylistSummary[]>([]);
  const [postPlaylistsLoading, setPostPlaylistsLoading] = useState(false);

  const { weekNumber: currentWeekNumber, theme: currentWeekTheme } = useCurrentWeeklyChallenge();

  const { user, loading: authLoading } = useSupabaseAuth();
  const userId: string | undefined = (user as any)?.id;
  const { username: currentUsername } = useCurrentUserProfile();
  useMemo(() => (user ? (user as any).id : null), [user]);
  const postPlaylistIdSet = useMemo(() => new Set(postPlaylists.map((p) => p.id)), [postPlaylists]);

  const handleReportPost = () => {
    if (!user) {
      void router.push('/login');
      return;
    }
    if (hasReported || posts.length === 0) return;
    setReportCategory('');
    setReportDetails('');
    setReportError('');
    setReportOpen(true);
  };

  const openAddToPlaylist = async () => {
    if (!user) {
      void router.push('/login');
      return;
    }
    setAddToPlaylistError('');
    setAddToPlaylistOpen(true);
    setPlaylists([]);
    setPlaylistsLoading(true);
    const { data, error } = await supabase
      .from('playlists')
      .select('id, title, description, created_at, owner_id:owner_id')
      .eq('owner_id', (user as any).id)
      .order('updated_at', { ascending: false });
    if (error) {
      console.warn('Error loading playlists', error.message);
      setPlaylists([]);
    } else {
      const rows = (data ?? []).map((p: any) => ({
        id: p.id as string,
        name: p.title as string,
        description: (p.description as string) ?? '',
        created_at: p.created_at as string,
        author_id: p.owner_id as string,
        author_username: currentUsername ?? null,
      }));
      setPlaylists(rows);
    }
    setPlaylistsLoading(false);
  };

  const handleAppendToPlaylist = async (playlistId: string) => {
    if (!user || posts.length === 0) return;
    setAddToPlaylistPending(true);
    setAddToPlaylistError('');
    try {
      const { data: posRow, error: posErr } = await supabase
        .from('playlist_entries')
        .select('position')
        .eq('playlist_id', playlistId)
        .order('position', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (posErr) throw posErr;
      const nextPos = (posRow?.position ?? 0) + 1;

      const { error: insertErr } = await supabase.from('playlist_entries').insert({
        playlist_id: playlistId,
        post_id: posts[0].id,
        position: nextPos,
      });
      if (insertErr) throw insertErr;
      setAddToPlaylistOpen(false);
      // Refresh playlists containing this post so the tab count updates
      try {
        setPostPlaylistsLoading(true);
        setPostPlaylists((await getPlaylistsOfPost(posts[0].id, userId)) ?? []);
      } catch (_refreshErr) {
        // Best-effort; ignore
      } finally {
        setPostPlaylistsLoading(false);
      }
    } catch (e: any) {
      console.warn('Failed to append to playlist', e?.message || e);
      setAddToPlaylistError('Failed to add to playlist. Please try again.');
    } finally {
      setAddToPlaylistPending(false);
    }
  };

  const closeReport = () => setReportOpen(false);

  const submitReport = async () => {
    if (!user || posts.length === 0 || !reportCategory) return;
    if (reportCategory === 'Other' && !reportDetails.trim()) return;
    setReportPending(true);
    setReportError('');
    try {
      const { error: reportErr } = await supabase.from('post_reports').insert({
        reporter_id: (user as any).id,
        post_id: posts[0].id,
        reason: reportCategory,
        details: reportDetails.trim() || null,
      });

      if (reportErr) {
        if ((reportErr as any).code === '23505') {
          setHasReported(true);
          setReportOpen(false);
          return;
        }
        throw reportErr;
      }

      setHasReported(true);
      setReportOpen(false);
    } catch (e) {
      setReportError('Failed to submit report. Please try again.');
    } finally {
      setReportPending(false);
    }
  };

  const handleShare = async () => {
    const effectiveBaseUrl =
      baseUrl || (typeof window !== 'undefined' ? window.location.origin : '');
    const shareUrl = `${effectiveBaseUrl}/post/${postId}`;
    const title = posts[0]?.title;
    const shareTitle = hasVisibleTitle(title) ? title : 'Check out this bytebeat';

    if (navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          url: shareUrl,
        });
      } catch (err) {
        // User cancelled or share failed silently
      }
    } else {
      try {
        await navigator.clipboard.writeText(shareUrl);
        setShareButtonText('Link copied!');
        setTimeout(() => setShareButtonText('Share'), 2000);
      } catch (err) {
        console.error('Failed to copy link', err);
      }
    }
  };

  useEffect(() => {
    // Wait for auth, otherwise signed-in users load everything twice
    if (!postId || authLoading) return;

    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError('');
      setPosts([]);

      const { data, error } = await supabase
        .from('posts_with_meta')
        .select()
        .eq('id', postId)
        .maybeSingle();

      if (cancelled) return;

      if (error) {
        console.warn('Error loading post', error.message);
        setError('Unable to load post.');
        setLoading(false);
        return;
      }

      if (!data) {
        setError('Post not found.');
        setLoading(false);
        return;
      }

      let rowWithCount = data as PostRow;

      if (!validateExpression(rowWithCount.expression, rowWithCount.mode).valid) {
        setError('This post contains an invalid expression.');
        setLoading(false);
        return;
      }

      [rowWithCount] = (await enrichWithTags([rowWithCount])) as PostRow[];

      if (user) {
        const { data: reportRow } = await supabase
          .from('post_reports')
          .select('id')
          .eq('reporter_id', (user as any).id)
          .eq('post_id', rowWithCount.id)
          .maybeSingle();
        if (!cancelled) setHasReported(!!reportRow);
      }

      const mentionUserIds = extractMentionUserIds(rowWithCount.description ?? '');
      if (mentionUserIds.length > 0) {
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id, username')
          .in('id', mentionUserIds);

        if (profiles) {
          const userMap = new Map<string, string>();
          for (const p of profiles) {
            userMap.set(p.id, p.username);
          }
          setMentionUserMap(userMap);
        }
      }

      const postIds = extractPostIds(rowWithCount.description ?? '');
      if (postIds.length > 0) {
        const { data: linkedPosts } = await supabase
          .from('posts')
          .select('id, title, author:profiles!posts_profile_id_fkey(username)')
          .in('id', postIds);

        if (linkedPosts) {
          const pMap = new Map<string, PostInfo>();
          for (const p of linkedPosts) {
            pMap.set(p.id, {
              title: formatPostTitle(p.title),
              authorUsername: formatAuthorUsername((p.author as any)?.username),
            });
          }
          setPostMap(pMap);
        }
      }

      setByteCount(new TextEncoder().encode(rowWithCount.expression).length);

      setPosts([rowWithCount]);
      setLoading(false);
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [postId, user, authLoading]);

  useEffect(() => {
    if (!postId || posts.length === 0) return;
    if (activeTab !== 'comments') return;

    let cancelled = false;

    const loadComments = async () => {
      setCommentsLoading(true);
      const { data, error } = await supabase
        .from('comments')
        .select(
          'id, content, created_at, edited_at, pinned_at, author_id, reply_to_comment_id, author:profiles!comments_author_id_fkey(username)',
        )
        .eq('post_id', postId)
        .is('deleted_at', null)
        .order('created_at', { ascending: true });

      if (cancelled) return;

      if (error) {
        console.warn('Error loading comments', error.message);
        setComments([]);
      } else {
        const rows = (data ?? []).map((c: any) => ({
          id: c.id as string,
          content: c.content as string,
          created_at: c.created_at as string,
          edited_at: (c.edited_at as string) ?? null,
          pinned_at: (c.pinned_at as string) ?? null,
          author_id: c.author_id as string,
          author_username: (c.author?.username as string) ?? null,
          reply_to_comment_id: (c.reply_to_comment_id as string) ?? null,
        }));
        setComments(rows);

        const allMentionIds = new Set<string>();
        for (const c of rows) {
          for (const uid of extractMentionUserIds(c.content)) {
            allMentionIds.add(uid);
          }
        }
        if (allMentionIds.size > 0) {
          const { data: profiles } = await supabase
            .from('profiles')
            .select('id, username')
            .in('id', [...allMentionIds]);
          if (profiles && !cancelled) {
            const userMap = new Map<string, string>();
            for (const p of profiles) {
              userMap.set(p.id, p.username);
            }
            setCommentMentionUserMap(userMap);
          }
        } else {
          setCommentMentionUserMap(new Map());
        }

        const allPostIds = new Set<string>();
        for (const c of rows) {
          for (const pid of extractPostIds(c.content)) {
            allPostIds.add(pid);
          }
        }
        if (allPostIds.size > 0) {
          const { data: linkedPosts } = await supabase
            .from('posts')
            .select('id, title, author:profiles!posts_profile_id_fkey(username)')
            .in('id', [...allPostIds]);
          if (linkedPosts && !cancelled) {
            const pMap = new Map<string, PostInfo>();
            for (const p of linkedPosts) {
              pMap.set(p.id, {
                title: formatPostTitle(p.title),
                authorUsername: formatAuthorUsername((p.author as any)?.username),
              });
            }
            setCommentPostMap(pMap);
          }
        } else {
          setCommentPostMap(new Map());
        }

        if (user) {
          const commentIds = rows.map((c) => c.id);
          const { data: reports } = await supabase
            .from('comment_reports')
            .select('comment_id')
            .eq('reporter_id', (user as any).id)
            .in('comment_id', commentIds);
          if (reports && !cancelled) {
            setReportedCommentIds(new Set(reports.map((r: any) => r.comment_id)));
          }
        }
      }
      setCommentsLoading(false);
    };

    void loadComments();

    return () => {
      cancelled = true;
    };
  }, [postId, posts.length, activeTab, user]);

  // Auto-scroll to comments section when scrollToComments is true.
  // Guarded by a ref so this only fires once per post: otherwise it would
  // re-run (and force the tab back to comments) every time the user picks
  // another tab, since scrollToComments stays true for as long as the
  // detail view is open.
  const hasAutoScrolledToCommentsRef = useRef(false);

  useEffect(() => {
    hasAutoScrolledToCommentsRef.current = false;
  }, [postId]);

  useEffect(() => {
    if (
      scrollToComments &&
      !hasAutoScrolledToCommentsRef.current &&
      !commentsLoading &&
      posts.length > 0
    ) {
      hasAutoScrolledToCommentsRef.current = true;
      // Switch to comments tab first
      if (activeTab !== 'comments') {
        setActiveTab('comments');
      }
      // Scroll to comments section after a short delay to ensure DOM is ready
      setTimeout(() => {
        const commentsSection = document.getElementById('comments');
        if (commentsSection) {
          commentsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 100);
    }
  }, [scrollToComments, commentsLoading, posts.length, activeTab]);

  // Load playlists containing this post (used for Playlists tab and tab count)
  useEffect(() => {
    if (!postId || posts.length === 0) return;

    let cancelled = false;

    const loadPlaylistsForPost = async () => {
      setPostPlaylistsLoading(true);
      setPostPlaylists([]);

      const rows = await getPlaylistsOfPost(postId, userId);
      if (cancelled) return;

      setPostPlaylists(rows ?? []);
      setPostPlaylistsLoading(false);
    };

    void loadPlaylistsForPost();

    return () => {
      cancelled = true;
    };
  }, [postId, posts.length, userId]);

  const loadMissingCommentMentions = async (content: string) => {
    const missingIds = extractMentionUserIds(content).filter(
      (id) => !commentMentionUserMap.has(id),
    );
    if (missingIds.length === 0) return;

    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, username')
      .in('id', missingIds);
    if (profiles) {
      setCommentMentionUserMap((prev) => {
        const newMap = new Map(prev);
        for (const p of profiles) {
          newMap.set(p.id, p.username);
        }
        return newMap;
      });
    }
  };

  const handleEditComment = async (comment: Comment) => {
    const { text } = await convertMentionsToUsernames(comment.content);
    setEditing({ commentId: comment.id, text });
  };

  const handleCommentSaved = async (edited: EditedComment) => {
    await loadMissingCommentMentions(edited.content);
    setComments((prev) => prev.map((c) => (c.id === edited.id ? { ...c, ...edited } : c)));
    setEditing(null);
  };

  const handleSubmitComment = async () => {
    if (!user || !newComment.trim() || posts.length === 0) return;
    setCommentPending(true);
    setCommentError('');

    const contentWithIds = await convertMentionsToIds(newComment.trim());

    const { data, error } = await supabase.rpc('create_comment', {
      p_post_id: posts[0].id,
      p_content: contentWithIds,
      p_reply_to_comment_id: replyToCommentId,
    });

    if (error) {
      console.warn('Error adding comment', error.message);
      setCommentError('Failed to add comment. Please try again.');
      setCommentPending(false);
      return;
    }

    if (data?.error) {
      setCommentError(data.error);
      setCommentPending(false);
      return;
    }

    await loadMissingCommentMentions(data.content);

    setComments((prev) => [
      ...prev,
      {
        id: data.id,
        content: data.content,
        created_at: data.created_at,
        edited_at: null,
        pinned_at: null,
        author_id: data.author_id,
        author_username: currentUsername ?? null,
        reply_to_comment_id: data.reply_to_comment_id ?? null,
      },
    ]);
    setNewComment('');
    setReplyToCommentId(null);
    setReplyToUsername(null);
    setCommentPending(false);
  };

  const handleReply = (commentId: string, username: string | null) => {
    if (!username) return;
    setReplyToCommentId(commentId);
    setReplyToUsername(username);

    if (!newComment.startsWith(`@${username}`)) {
      setNewComment(`@${username} ${newComment}`);
    }

    // Scroll to comment form
    setTimeout(() => {
      const commentForm = document.querySelector('.comment-form');
      if (commentForm) {
        commentForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        // Focus the textarea
        const textarea = commentForm.querySelector('textarea');
        if (textarea) {
          textarea.focus();
          // Move cursor to end
          textarea.setSelectionRange(textarea.value.length, textarea.value.length);
        }
      }
    }, 100);
  };

  const handleCancelReply = () => {
    setReplyToCommentId(null);
    setReplyToUsername(null);
    if (newComment.startsWith(`@${replyToUsername} `)) {
      setNewComment('');
    }
  };

  const handleScrollToComment = (commentId: string) => {
    const commentElement = document.querySelector(`[data-comment-id="${commentId}"]`);
    if (commentElement) {
      commentElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedCommentId(commentId);
      setTimeout(() => {
        setHighlightedCommentId(null);
      }, 2000);
    }
  };

  const handleTogglePin = async (comment: Comment) => {
    const pinned = !comment.pinned_at;
    setPinPending(true);
    setPinError(null);

    const result = await setCommentPinned(comment.id, pinned);
    setPinPending(false);
    if ('error' in result) {
      setPinError({ commentId: comment.id, message: result.error });
      return;
    }

    setComments((prev) =>
      prev.map((c) => {
        if (c.id === comment.id) return { ...c, pinned_at: result.pinned_at };
        return pinned ? { ...c, pinned_at: null } : c;
      }),
    );
    // The comment moves to the top of the list, possibly out of view
    if (pinned) setTimeout(() => handleScrollToComment(comment.id), 100);
  };

  const handleOpenDeleteConfirm = (commentId: string, authorId: string) => {
    setDeleteConfirmOpen(commentId);
    setDeleteConfirmAuthorId(authorId);
    setDeleteAlsoReport(false);
    setDeleteReportCategory('');
  };

  const handleConfirmDelete = async () => {
    if (!user || !deleteConfirmOpen) return;
    setDeletePending(true);

    if (deleteAlsoReport && deleteReportCategory && deleteConfirmAuthorId !== (user as any).id) {
      await supabase.from('comment_reports').insert({
        reporter_id: (user as any).id,
        comment_id: deleteConfirmOpen,
        reason: deleteReportCategory,
      });
      setReportedCommentIds((prev) => new Set([...prev, deleteConfirmOpen]));
    }

    const { error } = await supabase
      .from('comments')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', deleteConfirmOpen);
    if (error) {
      console.warn('Error deleting comment', error.message);
      setDeletePending(false);
      return;
    }
    setComments((prev) => prev.filter((c) => c.id !== deleteConfirmOpen));
    setDeleteConfirmOpen(null);
    setDeleteConfirmAuthorId(null);
    setDeletePending(false);
  };

  const handleOpenCommentReport = (commentId: string) => {
    if (!user) {
      void router.push('/login');
      return;
    }
    setCommentReportOpen(commentId);
    setCommentReportCategory('');
    setCommentReportDetails('');
  };

  const handleSubmitCommentReport = async () => {
    if (!user || !commentReportOpen || !commentReportCategory) return;
    setCommentReportPending(true);

    const { error } = await supabase.from('comment_reports').insert({
      reporter_id: (user as any).id,
      comment_id: commentReportOpen,
      reason: commentReportCategory,
      details: commentReportDetails || null,
    });

    if (error) {
      console.warn('Error reporting comment', error.message);
      setCommentReportPending(false);
      return;
    }

    setReportedCommentIds((prev) => new Set([...prev, commentReportOpen]));
    setCommentReportOpen(null);
    setCommentReportPending(false);
  };

  const pinnedComment = comments.find((c) => c.pinned_at);
  const orderedComments = pinnedComment
    ? [pinnedComment, ...comments.filter((c) => c !== pinnedComment)]
    : comments;

  const isWeeklyParticipation =
    currentWeekNumber !== null &&
    posts.length > 0 &&
    !posts[0]?.is_draft &&
    new RegExp(`(^|\\s)#week${currentWeekNumber}(?!\\w)`).test(posts[0]?.description ?? '');

  return (
    <>
      <section>
        <BackButton />
        <h2>Post detail</h2>

        {loading && <p>Loading…</p>}
        {!loading && error && <p className="error-message">{error}</p>}

        {!loading && !error && posts.length > 0 && (
          <>
            {isWeeklyParticipation && currentWeekTheme && (
              <div className="info-panel">
                <div>
                  This post participates in the{' '}
                  <Link href="/explore?tab=weekly">#week{currentWeekNumber} challenge</Link>.
                </div>
                <div>This week&#39;s theme is &#34;{currentWeekTheme}&#34;.</div>
              </div>
            )}

            <PostList
              posts={posts}
              currentUserId={user ? (user as any).id : undefined}
              skipMinification={true}
              variant="detail"
            />

            {posts[0]?.description && (
              <p className="post-description-detail white-space-pre-wrap">
                {renderDescriptionWithTagsAndMentions(
                  posts[0].description,
                  mentionUserMap,
                  postMap,
                )}
              </p>
            )}

            {byteCount && (
              <p className="smaller">
                Size: {byteCount} byte{byteCount > 1 ? 's' : ''}
              </p>
            )}

            {posts[0]?.license &&
              (() => {
                const licenseInfo = LICENSE_OPTIONS.find((opt) => opt.value === posts[0].license);
                if (!licenseInfo) return null;
                const requiresAttribution =
                  posts[0].license === 'cc-by' || posts[0].license === 'cc-by-sa';
                return (
                  <div className="post-license">
                    <p>
                      {licenseInfo.url ? (
                        <a href={licenseInfo.url} target="_blank" rel="noopener noreferrer">
                          {licenseInfo.label}
                        </a>
                      ) : (
                        <span>{licenseInfo.label}</span>
                      )}
                    </p>
                    {requiresAttribution && posts[0].author_username && (
                      <p className="post-license-attribution">
                        Attribution: credit @{posts[0].author_username} and link to this page.
                      </p>
                    )}
                  </div>
                );
              })()}

            <div className="post-detail-actions">
              {!(
                posts[0]?.license === 'all-rights-reserved' &&
                posts[0]?.profile_id !== (user as any)?.id
              ) && (
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() => setShowExportModal(true)}
                >
                  Export to WAV
                </button>
              )}
              {user && posts[0]?.profile_id === (user as any).id && (
                <button
                  type="button"
                  className="button secondary small ml-10"
                  onClick={() => router.push(`/export-video/${posts[0].id}`)}
                >
                  Export Video
                </button>
              )}
              <button type="button" className="button secondary small ml-10" onClick={handleShare}>
                {shareButtonText}
              </button>
              {user && (
                <button
                  type="button"
                  className="button secondary small ml-10"
                  onClick={() => void openAddToPlaylist()}
                >
                  Add to playlist
                </button>
              )}
              {user && posts[0]?.profile_id !== (user as any).id && (
                <button
                  type="button"
                  className="button secondary small ml-auto"
                  onClick={handleReportPost}
                  disabled={hasReported}
                >
                  {hasReported ? 'Reported' : 'Report'}
                </button>
              )}
            </div>

            <div className="search-links">
              {forksCount > 0 && (
                <Link {...searchLink({ forkOf: postId })} className="button small search-link">
                  {forksCount === 1 ? 'See its fork' : `See its ${forksCount} forks`}
                </Link>
              )}
              {posts[0].author_username && (
                <Link href={`/u/${posts[0].author_username}`} className="button small search-link">
                  More from @{posts[0].author_username}
                </Link>
              )}
            </div>

            {showExportModal && posts[0] && (
              <ExportWavModal
                expression={posts[0].expression}
                mode={(posts[0].mode as ModeOption) || ModeOption.Uint8}
                sampleRate={posts[0].sample_rate || 8000}
                username={posts[0].author_username}
                title={posts[0].title}
                onClose={() => setShowExportModal(false)}
              />
            )}

            <div style={{ overflowX: 'hidden' }}>
              <div className="tab-header mt-30 mb-30">
                <span
                  className={`tab-button ${activeTab === 'comments' ? 'active' : ''}`}
                  onClick={() => setActiveTab('comments')}
                >
                  Comments ({comments.length})
                </span>
                <span
                  className={`tab-button ${activeTab === 'playlists' ? 'active' : ''}`}
                  onClick={() => setActiveTab('playlists')}
                >
                  Playlists ({postPlaylists.length})
                </span>
                <span
                  className={`tab-button ${activeTab === 'lineage' ? 'active' : ''}`}
                  onClick={() => setActiveTab('lineage')}
                >
                  Lineage
                </span>
              </div>

              {activeTab === 'comments' && (
                <div
                  style={{
                    transform: `translateX(${swipeState.translateX}px)`,
                    transition: swipeState.isDragging ? 'none' : 'transform 0.3s ease-out',
                  }}
                >
                  <div id="comments" className="comments-section">
                    {commentsLoading && <p className="text-centered">Loading comments…</p>}
                    {!commentsLoading && comments.length === 0 && (
                      <p className="secondary-text text-centered">
                        No comments yet. Be the first to comment!
                      </p>
                    )}
                    {!commentsLoading && comments.length > 0 && (
                      <ul className="comments-list">
                        {orderedComments.map((c) => {
                          const replyToComment = c.reply_to_comment_id
                            ? comments.find((comment) => comment.id === c.reply_to_comment_id)
                            : null;
                          return (
                            <li
                              key={c.id}
                              className={`comment-item${highlightedCommentId === c.id ? ' highlighted' : ''}`}
                              data-comment-id={c.id}
                            >
                              {c.pinned_at && (
                                <div className="comment-pinned">
                                  Pinned by @{formatAuthorUsername(posts[0].author_username)}
                                </div>
                              )}
                              {replyToComment && (
                                <div
                                  className="comment-reply-indicator"
                                  onClick={() => handleScrollToComment(c.reply_to_comment_id!)}
                                  style={{ cursor: 'pointer' }}
                                >
                                  Replying to @
                                  {formatAuthorUsername(replyToComment.author_username)}
                                </div>
                              )}
                              <div className="comment-header">
                                <Link href={`/u/${c.author_username}`} className="comment-author">
                                  @{formatAuthorUsername(c.author_username)}
                                </Link>
                                <span className="comment-date">
                                  {formatRelativeTime(c.created_at)}
                                  {c.edited_at && (
                                    <span title={`Edited ${formatRelativeTime(c.edited_at)}`}>
                                      {' '}
                                      (edited)
                                    </span>
                                  )}
                                </span>
                              </div>
                              {editing?.commentId === c.id ? (
                                <CommentEditForm
                                  commentId={c.id}
                                  initialText={editing.text}
                                  onSaved={(edited) => void handleCommentSaved(edited)}
                                  onCancel={() => setEditing(null)}
                                />
                              ) : (
                                <p className="comment-content white-space-pre-wrap">
                                  {renderDescriptionWithTagsAndMentions(
                                    c.content,
                                    commentMentionUserMap,
                                    commentPostMap,
                                  )}
                                </p>
                              )}
                              {user && editing?.commentId !== c.id && (
                                <div className="comment-actions">
                                  <button
                                    type="button"
                                    className="button ghost small pl-0"
                                    onClick={() => handleReply(c.id, c.author_username)}
                                  >
                                    Reply
                                  </button>
                                  {(user as any).id === c.author_id && (
                                    <CommentEditButton
                                      createdAt={c.created_at}
                                      onClick={() => void handleEditComment(c)}
                                    />
                                  )}
                                  {posts[0]?.profile_id === (user as any).id && (
                                    <button
                                      type="button"
                                      className="button ghost small"
                                      onClick={() => void handleTogglePin(c)}
                                      disabled={pinPending}
                                    >
                                      {c.pinned_at ? 'Unpin' : 'Pin'}
                                    </button>
                                  )}
                                  {((user as any).id === c.author_id ||
                                    posts[0]?.profile_id === (user as any).id) && (
                                    <button
                                      type="button"
                                      className="button ghost small"
                                      onClick={() => handleOpenDeleteConfirm(c.id, c.author_id)}
                                    >
                                      Delete
                                    </button>
                                  )}
                                  {(user as any).id !== c.author_id &&
                                    posts[0]?.profile_id !== (user as any).id && (
                                      <button
                                        type="button"
                                        className="button ghost small"
                                        onClick={() => handleOpenCommentReport(c.id)}
                                        disabled={reportedCommentIds.has(c.id)}
                                      >
                                        {reportedCommentIds.has(c.id) ? 'Reported' : 'Report'}
                                      </button>
                                    )}
                                </div>
                              )}
                              {pinError?.commentId === c.id && (
                                <p className="error-message">{pinError.message}</p>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {user ? (
                      <div className="comment-form">
                        {replyToUsername && (
                          <div
                            style={{
                              marginBottom: '8px',
                              fontSize: '14px',
                              color: 'var(--secondary-text-color)',
                            }}
                          >
                            Replying to @{replyToUsername}{' '}
                            <button
                              type="button"
                              className="button ghost small"
                              onClick={handleCancelReply}
                              style={{ padding: '0 4px' }}
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                        <AutocompleteTextarea
                          value={newComment}
                          onChange={setNewComment}
                          placeholder="Add a comment..."
                          rows={2}
                          maxLength={COMMENT_MAX}
                          className="border-bottom-accent-focus"
                        />
                        <div className="comment-form-footer">
                          <span className="secondary-text" style={{ fontSize: '12px' }}>
                            {newComment.length}/{COMMENT_MAX}
                          </span>
                          <button
                            type="button"
                            className="button secondary"
                            onClick={() => void handleSubmitComment()}
                            disabled={commentPending || !newComment.trim()}
                          >
                            {commentPending ? 'Posting…' : 'Post comment'}
                          </button>
                        </div>
                        {commentError && (
                          <p className="error-message" style={{ marginTop: '8px' }}>
                            {commentError}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="secondary-text">
                        <Link href="/login">Log in</Link> to leave a comment.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'playlists' && (
                <div
                  style={{
                    transform: `translateX(${swipeState.translateX}px)`,
                    transition: swipeState.isDragging ? 'none' : 'transform 0.3s ease-out',
                  }}
                >
                  <div className="playlists-section">
                    {postPlaylistsLoading && <p className="text-centered">Loading playlists…</p>}
                    {!postPlaylistsLoading && postPlaylists.length === 0 && (
                      <p className="secondary-text text-centered">
                        No playlists yet. Add this track to a playlist.
                      </p>
                    )}
                    {!postPlaylistsLoading && postPlaylists.length > 0 && (
                      <ul>
                        {postPlaylists.map((pl) => (
                          <PlaylistCard key={pl.id} playlist={pl} />
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'lineage' && (
                <div
                  style={{
                    transform: `translateX(${swipeState.translateX}px)`,
                    transition: swipeState.isDragging ? 'none' : 'transform 0.3s ease-out',
                  }}
                >
                  <PostLineage postId={posts[0].id} />
                </div>
              )}
            </div>
          </>
        )}
      </section>
      {deleteConfirmOpen && (
        <div className="modal-backdrop">
          <div className="modal modal-wide">
            <h2>Delete comment?</h2>
            <p>This action cannot be undone.</p>
            {user && deleteConfirmAuthorId && deleteConfirmAuthorId !== (user as any).id && (
              <div className="mb-12">
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={deleteAlsoReport}
                    onChange={(e) => setDeleteAlsoReport(e.target.checked)}
                    disabled={deletePending}
                  />
                  Also report this comment
                </label>
                {deleteAlsoReport && (
                  <select
                    value={deleteReportCategory}
                    onChange={(e) => setDeleteReportCategory(e.target.value)}
                    className="w-full mt-8"
                    disabled={deletePending}
                  >
                    <option value="" disabled>
                      Select a reason
                    </option>
                    <option value="Spam">Spam</option>
                    <option value="Harassment">Harassment</option>
                    <option value="Hate">Hate</option>
                    <option value="Sexual content">Sexual content</option>
                    <option value="Other">Other</option>
                  </select>
                )}
              </div>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => setDeleteConfirmOpen(null)}
                disabled={deletePending}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button danger"
                onClick={() => void handleConfirmDelete()}
                disabled={deletePending || (deleteAlsoReport && !deleteReportCategory)}
              >
                {deletePending ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
      {addToPlaylistOpen && (
        <div className="modal-backdrop">
          <div className="modal modal-wide">
            <h2>Add to playlist</h2>
            <p className="secondary-text">Choose one of your playlists or create a new one.</p>
            {playlistsLoading ? (
              <p className="text-centered">Loading…</p>
            ) : playlists.length > 0 ? (
              <ul
                style={{
                  listStyle: 'none',
                  padding: 0,
                  margin: 0,
                  maxHeight: 240,
                  overflowY: 'auto',
                }}
              >
                {playlists.map((pl) => {
                  const alreadyHas = postPlaylistIdSet.has(pl.id);
                  return (
                    <li key={pl.id} className="flex-row align-items-center py-8">
                      <div className="flex-grow">
                        <div className="weight-600">{pl.name}</div>
                        {pl.description && (
                          <div className="secondary-text smaller mt-5">{pl.description}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="button small primary"
                        onClick={() => {
                          if (!alreadyHas) void handleAppendToPlaylist(pl.id);
                        }}
                        disabled={addToPlaylistPending || alreadyHas}
                        aria-disabled={addToPlaylistPending || alreadyHas}
                        title={alreadyHas ? 'This post is already in this playlist' : undefined}
                      >
                        {alreadyHas ? 'Added' : addToPlaylistPending ? 'Adding…' : 'Add'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="secondary-text">You have no playlists yet.</p>
            )}
            {addToPlaylistError && <p className="error-message mt-8">{addToPlaylistError}</p>}
            <div className="form-actions mt-10">
              <button
                type="button"
                className="button secondary"
                onClick={() => setAddToPlaylistOpen(false)}
                disabled={addToPlaylistPending}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button primary"
                onClick={() => router.push(`/playlists/new?sourcePostId=${posts[0]?.id}`)}
                disabled={addToPlaylistPending}
              >
                Create new playlist
              </button>
            </div>
          </div>
        </div>
      )}
      {commentReportOpen && (
        <div className="modal-backdrop">
          <div className="modal modal-wide">
            <h2>Report comment</h2>
            <p>
              Reports are confidential. The comment author will not know who reported them. Reports
              are reviewed by moderators.
            </p>
            <select
              value={commentReportCategory}
              onChange={(e) => setCommentReportCategory(e.target.value)}
              className="w-full mb-12"
              disabled={commentReportPending}
            >
              <option value="" disabled>
                Select a reason
              </option>
              <option value="Spam">Spam</option>
              <option value="Harassment">Harassment</option>
              <option value="Hate">Hate</option>
              <option value="Sexual content">Sexual content</option>
              <option value="Other">Other</option>
            </select>
            {commentReportCategory === 'Other' && (
              <textarea
                value={commentReportDetails}
                onChange={(e) => setCommentReportDetails(e.target.value)}
                placeholder="Please provide details..."
                rows={3}
                className="border-bottom-accent-focus w-full mb-12"
                disabled={commentReportPending}
              />
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => setCommentReportOpen(null)}
                disabled={commentReportPending}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button danger"
                onClick={() => void handleSubmitCommentReport()}
                disabled={
                  commentReportPending ||
                  !commentReportCategory ||
                  (commentReportCategory === 'Other' && !commentReportDetails.trim())
                }
              >
                Submit report
              </button>
            </div>
          </div>
        </div>
      )}
      {reportOpen && (
        <div className="modal-backdrop">
          <div className="modal modal-wide">
            <h2>Report post</h2>
            <p>
              Reports are confidential. The post author will not know who reported them. Reports are
              reviewed by moderators.
            </p>
            <select
              value={reportCategory}
              onChange={(e) => setReportCategory(e.target.value)}
              className="w-full mb-12"
              disabled={reportPending}
            >
              <option value="" disabled>
                Select a reason
              </option>
              <option value="Spam">Spam</option>
              <option value="Harassment">Harassment</option>
              <option value="Hate">Hate</option>
              <option value="Sexual content">Sexual content</option>
              <option value="Copyright violation">Copyright violation</option>
              <option value="Malicious code">Malicious code</option>
              <option value="Other">Other</option>
            </select>
            <textarea
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Additional details..."
              rows={4}
              className="border-bottom-accent-focus w-full mb-12"
              disabled={reportPending}
            />
            {reportError && <p className="error-message">{reportError}</p>}
            <div className="modal-actions">
              <button
                type="button"
                className="button secondary"
                onClick={closeReport}
                disabled={reportPending}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button danger"
                onClick={() => void submitReport()}
                disabled={
                  reportPending ||
                  !reportCategory ||
                  (reportCategory === 'Other' && !reportDetails.trim())
                }
              >
                Submit report
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
