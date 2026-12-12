import { useRef } from 'react';

import type { BlockAction, BlockV2, SeriesSource } from '../../../../shared/overview-v2.ts';
import { formatClock, type ReplayStep } from '../../../../shared/replay.ts';
import { AnimatedIcon } from '../../../components/animated-icon.tsx';
import { type StillSource, useStill } from '../../../hooks/use-still.ts';
import { usePlayer, usePlayhead } from '../../../player.ts';
import { ChartBlock, CounterBlock, TrackBlock } from './DataBlocks.tsx';
import { fillTokens, type PlaybackInput, stepIndexAt } from './playback.ts';

export type BlockPatch = { title?: string; text?: string; label?: string };

export interface BlockContext {
  steps: readonly ReplayStep[];
  source: SeriesSource;
  still: StillSource;
  duration: number;
  editing: boolean;
  input: Omit<PlaybackInput, 'time' | 'step'>;
  count: (time: number) => number | undefined;
  edit: (patch: BlockPatch) => void;
  act: (action: BlockAction) => void;
  actionLabel: (action: BlockAction) => string;
  seekStep: (index: number) => void;
}

const STRINGS = {
  still: (at: number) => `Go to ${formatClock(at)}`,
  verdict: { pass: 'Passed', fail: 'Failed', warn: 'Check', info: 'Note' },
  compare: 'Compare here',
};

/**
 * Plain text a person can edit in place while editing; saved on blur, never parsed as markup. Outside editing, the
 * playback tokens ({step}, {time}, {count}) are filled from the playhead.
 */
function Editable({
  as: Tag = 'span',
  value,
  field,
  ctx,
  className,
}: {
  as?: 'span' | 'h3' | 'p';
  value: string;
  field: keyof BlockPatch;
  ctx: BlockContext;
  className?: string;
}) {
  const filled = usePlayhead((time) =>
    ctx.editing || !value.includes('{')
      ? value
      : fillTokens(value, { ...ctx.input, time, step: stepIndexAt(ctx.steps, time) }, ctx.steps, ctx.count(time)),
  );
  if (!ctx.editing) return <Tag className={className}>{filled}</Tag>;
  return (
    <Tag
      className={className}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck
      data-editable=""
      onBlur={(event) => {
        const next = event.currentTarget.textContent?.replaceAll(/\s+/g, ' ').trim() ?? '';
        if (next && next !== value) ctx.edit({ [field]: next });
        else event.currentTarget.textContent = value;
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    >
      {value}
    </Tag>
  );
}

function ActionButton({ action, ctx }: { action: BlockAction | undefined; ctx: BlockContext }) {
  if (!action) return null;
  return (
    <button type="button" className="bk-link" onClick={() => ctx.act(action)}>
      {ctx.actionLabel(action)}
      <AnimatedIcon name="arrow-up-right" size={12} />
    </button>
  );
}

function Still({ at, ctx, label }: { at: number; ctx: BlockContext; label?: string }) {
  const host = useRef<HTMLSpanElement>(null);
  const player = usePlayer();
  useStill(host, ctx.still, at);
  return (
    <button type="button" className="bk-still" aria-label={label ?? STRINGS.still(at)} onClick={() => player.seek(at)}>
      <span ref={host} className="bk-still-frame" />
      <time>{formatClock(at)}</time>
    </button>
  );
}

function Steps({ block, ctx }: { block: Extract<BlockV2, { type: 'steps' }>; ctx: BlockContext }) {
  const current = usePlayhead((time) => stepIndexAt(ctx.steps, time));
  const from = block.from ?? 0;
  const to = block.to ?? ctx.duration;
  const rows = ctx.steps.flatMap((step, index) => (step.at >= from && step.at <= to && !step.folded ? [{ step, index }] : []));
  return (
    <div className="bk-steps">
      {block.title ? <Editable as="h3" className="bk-kicker" value={block.title} field="title" ctx={ctx} /> : null}
      <ol>
        {rows.map(({ step, index }) => (
          <li key={`${step.at}-${index}`} data-state={index < current ? 'past' : index === current ? 'current' : 'future'}>
            <button type="button" onClick={() => ctx.seekStep(index)}>
              <span className="bk-tick" aria-hidden="true">
                <AnimatedIcon name="check" size={10} strokeWidth={3} />
              </span>
              <span className="bk-step-label">{step.label}</span>
              <time>{formatClock(step.at)}</time>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Note({ block, ctx }: { block: Extract<BlockV2, { type: 'note' }>; ctx: BlockContext }) {
  const player = usePlayer();
  return (
    <div className="bk-note">
      {block.at === undefined ? null : (
        <button type="button" className="bk-time" onClick={() => player.seek(block.at ?? 0)}>
          {formatClock(block.at)}
        </button>
      )}
      <Editable as="p" value={block.text} field="text" ctx={ctx} />
    </div>
  );
}

function framesAt(block: Extract<BlockV2, { type: 'frames' }>) {
  const count = Math.min(6, Math.max(2, block.count ?? 4));
  return Array.from({ length: count }, (_, index) => Math.round(block.from + ((block.to - block.from) * index) / (count - 1)));
}

/** One block's body by type. Text is plain text everywhere; the only things a block can do are its wired actions. */
export function BlockBody({ block, ctx }: { block: BlockV2; ctx: BlockContext }) {
  if (block.type === 'verdict' || block.type === 'callout')
    return (
      <div className={block.type === 'verdict' ? 'bk-verdict' : 'bk-callout'} data-tone={block.tone}>
        {block.type === 'verdict' ? <span className="bk-pill">{STRINGS.verdict[block.tone]}</span> : null}
        <div className="bk-text">
          <Editable as="h3" value={block.title} field="title" ctx={ctx} />
          {block.text ? <Editable as="p" value={block.text} field="text" ctx={ctx} /> : null}
          {block.type === 'callout' ? <ActionButton action={block.action} ctx={ctx} /> : null}
        </div>
      </div>
    );
  if (block.type === 'moment' || block.type === 'diff')
    return (
      <div className="bk-moment">
        <Still at={block.at} ctx={ctx} />
        <div className="bk-text">
          <Editable as="h3" value={block.title} field="title" ctx={ctx} />
          {block.text ? <Editable as="p" value={block.text} field="text" ctx={ctx} /> : null}
          <ActionButton
            action={block.type === 'diff' ? { do: 'compare', at: block.at } : (block.action ?? { do: 'seek', at: block.at })}
            ctx={ctx}
          />
        </div>
      </div>
    );
  if (block.type === 'frames')
    return (
      <div className="bk-frames">
        {block.title ? <Editable as="h3" className="bk-kicker" value={block.title} field="title" ctx={ctx} /> : null}
        <div className="bk-strip">
          {framesAt(block).map((at) => (
            <Still key={at} at={at} ctx={ctx} />
          ))}
        </div>
      </div>
    );
  if (block.type === 'steps') return <Steps block={block} ctx={ctx} />;
  if (block.type === 'note') return <Note block={block} ctx={ctx} />;
  if (block.type === 'chart') return <ChartBlock block={block} source={ctx.source} duration={ctx.duration} />;
  if (block.type === 'counter')
    return (
      <CounterBlock
        block={block}
        source={ctx.source}
        actionLabel={block.action ? ctx.actionLabel(block.action) : undefined}
        onAction={block.action ? () => ctx.act(block.action as BlockAction) : undefined}
      />
    );
  return <TrackBlock block={block} source={ctx.source} duration={ctx.duration} />;
}
