import { type ReactNode, useState } from 'react';

import { Hint } from '@/components/icon-button.tsx';

import { plural } from '../plural.ts';
import { groupTone, type RailGroup } from './rail-groups.ts';

interface RunRailProps<T> {
  groups: RailGroup<T>[];
  /** The replay in view; its group never stays folded once the selection moves into it. */
  selected: string | undefined;
  replayIdOf: (run: T) => string | undefined;
  toneOf: (run: T) => string;
  /** The rail's own run item (a monogram with its status dot), as the flat rail renders it. */
  renderRun: (run: T, mark: string) => ReactNode;
}

/**
 * The slim rail of a grouped suite: each group is one chip (its mark, its most urgent run's status dot) over its runs,
 * on a shared tint so runs of one flow read as one block. A chip folds its group down to itself.
 */
export function RunRail<T extends { id: string }>({ groups, selected, replayIdOf, toneOf, renderRun }: RunRailProps<T>) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState(selected);
  const holding = (group: RailGroup<T>) => selected !== undefined && group.runs.some((run) => replayIdOf(run) === selected);
  if (selected !== shown) {
    // why: J and K can move the selection into a folded group; open it so the run in view always has its item.
    setShown(selected);
    const target = groups.find(holding);
    if (target && folded.has(target.name)) setFolded(new Set([...folded].filter((name) => name !== target.name)));
  }
  const toggle = (name: string) =>
    setFolded((current) => (current.has(name) ? new Set([...current].filter((entry) => entry !== name)) : new Set([...current, name])));

  return groups.map((group) => {
    const open = !folded.has(group.name);
    const tone = groupTone(group.runs.map(toneOf));
    const count = plural(group.runs.length, 'run');
    return (
      <div role="listitem" key={group.name} className="rail-group" data-folded={open ? undefined : true} data-testid="rail-group">
        <Hint label={`${group.name}, ${count}`} side="right">
          <button
            type="button"
            className="rail-group-chip"
            data-holds-current={!open && holding(group) ? true : undefined}
            aria-expanded={open}
            aria-label={`${group.name}, ${count}, ${tone}`}
            onClick={() => toggle(group.name)}
          >
            <span aria-hidden="true">{group.mark}</span>
            <span className={`status-dot tone-${tone}`} aria-hidden="true" />
          </button>
        </Hint>
        {open ? (
          <div role="list" aria-label={group.name} className="rail-group-runs">
            {group.runs.map((run, index) => (
              <div role="listitem" key={run.id}>
                {renderRun(run, group.marks[index] ?? String(index + 1))}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    );
  });
}
