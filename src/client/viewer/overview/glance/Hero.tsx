import { useRef, useSyncExternalStore } from 'react';

import { formatClock } from '../../../../shared/replay.ts';
import { Identity } from '../../../compare/Identity.tsx';
import { usePlayheads } from '../../../hooks/use-playheads.ts';
import { useRulerProgress } from '../../../hooks/use-ruler-progress.ts';
import { type Playback, usePlayer } from '../../../player.ts';
import { changeOf, formatValue } from '../compare.ts';
import type { GlanceSide } from './content.ts';
import { type Burst, burstGap, bursts, heroChange, type LanePhase, laneState } from './hero.ts';
import type { LiveCell, MetricRow } from './metrics.ts';
// oxlint-disable-next-line import/no-unassigned-import -- why: the hero's styles load with the lazy inspector chunk, not with every page.
import './hero.css';

const STRINGS = {
  pending: 'Result still to come',
  fewer: (count: string, name: string) => `${count} fewer than ${name}`,
  more: (count: string, name: string) => `${count} more than ${name}`,
  same: (name: string) => `Same as ${name}`,
  less: (percent: number) => `${percent}% less`,
  greater: (percent: number) => `${percent}% more`,
  before: (time: string) => `Lands at ${time}`,
  waiting: (time: string) => `Waiting, lands at ${time}`,
  soFar: (count: string, time: string) => `${count} so far, more at ${time}`,
  landing: 'Landing now',
  done: (count: string, time: string) => `All ${count} landed by ${time}`,
  one: (time: string) => `Landed at ${time}`,
  none: 'None in this recording',
  missing: 'Not recorded',
  unmatched: (name: string) => `No difference to show: not recorded in ${name}`,
  countedFrom: (what: string) => `Counted from ${what}`,
  burst: (name: string, count: string, time: string) => `${name}: ${count} at ${time}. Go to that moment`,
  soFarSpoken: 'so far',
};

const PHASES: readonly LanePhase[] = ['before', 'waiting', 'landing', 'done', 'none'];

interface Lane {
  side: GlanceSide;
  player: Playback;
  cell: LiveCell | undefined;
  marks: Burst[];
}

/** A moment of the recording on the clock the seek bar shows. */
const onRuler = (lane: Lane, time: number) => lane.player.sharedTime?.(time) ?? time;
const clock = (lane: Lane, time: number) => formatClock(onRuler(lane, time));

const stateKey = (lane: Lane, time: number) => {
  if (!lane.cell) return '0:none';
  const state = laneState(lane.cell, lane.marks, time);
  return `${state.count}:${state.phase}`;
};

const total = (lane: Lane) => lane.cell?.times.length ?? 0;

function changeWords(base: Lane, other: Lane) {
  const delta = heroChange(total(base), total(other));
  if (delta.delta === 0) return STRINGS.same(base.side.name);
  const amount = formatValue(Math.abs(delta.delta));
  const lead = delta.delta < 0 ? STRINGS.fewer(amount, base.side.name) : STRINGS.more(amount, base.side.name);
  // why: "100% less" after "1 fewer" says nothing the count beside it does not.
  if (delta.percent === undefined || total(other) === 0) return lead;
  return `${lead}, ${delta.delta < 0 ? STRINGS.less(delta.percent) : STRINGS.greater(delta.percent)}`;
}

const doneText = (lane: Lane, times: readonly number[]) =>
  times.length === 1 ? STRINGS.one(clock(lane, times[0] ?? 0)) : STRINGS.done(formatValue(times.length), clock(lane, times.at(-1) ?? 0));

function stateText(lane: Lane, count: number, phase: LanePhase) {
  const { cell, marks } = lane;
  if (!cell) return STRINGS.missing;
  if (phase === 'none') return STRINGS.none;
  if (phase === 'before') return cell.times.length ? STRINGS.before(clock(lane, marks[0]?.from ?? 0)) : STRINGS.none;
  if (phase === 'landing') return STRINGS.landing;
  if (phase === 'done') return doneText(lane, cell.times);
  const next = marks.find((mark) => mark.from > (cell.times[count - 1] ?? -1));
  const time = clock(lane, next?.from ?? 0);
  return count ? STRINGS.soFar(formatValue(count), time) : STRINGS.waiting(time);
}

function BurstMark({ lane, mark, reached, peak, left }: { lane: Lane; mark: Burst; reached: number; peak: number; left: number }) {
  return (
    <button
      type="button"
      className="gl-hero-burst"
      style={{ left: `${left * 100}%` }}
      data-landed={reached === mark.count || undefined}
      aria-label={STRINGS.burst(lane.side.name, formatValue(mark.count), clock(lane, mark.from))}
      onClick={() => lane.player.seek(mark.from)}
      data-testid="glance-hero-burst"
    >
      <i style={{ height: `${(reached / Math.max(1, peak)) * 100}%` }} />
    </button>
  );
}

