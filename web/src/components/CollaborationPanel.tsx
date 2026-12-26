import { useEffect, useState } from 'react';
import {
  addComment,
  addIssueLink,
  fetchComments,
  fetchIssueLinks,
  removeIssueLink,
} from '../api/client';
import type { CommentItem, IssueLinkItem, WorkItemKind } from '../types/domain';

interface CollaborationPanelProps {
  kind: WorkItemKind;
  itemId: number | string;
}

const LINK_TYPES = ['Relates', 'Blocks', 'Duplicate'];

export function CollaborationPanel({ kind, itemId }: CollaborationPanelProps) {
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [links, setLinks] = useState<IssueLinkItem[]>([]);
  const [commentDraft, setCommentDraft] = useState('');
  const [linkTarget, setLinkTarget] = useState('');
  const [linkType, setLinkType] = useState('Relates');
  const [postingComment, setPostingComment] = useState(false);
  const [postingLink, setPostingLink] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchComments(kind, itemId)
      .then((list) => {
        if (active) setComments(list);
      })
      .catch(() => {
        // Leave empty if unsupported
      });
    fetchIssueLinks(kind, itemId)
      .then((list) => {
        if (active) setLinks(list);
      })
      .catch(() => {
        // Leave empty if unsupported
      });
    return () => {
      active = false;
    };
  }, [kind, itemId]);

  const handleAddComment = async () => {
    const body = commentDraft.trim();
    if (!body) return;
    setPostingComment(true);
    setPanelError(null);
    try {
      const created = await addComment(kind, itemId, body);
      setComments((prev) => [...prev, created]);
      setCommentDraft('');
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Failed to post comment.');
    } finally {
      setPostingComment(false);
    }
  };

  const handleAddLink = async () => {
    const targetKey = linkTarget.trim();
    if (!targetKey) return;
    setPostingLink(true);
    setPanelError(null);
    try {
      const created = await addIssueLink(kind, itemId, { targetKey, type: linkType });
      setLinks((prev) => [...prev, created]);
      setLinkTarget('');
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Failed to add link.');
    } finally {
      setPostingLink(false);
    }
  };

  const handleRemoveLink = async (linkId?: string) => {
    if (!linkId) return;
    setPanelError(null);
    try {
      await removeIssueLink(kind, itemId, linkId);
      setLinks((prev) => prev.filter((l) => l.id !== linkId));
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Failed to remove link.');
    }
  };

  return (
    <div className="collab-panel">
      {panelError && (
        <div className="inline-error" role="alert">
          {panelError}
        </div>
      )}

      <div className="collab-section">
        <div className="collab-heading">Links ({links.length})</div>
        {links.length > 0 && (
          <ul className="collab-list">
            {links.map((link, idx) => (
              <li key={link.id ?? `${link.targetKey}-${idx}`} className="collab-link-row">
                <span className="meta-pill">{link.type}</span>
                <span className="collab-link-key">{link.targetKey}</span>
                {link.targetTitle && <span className="collab-muted">{link.targetTitle}</span>}
                {link.id && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => void handleRemoveLink(link.id)}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="collab-inline-form">
          <select
            className="filter-select"
            value={linkType}
            onChange={(e) => setLinkType(e.target.value)}
            aria-label="Link type"
          >
            {LINK_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={linkTarget}
            onChange={(e) => setLinkTarget(e.target.value)}
            placeholder="Target key (e.g. PH-12)"
            aria-label="Target issue key"
          />
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            onClick={() => void handleAddLink()}
            disabled={postingLink || !linkTarget.trim()}
          >
            {postingLink ? 'Linking...' : 'Link'}
          </button>
        </div>
      </div>

      <div className="collab-section">
        <div className="collab-heading">Comments ({comments.length})</div>
        {comments.length > 0 && (
          <ul className="collab-list">
            {comments.map((c) => (
              <li key={String(c.id)} className="collab-comment">
                <div className="collab-comment-meta">
                  <strong>{c.author}</strong>
                  <span className="collab-muted">{new Date(c.created_at).toLocaleString()}</span>
                </div>
                <div className="collab-comment-body">{c.body}</div>
              </li>
            ))}
          </ul>
        )}
        <div className="collab-inline-form">
          <input
            type="text"
            value={commentDraft}
            onChange={(e) => setCommentDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleAddComment();
              }
            }}
            placeholder="Write a comment..."
            aria-label="New comment"
          />
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            onClick={() => void handleAddComment()}
            disabled={postingComment || !commentDraft.trim()}
          >
            {postingComment ? 'Posting...' : 'Comment'}
          </button>
        </div>
      </div>
    </div>
  );
}
