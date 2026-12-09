import { StateView } from '@/components/ui/state-view.tsx';

import type { PanelScalar } from '../../../shared/panels.ts';
import type { ReplayPanel, ReplayPanelEvent } from '../../../shared/replay.ts';
import { formatClock } from '../../../shared/replay.ts';
import { usePlayer, usePlayhead } from '../../player.ts';
import { currentEventIndex, panelStateIndex, reachablePanelStates } from './model.ts';
// oxlint-disable-next-line import/no-unassigned-import -- why: the panel's styles load with the lazy inspector chunk, not with every page.
import './app-panel.css';

const STRINGS = {
  missingTitle: 'Not captured in this replay',
  missing: (title: string) => `This recording has no ${title} panel. The app did not report it while this replay was recorded.`,
  events: 'Events',
  dropped: (count: number) => `${count} earlier ${count === 1 ? 'event was' : 'events were'} dropped to keep the panel small.`,
  seek: (at: number) => `Seek to ${formatClock(at)}`,
  none: 'No events were reported.',
  empty: 'This panel has nothing to show yet.',
  notCapturedCell: 'not captured',
  notObservedYet: 'Not observed yet',
  notObservedHere: 'Not observed at this point',
  observedAt: (at: number) => `The app first reported this panel at ${formatClock(at)}.`,
  stateAt: (at: number, position: number, count: number) => `Showing the state at ${formatClock(at)}, ${position} of ${count}.`,
  noStateYet: 'No state was reported by this point.',
  emptyState: 'The app reported an empty state here.',
};

const cell = (value: PanelScalar) =>
  value === null ? (
    <span className="ap-null" data-testid="panel-cell-not-captured">
      {STRINGS.notCapturedCell}
    </span>
  ) : (
    String(value)
  );
const dataText = (data: ReplayPanelEvent['data']) =>
  data
    ? Object.entries(data)
        .map(([key, value]) => `${key} ${value === null ? STRINGS.notCapturedCell : String(value)}`)
        .join('  ')
    : '';

/** A panel the other recording has and this one lacks. */
export function PanelNotCaptured({ title }: { title: string }) {
  return (
    <StateView kind="not-captured" layout="panel" title={STRINGS.missingTitle} cause={STRINGS.missing(title)} testId="panel-not-captured" />
  );
}