function LaneRow({
  lane,
  state,
  span,
  peak,
  compared,
  change,
}: {
  lane: Lane;
  state: string;
  span: number;
  peak: number;
  compared: boolean;
  /** Said on the lane when more than two recordings are compared; with two the heading says it once. */
  change: string | undefined;
}) {
  const [counted = '0', named = 'none'] = state.split(':');
  const count = Number(counted);
  const phase = PHASES.find((item) => item === named) ?? 'none';
  const shared = (time: number) => Math.min(1, onRuler(lane, time) / span);
  const landedBefore = lane.marks.map((_, index) => lane.marks.slice(0, index).reduce((sum, mark) => sum + mark.count, 0));
  return (
    <li className="gl-hero-lane" data-tile={lane.side.colour} data-phase={phase} data-testid="glance-hero-lane">
      {compared && lane.side.colour ? (
        <span className="gl-hero-who">
          <Identity tile={{ name: lane.side.name, colour: lane.side.colour }} />
        </span>
      ) : null}
      <span className="gl-hero-count" data-idle={count === 0 || undefined} data-testid="glance-hero-count">
        {/* why: a new key replays the tick, so the eye catches each request as it is counted. */}
        <span key={count} className="gl-hero-digits">
          {lane.cell ? formatValue(count) : ''}
        </span>
        <span className="sr-only"> {STRINGS.soFarSpoken}</span>
      </span>
      <span className="gl-hero-track">
        {lane.cell?.from ? (
          <span className="gl-hero-before" style={{ width: `${shared(lane.cell.from) * 100}%` }} aria-hidden="true" />
        ) : null}
        {lane.marks.map((mark, index) => (
          <BurstMark
            key={mark.from}
            lane={lane}
            mark={mark}
            reached={Math.min(mark.count, Math.max(0, count - (landedBefore[index] ?? 0)))}
            peak={peak}
            left={shared(mark.from)}
          />
        ))}
      </span>
      <span className="gl-hero-state">{phase === 'done' && change ? change : stateText(lane, count, phase)}</span>
    </li>
  );
}

function lanesOf(row: MetricRow, sides: readonly GlanceSide[], players: ReadonlyMap<string, Playback>, span: number) {
  const placed = sides.flatMap((side) => {
    const player = players.get(side.id);
    return player ? [{ side, player, cell: row.cells.find((cell) => cell.side === side.id)?.live }] : [];
  });
  const lanes: Lane[] = placed.map((lane) => ({ ...lane, marks: lane.cell ? bursts(lane.cell.times, burstGap(span)) : [] }));
  const peak = Math.max(1, ...lanes.flatMap((lane) => lane.marks.map((mark) => mark.count)));
  return { lanes, peak };
}

/** With two recordings the heading says the difference once; with more, each lane says its own. */
function resultOf(lanes: readonly Lane[], row: MetricRow) {
  const base = lanes.find((lane) => lane.side.baseline) ?? lanes[0];
  const pair = lanes.length === 2 ? lanes.find((lane) => lane !== base) : undefined;
  if (!base || !pair) return { base, words: '', tone: undefined };
  // why: a recording that never reached the counted part has no count; calling that zero would invent a result.
  const absent = [base, pair].find((lane) => !lane.cell);
  if (absent) return { base, words: STRINGS.unmatched(absent.side.name), tone: undefined };
  return { base, words: changeWords(base, pair), tone: changeOf(total(base), total(pair), row.better) };
}

const laneChange = (lanes: readonly Lane[], base: Lane | undefined, lane: Lane) =>
  lanes.length > 2 && base?.cell && lane !== base && lane.cell ? changeWords(base, lane) : undefined;

/**
 * The number the verdict is about, watched instead of read: every recording on one time axis, a mark where its
 * requests land, and a count that climbs only as the playhead reaches rows really in the recording. Until every
 * recording has played its part the heading says the result is still to come; after, it says the difference in words.
 * invariant: nothing here is animated toward a written total; a mark fills by the rows behind the playhead.
 */
export function Hero({ row, sides, players }: { row: MetricRow; sides: readonly GlanceSide[]; players: ReadonlyMap<string, Playback> }) {
  const box = useRef<HTMLElement>(null);
  const ruler = usePlayer();
  // why: the seek bar draws this same length, so the hero's playhead and marks sit under the same moments as its knob.
  const span = Math.max(
    1,
    useSyncExternalStore(ruler.subscribeState, () => ruler.duration),
  );
  const { lanes, peak } = lanesOf(row, sides, players, span);
  useRulerProgress(box, ruler, span);
  const states = usePlayheads(
    lanes.map((lane) => lane.player),
    (times) => lanes.map((lane, index) => stateKey(lane, times[index] ?? 0)).join('|'),
  ).split('|');
  const compared = lanes.length > 1;
  const settled = states.every((state) => state.endsWith(':done') || state.endsWith(':none'));
  const result = resultOf(lanes, row);
  const started = lanes.find((lane) => lane.cell?.from !== undefined);
  return (
    <section ref={box} className="gl-hero" aria-label={row.label} data-testid="glance-hero">
      <h3 className="gl-hero-head">
        <span className="gl-hero-label">{row.label}</span>
        {compared ? (
          <span className="gl-hero-result" data-change={settled ? result.tone : undefined} data-testid="glance-hero-result">
            {settled ? result.words : STRINGS.pending}
          </span>
        ) : null}
      </h3>
      <ol className="gl-hero-lanes" data-compared={compared || undefined}>
        {lanes.map((lane, index) => (
          <LaneRow
            key={lane.side.id}
            lane={lane}
            state={states[index] ?? '0:none'}
            span={span}
            peak={peak}
            compared={compared}
            change={laneChange(lanes, result.base, lane)}
          />
        ))}
      </ol>
      {started ? (
        <p className="gl-hero-caption">
          {STRINGS.countedFrom(started.cell?.fromTitle ? `“${started.cell.fromTitle}”` : clock(started, started.cell?.from ?? 0))}
        </p>
      ) : null}
    </section>
  );
}
