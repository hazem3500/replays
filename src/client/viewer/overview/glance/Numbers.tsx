import { useRef } from 'react';

import { Identity } from '../../../compare/Identity.tsx';
import { type TableRows, useCellFit } from '../../../hooks/use-cell-fit.ts';
import { useElementSize } from '../../../hooks/use-element-size.ts';
import { usePlayheadProgress } from '../../../hooks/use-playhead-progress.ts';
import { type Playback, PlayerContext, usePlayhead } from '../../../player.ts';
import { formatValue } from '../compare.ts';
import { goodTone } from '../layout/series.ts';
import { charsFor, columnNames } from './column-names.ts';
import type { GlanceSide } from './content.ts';
import { type LiveCell, liveValue, type MetricCell, type MetricRow } from './metrics.ts';

const STRINGS = {
  live: 'So far',
  liveHint: 'Counted from the recording as it plays',
  final: 'Measured outside this recording',
  finalHint: 'Written by the author from other runs: the same at any moment, never counted here',
  value: 'Value',
  of: (total: string) => `of ${total}`,
  missing: 'Not recorded',
  none: 'None yet',
  from: (name: string) => `from ${name}`,
  soFar: 'so far',
  to: 'to',
};

/**
 * How a narrow column gives way, one step at a time, so a number is never clipped: 1 hides the lanes, 2 moves "of"
 * to a line of its own, 3 puts the change under its number, 4 narrows the label column, 5 lets a change break
 * between its amount and its percentage, 6 narrows the labels again, 7 lets "of" sit above its total, 8 sets
 * totals and changes a size smaller. A number itself
 * never breaks. The steps live in glance.css under `[data-fit~="n"]`.
 */
const FIT_STEPS = 8;

/** At most this many ticks on a lane: more than a lane can show apart. */
const LANE_TICKS = 80;

function laneTicks(cell: LiveCell) {
  const span = Math.max(1, cell.duration);
  const slots = new Set(cell.times.map((time) => Math.round((Math.min(span, Math.max(0, time)) / span) * LANE_TICKS)));
  return [...slots].map((slot) => (slot / LANE_TICKS) * 100);
}

/** Where on the recording this number's events are: the ones already played in full colour, the rest faint. */
function Lane({ cell }: { cell: LiveCell }) {
  const lane = useRef<HTMLSpanElement>(null);
  usePlayheadProgress(lane, cell.duration);
  const ticks = laneTicks(cell).map((left) => <i key={left} style={{ left: `${left}%` }} />);
  return (
    <span ref={lane} className="gl-lane" aria-hidden="true">
      <span className="gl-lane-all">{ticks}</span>
      <span className="gl-lane-played">{ticks}</span>
      <span className="gl-lane-now" />
    </span>
  );
}

function LiveNumber({ cell, row }: { cell: MetricCell & { live: LiveCell }; row: MetricRow }) {
  const now = usePlayhead((time) => liveValue(cell.live, time));
  // why: a latest-value number has nothing to show before its first sample, and the column must not widen when it arrives.
  const width = Math.max(
    2,
    (cell.text ?? '').length,
    formatValue(cell.live.times.length).length,
    cell.live.agg === 'count' ? 0 : STRINGS.none.length,
  );
  return (
    <span className="gl-live">
      <span
        className="gl-now"
        data-tone={goodTone(row.good, now)}
        data-empty={now === undefined ? true : undefined}
        style={{ minWidth: `${width}ch` }}
      >
        {now === undefined ? STRINGS.none : formatValue(now)}
        <span className="sr-only"> {STRINGS.soFar}</span>
      </span>
      {cell.text === undefined || cell.live.times.length === 0 ? null : <span className="gl-of">{STRINGS.of(cell.text)}</span>}
      <Lane cell={cell.live} />
      <Delta cell={cell} />
    </span>
  );
}

function Delta({ cell }: { cell: MetricCell }) {
  return cell.change && cell.change.tone !== 'same' ? (
    <span className="gl-delta" data-change={cell.change.tone}>
      {cell.change.text}
    </span>
  ) : null;
}

function Cell({
  cell,
  row,
  player,
  tile,
}: {
  cell: MetricCell | undefined;
  row: MetricRow;
  player: Playback | undefined;
  tile: number | undefined;
}) {
  if (!cell) return <td className="gl-cell" aria-hidden="true" />;
  if (cell.missing) return <td className="gl-cell gl-muted">{STRINGS.missing}</td>;
  if (cell.live && player)
    return (
      <td className="gl-cell" data-tile={tile}>
        <PlayerContext value={player}>
          <LiveNumber cell={{ ...cell, live: cell.live }} row={row} />
        </PlayerContext>
      </td>
    );
  return (
    <td className="gl-cell">
      <span className="gl-final">{cell.text}</span>
      <Delta cell={cell} />
    </td>
  );
}

