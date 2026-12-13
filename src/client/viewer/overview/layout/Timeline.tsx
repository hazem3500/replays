import { useState } from 'react';

import { AnimatedIcon } from '../../../components/animated-icon.tsx';
import { usePlayhead } from '../../../player.ts';
import { formatClock } from '../../../../shared/replay.ts';
import type { ResolvedLayout } from './defaults.ts';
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

export function TimelineSlot({ id, moments }: { id: string; moments: Moment[] }) {
  const { seek, editable } = useLayout();
  // why: the count of reached moments changes a handful of times per recording, so rows re-render only then.
  const reached = usePlayhead((time) => moments.filter((moment) => moment.time <= time).length);
  return (
    <section className="lo-section lo-timeline">
      <header className="lo-section-head">
        <h3>{STRINGS.title}</h3>
        <SourceLabel slot="timeline" id={id} />
      </header>
      <ol>
        {moments.map((moment, index) => (
          <li key={moment.id} data-state={momentState(index, reached)} data-tone={moment.tone}>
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
      {editable ? <NoteForm /> : null}
    </section>
  );
}
