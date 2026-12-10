import { type KeyboardEvent, useState } from 'react';

import { defaultOverview } from '../../../../shared/overview-default.ts';
import type { BlockSide, BlockV2, OverviewSpecV2, SeriesSource } from '../../../../shared/overview-v2.ts';
import { formatClock, type ReplayBundle } from '../../../../shared/replay.ts';
import { AnimatedIcon } from '../../../components/animated-icon.tsx';
import { useOverviewDoc } from '../../../hooks/use-overview-doc.ts';
import { usePlayer, usePlayerState, usePlayhead } from '../../../player.ts';
import { useViewer } from '../../context.ts';
import { useBlockAction } from './actions.ts';
import { type BlockContext, BlockBody, type BlockPatch } from './Block.tsx';
import { firstCount, isShown, liveState, stepIndexAt } from './playback.ts';
// oxlint-disable-next-line import/no-unassigned-import -- why: block styles load with the lazy inspector chunk.
import './blocks.css';

const STRINGS = {
  label: 'Overview',
  origin: { human: 'Edited here', agent: 'Posted by an agent', run: 'From the run', default: 'Default from session facts' },
  edit: 'Edit',
  done: 'Done',
  insert: (at: number) => `+ at ${formatClock(at)}`,
  insertLabel: (at: number) => `Add a note at ${formatClock(at)}`,
  note: (at: number) => `Note at ${formatClock(at)}`,
  edited: 'Edited',
  move: 'Drag, or Alt with an arrow key, to move',
  pin: 'Pin',
  unpin: 'Unpin',
  hide: 'Hide',
  show: 'Show',
  remove: 'Remove',
  pinned: 'Pinned',
  pinnedHint: 'Pinned: an agent re-run keeps this block as it is',
};

type Origin = keyof typeof STRINGS.origin;

function move(blocks: readonly BlockV2[], id: string, to: number) {
  const from = blocks.findIndex((block) => block.id === id);
  if (from === -1 || to < 0 || to >= blocks.length || from === to) return undefined;
  const next = [...blocks];
  const [moved] = next.splice(from, 1);
  if (moved) next.splice(to, 0, moved);
  return next;
}

function noteId(blocks: readonly BlockV2[], at: number) {
  const base = `note-${Math.round(at)}`;
  let id = base;
  for (let n = 2; blocks.some((block) => block.id === id); n += 1) id = `${base}-${n}`;
  return id;
}

function Shell({
  block,
  ctx,
  index,
  dragging,
  onChange,
  onMove,
  onDrag,
}: {
  block: BlockV2;
  ctx: BlockContext;
  index: number;
  dragging: string | undefined;
  onChange: (next: BlockV2 | undefined) => void;
  onMove: (to: number) => void;
  onDrag: (id: string | undefined) => void;
}) {
  const shown = usePlayhead((time) => isShown(block, { ...ctx.input, time, step: stepIndexAt(ctx.steps, time) }, ctx.steps, ctx.editing));
  const live = usePlayhead((time) => liveState(block, { ...ctx.input, time, step: stepIndexAt(ctx.steps, time) }, ctx.steps));
  if (!shown) return null;
  const human = block.by === 'human';
  const keyMove = (event: KeyboardEvent) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    onMove(index + (event.key === 'ArrowUp' ? -1 : 1));
  };
  return (
    <li
      className="bk-block"
      data-type={block.type}
      data-live={live}
      data-hidden={block.hidden || undefined}
      data-dragging={dragging === block.id || undefined}
      onDragOver={(event) => {
        if (dragging) event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        if (dragging) onMove(index);
        onDrag(undefined);
      }}
    >
      <span className="bk-gutter" aria-hidden="true">
        <span className="bk-mark">
          <AnimatedIcon name="check" size={10} strokeWidth={3} />
        </span>
      </span>
      <div className="bk-content">
        <BlockBody block={block} ctx={{ ...ctx, edit: (patch) => onChange({ ...block, ...patch } as BlockV2) }} />
        {human || block.pinned ? (
          <span className="bk-meta" title={block.pinned ? STRINGS.pinnedHint : undefined}>
            {human ? <span className="bk-chip">{STRINGS.edited}</span> : null}
            {block.pinned ? (
              <span className="bk-chip" data-kind="pin">
                {STRINGS.pinned}
              </span>
            ) : null}
          </span>
        ) : null}
      </div>
      {ctx.editing ? (
        <div className="bk-tools">
          <button
            type="button"
            className="bk-handle"
            draggable
            aria-label={STRINGS.move}
            title={STRINGS.move}
            onKeyDown={keyMove}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', block.id);
              onDrag(block.id);
            }}
            onDragEnd={() => onDrag(undefined)}
          >
            <AnimatedIcon name="arrow-down-up" size={14} />
          </button>
          <button type="button" aria-pressed={block.pinned === true} onClick={() => onChange({ ...block, pinned: !block.pinned })}>
            {block.pinned ? STRINGS.unpin : STRINGS.pin}
          </button>
          <button type="button" aria-pressed={block.hidden === true} onClick={() => onChange({ ...block, hidden: !block.hidden })}>
            {block.hidden ? STRINGS.show : STRINGS.hide}
          </button>
          <button type="button" onClick={() => onChange(undefined)}>
            {STRINGS.remove}
          </button>
        </div>
      ) : null}
    </li>
  );
}