function Events({
  events,
  dropped,
  observedFrom,
}: {
  events: readonly ReplayPanelEvent[];
  dropped: number | undefined;
  observedFrom: number;
}) {
  const player = usePlayer();
  const current = usePlayhead((time) => currentEventIndex(events, time));
  return (
    <section className="ap-section" aria-label={STRINGS.events}>
      <h3>{STRINGS.events}</h3>
      {dropped ? <p className="ap-note">{STRINGS.dropped(dropped)}</p> : null}
      {events.length ? (
        <ol className="ap-events">
          {observedFrom > 0 ? (
            <li className="ap-divider" data-current={current < 0 || undefined} data-testid="panel-not-observed-yet">
              <span>{STRINGS.notObservedYet}</span>
              <time>{formatClock(observedFrom)}</time>
            </li>
          ) : null}
          {events.map((event, index) => (
            <li
              // oxlint-disable-next-line react/no-array-index-key -- why: events can share a millisecond; position is the identity.
              key={index}
              className="ap-event"
              data-level={event.level}
              data-current={index === current || undefined}
              data-future={index > current || undefined}
            >
              <button type="button" title={STRINGS.seek(event.at)} onClick={() => player.seek(event.at)}>
                <time className="ap-time">{formatClock(event.at)}</time>
                <span className="ap-label">{event.label}</span>
                {event.kind ? <span className="ap-kind">{event.kind}</span> : null}
                {event.data ? <span className="ap-data">{dataText(event.data)}</span> : null}
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="ap-note">{STRINGS.none}</p>
      )}
    </section>
  );
}

function Chips({ chips }: { chips: NonNullable<ReplayPanel['chips']> }) {
  return (
    <ul className="ap-chips">
      {chips.map((chip, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- why: two chips can share a label; position is the identity.
        <li key={index} className="ap-chip" data-state={chip.state}>
          <span className="ap-chip-label">{chip.label}</span>
          <span className="ap-chip-state">{chip.state}</span>
        </li>
      ))}
    </ul>
  );
}

function SummaryTable({ summary }: { summary: NonNullable<ReplayPanel['summary']> }) {
  return (
    <table className="ap-table">
      <thead>
        <tr>
          {summary.columns.map((column, columnIndex) => (
            // oxlint-disable-next-line react/no-array-index-key -- why: two columns can share a name; position is the identity.
            <th key={columnIndex} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {summary.rows.map((row, rowIndex) => (
          // oxlint-disable-next-line react/no-array-index-key -- why: rows have no id; position is the identity.
          <tr key={rowIndex} data-status={summary.status?.[rowIndex]}>
            {row.map((value, columnIndex) => (
              // oxlint-disable-next-line react/no-array-index-key -- why: a cell is its column's position.
              <td key={columnIndex}>{cell(value)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function State({ chips, summary }: { chips: ReplayPanel['chips'] | undefined; summary: ReplayPanel['summary'] | undefined }) {
  if (!chips?.length && !summary) return <p className="ap-note">{STRINGS.emptyState}</p>;
  return (
    <>
      {chips?.length ? <Chips chips={chips} /> : null}
      {summary ? <SummaryTable summary={summary} /> : null}
    </>
  );
}

/** The state at the playhead; with snapshots, a line says which moment it is from, so a changing table never reads as live. */
function StateAtPlayhead({ panel, index }: { panel: ReplayPanel; index: number }) {
  const snapshots = panel.snapshots ?? [];
  const hasOwnState = Boolean(panel.chips?.length) || panel.summary !== undefined;
  const snapshot = index >= 0 ? snapshots[index] : undefined;
  if (!snapshot && !hasOwnState) return <p className="ap-note">{STRINGS.noStateYet}</p>;
  const state = snapshot ?? panel;
  const reachable = reachablePanelStates(panel);
  return (
    <>
      {snapshots.length ? (
        <p className="ap-note" data-testid="panel-state-at">
          {STRINGS.stateAt(snapshot?.at ?? panel.observedFrom, reachable.indexOf(index) + 1, reachable.length)}
        </p>
      ) : null}
      <State chips={state.chips} summary={state.summary} />
    </>
  );
}

/** One app panel as text: its chips, its summary table and its events, the latest one at the playhead highlighted. */
export function AppPanel({ panel }: { panel: ReplayPanel }) {
  const { summary, chips, events } = panel;
  const sorted = events?.toSorted((a, b) => a.at - b.at) ?? [];
  const stateIndex = usePlayhead((time) => panelStateIndex(panel, time));
  const observed = stateIndex !== undefined;
  const hasState = Boolean(chips?.length) || summary !== undefined || Boolean(panel.snapshots?.length);
  const hasEvents = sorted.length > 0 || Boolean(panel.dropped);
  return (
    <div className="ap" data-testid={`app-panel-${panel.id}`}>
      {!observed && hasState ? (
        <p className="ap-note" data-testid="panel-not-observed-here">
          {STRINGS.notObservedHere}. {STRINGS.observedAt(panel.observedFrom)}
        </p>
      ) : null}
      {observed && hasState ? <StateAtPlayhead panel={panel} index={stateIndex} /> : null}
      {hasEvents ? <Events events={sorted} dropped={panel.dropped} observedFrom={panel.observedFrom} /> : null}
      {!hasState && !hasEvents ? <p className="ap-note">{STRINGS.empty}</p> : null}
    </div>
  );
}

/** The panel for `id` in one recording: its content, or "Not captured in this replay" when that recording lacks it. */
export function PanelForRecording({ panel, title }: { panel: ReplayPanel | undefined; title: string }) {
  return panel ? <AppPanel panel={panel} /> : <PanelNotCaptured title={title} />;
}
