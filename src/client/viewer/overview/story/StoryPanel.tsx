import { MessageSquarePlusIcon, PencilIcon } from 'lucide-react';
import { type RefObject, useRef, useState } from 'react';

import type { ReplayBundle } from '../../../../shared/replay.ts';
import { parseStory, type StoryDoc, type StoryNode, StorySyntaxError, type StoryTarget } from '../../../../shared/story.ts';
import { editingEnabled } from '../../../config.ts';
import { useKeepInView } from '../../../hooks/use-keep-in-view.ts';
import { usePlayer, usePlayerState, usePlayhead } from '../../../player.ts';
import { useApplyFilters } from '../../carried-filters.ts';
import { useViewer } from '../../context.ts';
import type { Seek } from '../Guide.tsx';
import { guideFilters } from '../guide-step.ts';
import type { OverviewData } from '../resolve.ts';
import { type StoryScope, StoryContext, targetTime } from './context.ts';
import { Inline } from './Inline.tsx';
import { Leaf, Moment, NoteLine, When } from './Moment.tsx';
import { NoteBox, StoryEditor } from './StoryEditor.tsx';
// oxlint-disable-next-line import/no-unassigned-import -- why: the story's styles load with the lazy inspector chunk.
import './story.css';

type Moments = Extract<StoryNode, { type: 'moment' }>[];
type Counters = Extract<StoryNode, { type: 'counter' }>[];
type Group =
  | { kind: 'moments'; id: string; items: Moments }
  | { kind: 'counters'; id: string; items: Counters }
  | { kind: 'node'; id: string; node: StoryNode };

const RESULT_NAMES = { pass: 'Pass', fail: 'Fail', partial: 'Partial', info: 'Summary' } as const;

/** Consecutive moments share one list, so the lyrics read as one timeline; consecutive counters share one row. */
function groupNodes(nodes: readonly StoryNode[]): Group[] {
  const groups: Group[] = [];
  for (const node of nodes) {
    const last = groups.at(-1);
    if (node.type === 'moment' && last?.kind === 'moments') last.items.push(node);
    else if (node.type === 'moment') groups.push({ kind: 'moments', id: node.id, items: [node] });
    else if (node.type === 'counter' && last?.kind === 'counters') last.items.push(node);
    else if (node.type === 'counter') groups.push({ kind: 'counters', id: node.id, items: [node] });
    else groups.push({ kind: 'node', id: node.id, node });
  }
  return groups;
}

function parsed(source: string): { doc: StoryDoc } | { error: StorySyntaxError } {
  try {
    return { doc: parseStory(source) };
  } catch (error) {
    if (error instanceof StorySyntaxError) return { error };
    throw error;
  }
}

function Lyrics({
  items,
  scope,
  follow,
  scroller,
}: {
  items: Moments;
  scope: StoryScope;
  follow: boolean;
  scroller: RefObject<HTMLElement | null>;
}) {
  const times = items.map((moment) => targetTime(moment.target, scope.steps) ?? 0);
  const current = usePlayhead((time) => times.findLastIndex((at) => at <= time));
  const { status } = usePlayerState();
  // why: following only while playing keeps a paused reader (and the verdict above) where they scrolled.
  useKeepInView(scroller, follow && status === 'playing' ? current : 0);
  return (
    <ol className="st-lyrics" data-follow={follow || undefined}>
      {items.map((moment, index) => (
        <Moment key={moment.id} block={moment} state={index < current ? 'past' : index === current ? 'current' : 'future'} />
      ))}
    </ol>
  );
}

const DATA = new Set<StoryNode['type']>(['counter', 'chart', 'track']);

function renderGroup(group: Group, scope: StoryScope, follow: boolean, scroller: RefObject<HTMLElement | null>) {
  if (group.kind === 'moments') return <Lyrics key={group.id} items={group.items} scope={scope} follow={follow} scroller={scroller} />;
  if (group.kind === 'counters')
    return (
      <div key={group.id} className="st-counters">
        {group.items.map((counter) => (
          <Leaf key={counter.id} block={counter} />
        ))}
      </div>
    );
  const { node } = group;
  if (node.type === 'when') return <When key={node.id} block={node} />;
  if (node.type === 'note') return <NoteLine key={node.id} block={node} />;
  if (node.type === 'moment') return null;
  return <Leaf key={node.id} block={node} />;
}

/**
 * The story in two columns when the panel is wide: the timeline on the left, its counters, charts and tracks in a
 * column that stays in view on the right. On a narrow panel both columns dissolve and `order` restores the author's.
 */
