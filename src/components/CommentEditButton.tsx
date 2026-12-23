import { useEffect, useState } from 'react';
import { commentEditTimeLeft } from '../utils/comment-edit';

interface CommentEditButtonProps {
  createdAt: string;
  onClick: () => void;
}

/** Disappears once the comment is too old to be edited. */
export function CommentEditButton({ createdAt, onClick }: Readonly<CommentEditButtonProps>) {
  const [expired, setExpired] = useState(() => commentEditTimeLeft(createdAt) <= 0);

  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), commentEditTimeLeft(createdAt));
    return () => clearTimeout(timer);
  }, [createdAt]);

  if (expired) return null;

  return (
    <button type="button" className="button ghost small" onClick={onClick}>
      Edit
    </button>
  );
}
