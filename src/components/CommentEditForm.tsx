import { useEffect, useRef, useState } from 'react';
import { COMMENT_MAX } from '../constants';
import { updateComment, type EditedComment } from '../services/commentsClient';
import { convertMentionsToIds } from '../utils/mentions';
import { AutocompleteTextarea } from './AutocompleteTextarea';

interface CommentEditFormProps {
  commentId: string;
  /** Text of the comment, with mentions in display format (@username) */
  initialText: string;
  onSaved: (comment: EditedComment) => void;
  onCancel: () => void;
}

export function CommentEditForm({
  commentId,
  initialText,
  onSaved,
  onCancel,
}: Readonly<CommentEditFormProps>) {
  const formRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(initialText);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const textarea = formRef.current?.querySelector('textarea');
    textarea?.focus();
    textarea?.setSelectionRange(textarea.value.length, textarea.value.length);
  }, []);

  const handleSave = async () => {
    if (text.trim() === initialText.trim()) {
      onCancel();
      return;
    }

    setPending(true);
    setError('');
    const result = await updateComment(commentId, await convertMentionsToIds(text.trim()));
    setPending(false);

    if ('error' in result) {
      setError(result.error);
    } else {
      onSaved(result);
    }
  };

  return (
    <div ref={formRef} className="comment-edit-form">
      <AutocompleteTextarea
        value={text}
        onChange={setText}
        ariaLabel="Edit comment"
        rows={2}
        maxLength={COMMENT_MAX}
        className="border-bottom-accent-focus"
      />
      <div className="comment-form-footer">
        <span className="secondary-text" style={{ fontSize: '12px' }}>
          {text.length}/{COMMENT_MAX}
        </span>
        <div className="comment-edit-buttons">
          <button
            type="button"
            className="button ghost small"
            onClick={onCancel}
            disabled={pending}
          >
            Cancel
          </button>
          <button
            type="button"
            className="button secondary small"
            onClick={() => void handleSave()}
            disabled={pending || !text.trim()}
          >
            {pending ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
      {error && <p className="error-message">{error}</p>}
    </div>
  );
}