/** A written result whose side names could not be tied to a recording: the author's own names, in one cell. */
function Unplaced({ row, span }: { row: MetricRow; span: number }) {
  return (
    <td className="gl-cell" colSpan={span}>
      <span className="gl-pair">
        {row.cells.map((cell, index) => (
          <span key={cell.key} className="gl-pair-side">
            {index ? <span className="gl-muted">{STRINGS.to}</span> : null}
            <span className="gl-muted">{cell.label}</span>
            <span className="gl-final">{cell.text}</span>
            <Delta cell={cell} />
          </span>
        ))}
      </span>
    </td>
  );
}

function Row({ row, sides, players }: { row: MetricRow; sides: readonly GlanceSide[]; players: ReadonlyMap<string, Playback> }) {
  const placed = row.cells.every((cell) => cell.side);
  const owner = sides.length > 1 && row.from ? sides.find((side) => side.id === row.from) : undefined;
  return (
    <tr className="gl-row" data-live={row.live || undefined} data-testid="glance-number">
      <th scope="row" className="gl-label" title={row.label}>
        <span>{row.label}</span>
        {owner ? <span className="gl-from">{STRINGS.from(owner.name)}</span> : null}
      </th>
      {placed ? (
        sides.map((side) => (
          <Cell
            key={side.id}
            cell={row.cells.find((cell) => cell.side === side.id)}
            row={row}
            player={players.get(side.id)}
            tile={side.colour}
          />
        ))
      ) : (
        <Unplaced row={row} span={sides.length} />
      )}
    </tr>
  );
}

/** Each recording's name as far as its column holds: the first column takes about a third of the table (glance.css), the rest is shared. */
function shownNames(width: number, sides: readonly GlanceSide[]) {
  return width
    ? columnNames(
        sides.map((side) => side.name),
        charsFor((width * 0.66) / sides.length),
      )
    : [];
}

function Columns({ sides, shown }: { sides: readonly GlanceSide[]; shown: readonly string[] }) {
  return sides.map((side, index) => (
    <th key={side.id} scope="col" className="gl-col">
      {sides.length > 1 && side.colour ? (
        <Identity tile={{ name: side.name, colour: side.colour }} shown={shown[index]} />
      ) : (
        <span className="sr-only">{STRINGS.value}</span>
      )}
    </th>
  ));
}

/**
 * The numbers: what is counted while the recordings play first, each recording in its own column under its name and
 * colour, then the results somebody wrote down. A counted number shows where it stands now and where it ends up.
 */
interface NumbersProps {
  rows: readonly MetricRow[];
  sides: readonly GlanceSide[];
  players: ReadonlyMap<string, Playback>;
  /** A scrolling page keeps these rows in view. */
  pinned?: boolean;
  /** Told how tall the rows are once their numbers fit their columns. */
  onRows?: (rows: TableRows) => void;
}

export function Numbers(props: NumbersProps) {
  return props.rows.length ? <NumbersTable {...props} /> : null;
}

function NumbersTable({ rows, sides, players, pinned, onRows }: NumbersProps) {
  const table = useRef<HTMLTableElement>(null);
  useCellFit(
    table,
    FIT_STEPS,
    [
      ...sides.map((side) => side.name),
      ...rows.flatMap((row) => [row.label, ...row.cells.map((cell) => `${cell.text}${cell.change?.text}`)]),
    ].join('\n'),
    onRows,
  );
  const live = rows.filter((row) => row.live);
  const final = rows.filter((row) => !row.live);
  const { width } = useElementSize(table);
  const columns = <Columns sides={sides} shown={shownNames(width, sides)} />;
  return (
    <table
      ref={table}
      className="gl-numbers"
      data-pinned={pinned ? true : undefined}
      data-sides={sides.length}
      data-testid="glance-numbers"
    >
      {live.length ? (
        <tbody>
          <tr className="gl-head">
            <th scope="col" title={STRINGS.liveHint}>
              <span className="gl-pulse" aria-hidden="true" />
              {STRINGS.live}
            </th>
            {columns}
          </tr>
          {live.map((row) => (
            <Row key={row.id} row={row} sides={sides} players={players} />
          ))}
        </tbody>
      ) : null}
      {final.length ? (
        <tbody>
          <tr className="gl-head">
            <th scope="col" title={STRINGS.finalHint}>
              {STRINGS.final}
            </th>
            {live.length ? <td colSpan={sides.length} aria-hidden="true" /> : columns}
          </tr>
          {final.map((row) => (
            <Row key={row.id} row={row} sides={sides} players={players} />
          ))}
        </tbody>
      ) : null}
    </table>
  );
}