export function StoryBody({ doc, scope, scroller }: { doc: StoryDoc; scope: StoryScope; scroller: RefObject<HTMLElement | null> }) {
  const groups = groupNodes(doc.nodes).map((group, index) => ({
    group,
    index,
    data: group.kind === 'counters' || (group.kind === 'node' && DATA.has(group.node.type)),
  }));
  const place = (entry: (typeof groups)[number]) => (
    <div key={entry.group.id} className="st-slot" style={{ order: entry.index + 1 }}>
      {renderGroup(entry.group, scope, doc.follow === 'lyrics', scroller)}
    </div>
  );
  return (
    <StoryContext value={scope}>
      <div className="st-body">
        <div className="st-flow">
          {doc.verdict ? (
            <section className="ov-verdict st-verdict" data-tone={doc.verdict.result} data-testid="overview-verdict">
              <span className="ov-verdict-pill">{RESULT_NAMES[doc.verdict.result]}</span>
              <div className="ov-verdict-body">
                <h2>
                  <Inline parts={doc.verdict.text} />
                </h2>
              </div>
            </section>
          ) : null}
          {groups.filter((entry) => !entry.data).map(place)}
        </div>
        {groups.some((entry) => entry.data) ? (
          <aside className="st-aside" aria-label="Live data">
            {groups.filter((entry) => entry.data).map(place)}
          </aside>
        ) : null}
      </div>
    </StoryContext>
  );
}

export function StoryError({ error }: { error: StorySyntaxError }) {
  return (
    <section className="st-error" role="alert" data-testid="story-error">
      <strong>This story does not parse</strong>
      <span>
        Line {error.line}, column {error.column}: {error.reason}
      </span>
    </section>
  );
}

/**
 * Overview v2: the story an agent (or a person) wrote, read as a timeline that follows the playhead. A recording
 * without one shows `builtIn`: the same text built from its steps, failures and errors, ready to edit.
 */
export function StoryPanel({
  source,
  bundle,
  data,
  seek,
  focused,
  rev,
  builtIn,
}: {
  source: string;
  bundle: ReplayBundle;
  data: OverviewData;
  seek: Seek;
  focused: boolean;
  rev?: number | undefined;
  builtIn: boolean;
}) {
  const player = usePlayer();
  const viewer = useViewer();
  const applyFilters = useApplyFilters();
  const panel = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'read' | 'edit'>('read');
  const [noteAt, setNoteAt] = useState<number | undefined>(undefined);
  const editable = focused && editingEnabled();
  const go = (target: StoryTarget) => {
    applyFilters(guideFilters({ title: '', ...target }));
    const at = targetTime(target, bundle.steps);
    if (at !== undefined) seek(target.step, at);
    if (target.tab) viewer.setTab(target.tab);
  };
  const scope: StoryScope = {
    data: { ...data, performance: bundle.performance, frames: focused ? viewer.frames : undefined },
    steps: bundle.steps,
    duration: player.duration,
    runId: bundle.meta.id,
    focused,
    source: focused ? viewer.source : undefined,
    go,
    note: editable ? () => setNoteAt(player.getTime()) : undefined,
  };
  const base = rev ?? 0;
  if (mode === 'edit')
    return (
      <div className="ov st" ref={panel} data-testid="story-panel" data-mode="edit">
        <StoryEditor id={bundle.meta.id} initial={source} rev={base} onDone={() => setMode('read')}>
          {(draft) => {
            const result = parsed(draft);
            return 'doc' in result ? <StoryBody doc={result.doc} scope={scope} scroller={panel} /> : <StoryError error={result.error} />;
          }}
        </StoryEditor>
      </div>
    );
  const result = parsed(source);
  return (
    <div className="ov st" ref={panel} aria-label="Story" data-testid="story-panel">
      <header className="st-head">
        <span className="st-origin">
          {builtIn ? 'Built from steps, network and console' : rev ? `Story, revision ${rev}` : 'Story'}
          {'doc' in result && result.doc.title ? <strong>{result.doc.title}</strong> : null}
        </span>
        {editable ? (
          <span className="st-head-actions">
            <button type="button" onClick={() => setNoteAt(player.getTime())} data-testid="story-add-note">
              <MessageSquarePlusIcon aria-hidden size={13} /> Note at playhead
            </button>
            <button type="button" onClick={() => setMode('edit')} data-testid="story-edit">
              <PencilIcon aria-hidden size={13} /> {builtIn ? 'Write story' : 'Edit'}
            </button>
          </span>
        ) : null}
      </header>
      {noteAt !== undefined ? (
        <NoteBox id={bundle.meta.id} at={noteAt} source={source} rev={base} builtIn={builtIn} onDone={() => setNoteAt(undefined)} />
      ) : null}
      {'doc' in result ? <StoryBody doc={result.doc} scope={scope} scroller={panel} /> : <StoryError error={result.error} />}
    </div>
  );
}
