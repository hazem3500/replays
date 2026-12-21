import { useId, useState } from 'react';

import { AnimatedIcon } from '../../../components/animated-icon.tsx';
import { usePlayhead } from '../../../player.ts';
import { formatClock } from '../../../../shared/replay.ts';
import type { ResolvedLayout } from './defaults.ts';
import { PREVIEW_ROWS, SeeAll } from './SeeAll.tsx';
import { SourceLabel } from './SlotEdit.tsx';
import { useLayout } from './when.ts';

const STRINGS = {
  title: 'Timeline',
  by: { human: 'Note', cli: 'Note from the CLI', agent: 'Agent' },
  add: (at: number) => `Add a note at ${formatClock(at)}`,
  placeholder: 'What happens here?',
  save: 'Add note',
  seek: (title: string, at: number) => `${title}, go to ${formatClock(at)}`,
};

function momentState(index: number, reached: number) {
  if (index === reached - 1) return 'current';
  return index >= reached ? 'future' : 'past';
}

type Moment = ResolvedLayout['timeline']['moments'][number];

function NoteForm() {
  const { note } = useLayout();
  const at = usePlayhead((time) => Math.floor(time / 100) * 100);
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const failure = await note(text.trim());
    setBusy(false);
    setError(failure);
    if (!failure) setText('');
  };
  return (
    <form
      className="lo-note"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label>
        <span>{STRINGS.add(at)}</span>
        <input value={text} maxLength={140} placeholder={STRINGS.placeholder} onChange={(event) => setText(event.target.value)} />
      </label>
      <button type="submit" className="lo-button" data-primary disabled={!text.trim() || busy}>
        <AnimatedIcon name="pencil" size={14} />
        {STRINGS.save}
      </button>
      {error ? (
        <p className="lo-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

/** The first row of a preview that keeps the current moment in view: the one before it, it, and the one after. */
function previewStart(reached: number, total: number) {
  return Math.max(0, Math.min(reached - 2, total - PREVIEW_ROWS));
}

/**
 * The moments in order. With `preview` it shows three rows that follow the playhead, always three so playback never
 * moves the page, and "See all" opens the rest.
 */
export function TimelineSlot({ id, moments, preview = false }: { id: string; moments: Moment[]; preview?: boolean }) {
  const { seek, editable } = useLayout();
  const [all, setAll] = useState(false);
  const list = useId();
  // why: the count of reached moments changes a handful of times per recording, so rows re-render only then.
  const reached = usePlayhead((time) => moments.filter((moment) => moment.time <= time).length);
  const windowed = preview && !all && moments.length > PREVIEW_ROWS;
  const start = windowed ? previewStart(reached, moments.length) : 0;
  const count = windowed ? PREVIEW_ROWS : moments.length;
  return (
    <section className="lo-section lo-timeline">
      <header className="lo-section-head">
        <h3>{STRINGS.title}</h3>
        <SourceLabel slot="timeline" id={id} />
      </header>
      <ol id={list}>
        {moments.slice(start, start + count).map((moment, offset) => (
          <li key={moment.id} data-state={momentState(start + offset, reached)} data-tone={moment.tone}>
            <button
              type="button"
              aria-label={STRINGS.seek(moment.title, moment.time)}
              onClick={() => seek(moment.step === undefined ? { at: moment.time } : { step: moment.step, at: moment.time })}
            >
              <span className="lo-dot" aria-hidden="true" />
              <span className="lo-moment-time">{formatClock(moment.time)}</span>
              <span className="lo-moment-title">{moment.title}</span>
              {moment.by && moment.by !== 'agent' ? <span className="lo-badge">{STRINGS.by[moment.by]}</span> : null}
            </button>
          </li>
        ))}
      </ol>
      {preview ? <SeeAll total={moments.length} open={all} controls={list} onToggle={() => setAll(!all)} /> : null}
      {editable ? <NoteForm /> : null}
    </section>
  );
}
