import { type ReactNode, useId, useRef, useState } from 'react';

import { formatClock } from '../../../../shared/replay.ts';
import { lintStory, STORY_LIMITS } from '../../../../shared/story.ts';
import { appendNote } from '../../../../shared/story-write.ts';
import { StorySaveError, useStoryWriter } from '../../../hooks/use-story-file.ts';

/** What a failed save means for the person, in plain words. */
function saveMessage(error: unknown) {
  if (!(error instanceof StorySaveError)) return 'Could not save. Check your connection and try again.';
  if (error.status === 409) return `${error.message}. Your text is still here: copy it, reload, and save again.`;
  if (error.status === 403 || error.status === 404) return 'Editing is turned off for this deployment.';
  return error.message;
}

/**
 * Text first, honestly: a story is edited as its source. Problems show as you type with line and column, the preview
 * under the box renders the draft, and a save carries the revision it started from so nobody's words are lost.
 */
export function StoryEditor({
  id,
  initial,
  rev,
  onDone,
  children,
}: {
  id: string;
  initial: string;
  rev: number;
  onDone: () => void;
  children: (draft: string) => ReactNode;
}) {
  const writer = useStoryWriter(id);
  const box = useRef<HTMLTextAreaElement>(null);
  const label = useId();
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | undefined>(undefined);
  const problems = lintStory(draft);
  const errors = problems.filter((problem) => problem.severity === 'error');
  const jump = (line: number, column: number) => {
    const element = box.current;
    if (!element) return;
    const offset =
      draft
        .split('\n')
        .slice(0, line - 1)
        .reduce((total, text) => total + text.length + 1, 0) +
      column -
      1;
    element.focus();
    element.setSelectionRange(offset, offset);
  };
  const save = async () => {
    setSaving(true);
    setMessage(undefined);
    try {
      await writer.save(draft, rev);
      onDone();
    } catch (error) {
      setMessage(saveMessage(error));
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <section className="st-editor" aria-labelledby={label} data-testid="story-editor">
        <div className="st-editor-head">
          <h3 id={label}>Edit story</h3>
          <span className="st-editor-actions">
            <button type="button" onClick={onDone} disabled={saving}>
              Cancel
            </button>
            <button type="button" className="st-primary" onClick={save} disabled={saving || errors.length > 0} data-testid="story-save">
              {saving ? 'Saving' : 'Save'}
            </button>
          </span>
        </div>
        <textarea
          ref={box}
          className="st-source"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          spellCheck={false}
          maxLength={STORY_LIMITS.bytes}
          aria-invalid={errors.length > 0}
          rows={Math.min(18, Math.max(8, draft.split('\n').length + 1))}
        />
        {problems.length ? (
          <ul className="st-problems" aria-live="polite">
            {problems.slice(0, 4).map((problem) => (
              <li key={`${problem.line}:${problem.column}:${problem.message}`} data-severity={problem.severity}>
                <button type="button" onClick={() => jump(problem.line, problem.column)}>
                  {problem.line}:{problem.column}
                </button>{' '}
                {problem.message}
              </li>
            ))}
          </ul>
        ) : (
          <p className="st-hint">Parses cleanly. Blocks you change here are kept when an agent rewrites the story.</p>
        )}
        {message ? (
          <p className="st-save-error" role="alert">
            {message}
          </p>
        ) : null}
      </section>
      <p className="st-preview-label">Preview</p>
      {children(draft)}
    </>
  );
}

/** One sentence pinned to the moment the playhead was at when the box opened. Enter saves, Escape closes. */
export function NoteBox({
  id,
  at,
  source,
  rev,
  builtIn,
  onDone,
}: {
  id: string;
  at: number;
  source: string;
  rev: number;
  builtIn: boolean;
  onDone: () => void;
}) {
  const writer = useStoryWriter(id);
  const [text, setText] = useState('');
  const [message, setMessage] = useState<string | undefined>(undefined);
  const save = async () => {
    if (!text.trim()) return onDone();
    try {
      // why: the built-in story is not stored yet; the first note saves it with the note so the moments stay.
      if (builtIn) await writer.save(appendNote(source, { at, text, by: 'person' }), rev);
      else await writer.addNote(at, text);
      onDone();
    } catch (error) {
      setMessage(saveMessage(error));
    }
  };
  return (
    <form
      className="st-notebox"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      data-testid="story-notebox"
    >
      <label>
        <span>Note at {formatClock(at)}</span>
        <input
          // biome-ignore lint/a11y/noAutofocus: why: the person just asked to write; the box opens for typing.
          autoFocus
          value={text}
          maxLength={STORY_LIMITS.sentence}
          placeholder="What happens here?"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onDone();
          }}
        />
      </label>
      <button type="submit" className="st-primary">
        Add
      </button>
      {message ? (
        <p className="st-save-error" role="alert">
          {message}
        </p>
      ) : null}
    </form>
  );
}
