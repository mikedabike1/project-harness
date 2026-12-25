import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useAutoSizeTextarea } from '../hooks/useAutoSizeTextarea';
import { ChevronDownIcon } from './MetaBadges';

interface InlineSummaryEditorProps {
  originalDescription: string;
  draftDescription?: string;
  isBoard?: boolean;
  onDraftChange: (value: string) => void;
  onSaveDescription: (description: string) => Promise<void>;
  onExpandMore: (draft: string) => void;
}

export function InlineSummaryEditor({
  originalDescription,
  draftDescription,
  isBoard = false,
  onDraftChange,
  onSaveDescription,
  onExpandMore,
}: InlineSummaryEditorProps) {
  const [saving, setSaving] = useState(false);
  const current = draftDescription ?? originalDescription;
  const isDirty = current !== originalDescription;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useAutoSizeTextarea(textareaRef, current, { minHeight: 52 });

  const handleSave = async () => {
    if (saving || !isDirty) return;
    setSaving(true);
    try {
      await onSaveDescription(current);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void handleSave();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      void handleSave();
    }
  };

  const body = (
    <div className="tile-summary" onClick={(e) => e.stopPropagation()}>
      <form className="tile-summary-body" onSubmit={handleSubmit}>
        <textarea
          ref={textareaRef}
          className="tile-summary-textarea"
          name="description"
          value={current}
          onChange={(e) => onDraftChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Add a description..."
          aria-label="Description"
        />
        {isDirty && (
          <div className="tile-summary-actions">
            <span className="tile-summary-status dirty">Unsaved changes</span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => onDraftChange(originalDescription)}
              disabled={saving}
            >
              Revert
            </button>
            <button type="submit" className="btn btn-primary btn-xs" disabled={saving}>
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        )}
      </form>
      <button
        type="button"
        className="tile-more-btn"
        onClick={() => onExpandMore(current)}
        aria-label="Show more details and fields"
      >
        <span>More</span>
        <ChevronDownIcon />
      </button>
    </div>
  );

  return isBoard ? (
    <div className="board-card-detail" onClick={(e) => e.stopPropagation()}>
      {body}
    </div>
  ) : (
    body
  );
}
