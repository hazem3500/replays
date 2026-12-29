import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { formatClock } from '../../../../shared/replay.ts';
import { currentTab } from '../../../../shared/views.ts';
import { usePlayheads } from '../../../hooks/use-playheads.ts';
import type { Playback } from '../../../player.ts';
import { useApplyFilters } from '../../carried-filters.ts';
import { isInspectorTab, useViewer } from '../../context.ts';
import { guideFilters } from '../guide-step.ts';
import type { GlanceSide } from './content.ts';
import { windowStart } from './fit.ts';
import { collapsedTime, memberFor, stepProgress, type StepRow } from './steps.ts';

const TAB_NAMES: Readonly<Record<string, string>> = {
  network: 'Network',
  console: 'Console',
  performance: 'Performance',
  context: 'Overview',
};

const STRINGS = {
  title: 'Where to look',
  range: (from: number, to: number, total: number) => `${from} to ${to} of ${total}`,
  all: 'All steps',
  onlyIn: (name: string) => `Only in ${name}`,
  notIn: (names: string) => `Not in ${names}`,
  fromOne: (name: string) => `from ${name}`,
  opens: (tab: string) => `opens ${tab}`,
  at: (name: string, time: string) => `${name} at ${time}`,
  replays: (count: number) => `${count} replays`,
};

/** Which recordings a row is missing from, in words; nothing when every recording has it. */
function partial(row: StepRow, sides: readonly GlanceSide[]) {
  if (sides.length < 2 || row.members.length === sides.length) return;
  const have = sides.filter((side) => memberFor(row, side.id));
  if (have.length === 1 && have[0]) return STRINGS.onlyIn(have[0].name);
  return STRINGS.notIn(
    sides
      .filter((side) => !memberFor(row, side.id))
      .map((side) => side.name)
      .join(', '),
  );
}

function spoken(row: StepRow, sides: readonly GlanceSide[], where: string | undefined, only: string | undefined) {
  const times = sides.flatMap((side) => {
    const at = memberFor(row, side.id)?.at;
    return at === undefined ? [] : [sides.length > 1 ? STRINGS.at(side.name, formatClock(at)) : formatClock(at)];
  });
  return [row.title, row.detail, ...times, only, where ? STRINGS.opens(where) : undefined].filter(Boolean).join(', ');
}

/** Playback's place in the list as one value a playhead subscription can compare: the current row, then a mark per row reached. */
function progressKey(rows: readonly StepRow[], entries: ReadonlyArray<{ side: GlanceSide; player: Playback }>, times: readonly number[]) {
  const clocks = new Map(
    entries.map(({ side, player }, index) => [
      side.id,
      { now: player.sharedNow?.() ?? times[index] ?? -1, shared: player.sharedTime ?? identity },
    ]),
  );
  const { current, reached } = stepProgress(rows, clocks);
  return `${current}:${reached.map((done) => (done ? 1 : 0)).join('')}`;
}

const identity = (time: number) => time;

/** Recordings the row's own-time strip has room for, from the widths glance.css gives each size; more collapses to one time. */
const STRIP_SIZES = [1, 2, 4, 6, 9, 12];
const stripSize = (count: number) => STRIP_SIZES.find((size) => count <= size) ?? 'many';

function CollapsedTime({ row, sides }: { row: StepRow; sides: readonly GlanceSide[] }) {
  const one = collapsedTime(row, sides);
  if (!one) return <span className="gl-time-one" />;
  const all = sides.flatMap((side) => {
    const at = memberFor(row, side.id)?.at;
    return at === undefined ? [] : [STRINGS.at(side.name, formatClock(at))];
  });
  return (
    <span className="gl-time-one">
      <time data-tile={one.side.colour}>{formatClock(one.at)}</time>
      {one.differs ? (
        <span className="gl-chip" title={all.join('\n')}>
          {STRINGS.replays(one.count)}
        </span>
      ) : null}
    </span>
  );
}

function placeOf(index: number, current: number, marks: string) {
  if (index === current) return 0;
  return marks[index] === '1' ? -1 : 1;
}

