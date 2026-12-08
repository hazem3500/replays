import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useId, useRef, useState } from 'react';

import { DialogOverlay, DialogPortal } from '@/components/ui/dialog.tsx';
import { SurfaceMotion } from '@/components/ui/surface-motion.tsx';

import { useCommandPalette } from '../hooks/use-command-palette.ts';
import { filterPalette, type PaletteItem, paletteSections, setPaletteOpen } from '../palette/store.ts';

/**
 * ⌘K / Ctrl K from anywhere on a wide screen: one field over the rows the current page offers (steps, errors,
 * requests and console lines in a run; runs in a suite; actions). Typing narrows every section at once ("404"
 * finds the request and the console line), ↑/↓ move, Enter runs the row and closes. A combobox over a listbox,
 * inside a modal dialog so the keyboard stays in it and Esc returns it to where it was.
 */
export function CommandPalette() {
  const open = useCommandPalette();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setPaletteOpen}>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Popup
          render={(dom, state) => <SurfaceMotion {...dom} open={state.open} kind="palette" />}
          className="command-palette"
          data-testid="command-palette"
        >
          <DialogPrimitive.Title className="sr-only">Command palette</DialogPrimitive.Title>
          {open ? <PaletteBody /> : null}
        </DialogPrimitive.Popup>
      </DialogPortal>
    </DialogPrimitive.Root>
  );
}

function choose(item: PaletteItem | undefined) {
  if (!item) return;
  setPaletteOpen(false);
  item.run();
}

function PaletteBody() {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const sections = filterPalette(paletteSections(), query);
  const rows = sections.flatMap((section) => section.items);
  const current = Math.min(active, Math.max(0, rows.length - 1));
  const optionId = (index: number) => `${listId}-${index}`;
  const move = (delta: number) => {
    if (!rows.length) return;
    const next = (current + delta + rows.length) % rows.length;
    setActive(next);
    list.current?.querySelector(`#${CSS.escape(optionId(next))}`)?.scrollIntoView({ block: 'nearest' });
  };
  // invariant: the flat row index each section starts at, so a row's option id matches its place in `rows`.
  const firsts = sections.map((_, at) => sections.slice(0, at).reduce((total, section) => total + section.items.length, 0));
  return (
    <>
      <input
        className="command-palette-input"
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={rows.length ? optionId(current) : undefined}
        aria-label="Search steps, errors, requests, console lines and actions"
        placeholder="Jump to a step, error or request, or type a command"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            move(event.key === 'ArrowDown' ? 1 : -1);
          } else if (event.key === 'Enter') {
            event.preventDefault();
            choose(rows[current]);
          }
        }}
      />
      <div ref={list} id={listId} role="listbox" aria-label="Results" className="command-palette-list">
        {sections.map((section, sectionAt) => (
          <div key={section.title} role="group" aria-label={section.title} className="command-palette-group">
            <div className="command-palette-heading" aria-hidden="true">
              {section.title}
            </div>
            {section.items.map((item, itemAt) => {
              const at = (firsts[sectionAt] ?? 0) + itemAt;
              return (
                // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- why: the combobox owns the keys (aria-activedescendant); rows are pointer targets only.
                <div
                  key={item.id}
                  id={optionId(at)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={at === current}
                  className="command-palette-row"
                  onPointerMove={() => setActive(at)}
                  onClick={() => choose(item)}
                >
                  <span className="command-palette-label">{item.label}</span>
                  {item.detail ? <span className="command-palette-detail">{item.detail}</span> : null}
                  {item.time ? <span className="command-palette-time">{item.time}</span> : null}
                </div>
              );
            })}
          </div>
        ))}
        {rows.length ? null : (
          <p className="command-palette-empty" role="status">
            Nothing matches “{query}”
          </p>
        )}
      </div>
    </>
  );
}