/**
 * The editable-blocks Overview. Its blocks come from, in order: the saved doc (`overview.json`, edited here or posted by
 * an agent), the run's own v2 spec, or a default built from the session's facts. Saving always writes the whole list as
 * a human edit with the revision it started from; edited blocks are marked and pinned so an agent re-run keeps them.
 */
export function BlocksPanel({
  bundle,
  source,
  spec,
  focused,
  side,
}: {
  bundle: ReplayBundle;
  source: SeriesSource;
  spec?: OverviewSpecV2 | undefined;
  focused: boolean;
  side?: BlockSide | undefined;
}) {
  const player = usePlayer();
  const playing = usePlayerState() === 'playing';
  const { steps, goToStep } = useViewer();
  const { doc, save } = useOverviewDoc(bundle.meta.id);
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState<string>();
  const origin: Origin = doc ? (doc.blocks.some((block) => block.by === 'human') ? 'human' : 'agent') : spec ? 'run' : 'default';
  const blocks = doc?.blocks ?? spec?.blocks ?? defaultOverview({ ...source, duration: player.duration }).blocks;
  const playhead = usePlayhead((time) => Math.round(time / 100) * 100);
  const commit = (next: BlockV2[]) => void save(next);
  const change = (id: string, next: BlockV2 | undefined) =>
    commit(
      next
        ? blocks.map((block) => (block.id === id ? { ...next, by: 'human', pinned: next.pinned ?? true } : block))
        : blocks.filter((block) => block.id !== id),
    );
  const addNote = (at: number) => {
    const note: BlockV2 = {
      id: noteId(blocks, at),
      type: 'note',
      at: Math.round(at),
      text: STRINGS.note(at),
      by: 'human',
      pinned: true,
      live: 'current',
    };
    const after = blocks.findIndex((block) => 'at' in block && typeof block.at === 'number' && block.at > at);
    commit(after === -1 ? [...blocks, note] : blocks.toSpliced(after, 0, note));
    setEditing(true);
  };
  const action = useBlockAction({ focused, onNote: addNote });
  const ctx: BlockContext = {
    steps,
    source,
    still: bundle,
    duration: player.duration,
    editing,
    input: { duration: player.duration, playing, side },
    count: (time) => firstCount(blocks, source, time),
    edit: () => undefined,
    act: action.run,
    actionLabel: action.label,
    seekStep: (index) => (focused ? goToStep(index) : player.seek(steps[index]?.at ?? 0)),
  };
  return (
    <div className="ov bk" aria-label={STRINGS.label} data-testid="overview-panel" data-editing={editing || undefined}>
      <div className="bk-bar">
        <span className="bk-origin">{STRINGS.origin[origin]}</span>
        <button type="button" className="bk-insert" aria-label={STRINGS.insertLabel(playhead)} onClick={() => addNote(player.getTime())}>
          {STRINGS.insert(playhead)}
        </button>
        <button type="button" className="bk-toggle" aria-pressed={editing} onClick={() => setEditing(!editing)}>
          <AnimatedIcon name={editing ? 'check' : 'pencil'} size={13} />
          {editing ? STRINGS.done : STRINGS.edit}
        </button>
      </div>
      <ol className="bk-list">
        {blocks.map((block, index) => (
          <Shell
            key={block.id}
            block={block}
            ctx={ctx}
            index={index}
            dragging={dragging}
            onDrag={setDragging}
            onChange={(next) => change(block.id, next)}
            onMove={(to) => {
              const next = move(blocks, dragging ?? block.id, to);
              if (next) commit(next);
            }}
          />
        ))}
      </ol>
    </div>
  );
}