function StepItem({
  row,
  sides,
  owner,
  detailed,
  place,
  onGo,
}: {
  row: StepRow;
  sides: readonly GlanceSide[];
  owner: GlanceSide | undefined;
  detailed: boolean | undefined;
  /** Where the row sits against the playhead: behind it (-1), the one being played (0) or still ahead (1). */
  place: number;
  onGo: (row: StepRow) => void;
}) {
  const where = row.tab ? TAB_NAMES[row.tab] : undefined;
  const only = owner ? undefined : partial(row, sides);
  return (
    <li data-current={place === 0 || undefined} data-ahead={place > 0 || undefined} data-tone={row.tone}>
      <button
        type="button"
        aria-label={spoken(row, sides, where, only)}
        aria-current={place === 0 ? 'step' : undefined}
        onClick={() => onGo(row)}
      >
        <span className="gl-times">
          {sides.map((side) => {
            const at = memberFor(row, side.id)?.at;
            return (
              <time key={side.id} data-tile={side.colour} data-absent={at === undefined || undefined}>
                {at === undefined ? '' : formatClock(at)}
              </time>
            );
          })}
        </span>
        <CollapsedTime row={row} sides={sides} />
        <span className="gl-step-body">
          <span className="gl-step-title">{row.title}</span>
          {detailed && row.detail ? <span className="gl-step-detail">{row.detail}</span> : null}
        </span>
        {only ? <span className="gl-only">{only}</span> : null}
        {where ? <span className="gl-where">{where}</span> : null}
        <AnimatedIcon name="arrow-up-right" size={14} className="gl-go" />
      </button>
    </li>
  );
}

/**
 * The one list of places to look. A row every recording has shows each one's own time under its colour; a row only
 * some have says which. Picking a row sets its filter, moves the recordings to that moment and opens its tab.
 */
export function Steps({
  rows,
  sides,
  players,
  limit,
  owner,
  detailed,
  onAll,
}: {
  rows: readonly StepRow[];
  sides: readonly GlanceSide[];
  players: ReadonlyMap<string, Playback>;
  /** How many rows fit; absent shows them all. */
  limit?: number | undefined;
  /** The one recording whose author wrote every step, named once in the heading instead of on each row. */
  owner?: GlanceSide | undefined;
  /** Each row's second line is shown (the details); the panel keeps to one line a row. */
  detailed?: boolean;
  onAll?: (() => void) | undefined;
}) {
  const { setTab, goToStep } = useViewer();
  const applyFilters = useApplyFilters();
  const playing = sides.flatMap((side) => {
    const player = players.get(side.id);
    return player ? [{ side, player }] : [];
  });
  const [at = '-1', marks = ''] = usePlayheads(
    playing.map((entry) => entry.player),
    (times) => progressKey(rows, playing, times),
  ).split(':');
  const current = Number(at);
  if (!rows.length) return null;
  const size = Math.min(rows.length, limit ?? rows.length);
  const start = windowStart(rows.length, size, current);
  const shown = rows.slice(start, start + size);
  const go = (row: StepRow) => {
    applyFilters(
      guideFilters({
        title: row.title,
        ...(row.tab ? { tab: row.tab } : {}),
        ...(row.filter ? { filter: row.filter } : {}),
      }),
    );
    const focused = sides.find((side) => side.focused);
    const own = focused ? memberFor(row, focused.id) : undefined;
    const timed = own?.at === undefined ? row.members.find((member) => member.at !== undefined) : own;
    // why: only the focused recording's steps are the viewer's steps; any other recording seeks by its own time.
    if (own?.step !== undefined) goToStep(own.step);
    else if (timed?.at !== undefined) players.get(timed.side)?.seek(timed.at);
    const tab = row.tab && currentTab(row.tab);
    if (isInspectorTab(tab)) setTab(tab);
  };
  return (
    <section className="gl-steps" aria-label={STRINGS.title} data-testid="glance-steps">
      <h3 className="gl-head">
        <span>{STRINGS.title}</span>
        {owner ? <span className="gl-muted">{STRINGS.fromOne(owner.name)}</span> : null}
        {size < rows.length ? (
          <>
            <span className="gl-muted gl-range">{STRINGS.range(start + 1, start + size, rows.length)}</span>
            <button type="button" className="gl-link" onClick={onAll}>
              {STRINGS.all}
            </button>
          </>
        ) : null}
      </h3>
      <ol className="gl-step-list" data-detailed={detailed ? true : undefined} data-strip={stripSize(sides.length)}>
        {shown.map((row, offset) => (
          <StepItem
            key={row.id}
            row={row}
            sides={sides}
            owner={owner}
            detailed={detailed}
            place={placeOf(start + offset, current, marks)}
            onGo={go}
          />
        ))}
      </ol>
    </section>
  );
}
