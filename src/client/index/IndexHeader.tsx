import { LayersIcon } from 'lucide-react';
import { type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';

import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { ProductMark } from '@/components/brand-mark.tsx';
import { Hint } from '@/components/icon-button.tsx';
import { Kbd } from '@/components/ui/kbd.tsx';
import { SurfaceMotion } from '@/components/ui/surface-motion.tsx';
import { MotionLabel } from '@/components/entry-motion.tsx';
import { HoverGlide, useSlidingPill } from '@/components/sliding-highlight.tsx';

import type { ProfileInfo } from '../../shared/profiles.ts';

import { useIndexMarkHover } from '../hooks/use-index-mark-hover.ts';
import { useRestAnchor } from '../hooks/use-rest-anchor.ts';
import { useListArrival } from '../hooks/use-list-arrival.ts';
import { useCommandSearchMotion } from '../hooks/use-command-search-motion.ts';
import { productLogo, productName } from '../config.ts';
import { navigate } from '../routing/navigate.ts';
import { formatRelative } from '../format.ts';
import { INDEX_SEARCH_ALT_KEY } from '../shortcuts.ts';
import { PALETTE_MEDIA } from '../hooks/use-command-palette.ts';
import { replayHref, suiteHref } from '../routing/links.ts';
import { CommandCancel } from './CommandCancel.tsx';
import { entryTime, type FeedEntry, suitePosterRun } from './Feed.tsx';
import { createMarkMotion, createStreak, crossfadeTitle } from './mark-burst.ts';
import { Poster } from './Poster.tsx';
import { sourceText } from './SourceLine.tsx';
import { useHasKeyboard } from '../hooks/use-has-keyboard.ts';
import { FOR_YOU } from './for-you.ts';

/*
 * The index's two quiet header rows (sticky as one block): row 1 is identity (mark, product name h1) with a
 * compact command search (⌘K, Ctrl+K or / from anywhere; quick results) and the actions;
 * row 2 is scope: the result count, then Filter, sort and layout on the right.
 */

/**
 * The mark as the "Replays home" button: scrolls the index to the top, with a short brand moment (the built-in mark
 * only): each click scrubs the mark one segment forward (it drains back 1.5 s after the last); the fifth rapid click
 * lets the playhead backspace the product name and type it back in (mark-burst.ts), then a cooldown.
 */
export function MarkButton() {
  const logo = productLogo();
  const button = useRef<HTMLButtonElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const motion = useRef<ReturnType<typeof createMarkMotion>>(undefined);
  useIndexMarkHover(button, svg);
  const streak = useRef(createStreak());
  useEffect(() => {
    if (!svg.current) return;
    const mark = createMarkMotion(svg.current);
    motion.current = mark;
    return () => {
      mark.dispose();
      motion.current = undefined;
    };
  }, []);
  const onClick = () => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
    // Only the built-in mark has a brand moment.
    if (logo) return;
    const step = streak.current.click();
    const title = button.current?.parentElement?.querySelector<HTMLElement>('.index-title');
    if (reduced) {
      // why: reduced motion keeps the scrub as a state change (segments fill, no movement); the burst only
      // crossfades the word.
      if (!step.burst) motion.current?.step(true);
      else if (title) crossfadeTitle(title);
      return;
    }
    if (step.burst) void motion.current?.burst(title);
    else motion.current?.step();
  };
  return (
    <button ref={button} type="button" className="mark-button" aria-label="Replays home" onClick={onClick}>
      {logo ? <img className="product-logo" src={logo} alt="" width={24} height={24} /> : <ProductMark size={24} svgRef={svg} />}
    </button>
  );
}

/* ---------- Identity ---------- */

/** Row 1, left: the mark (the "Replays home" button) and the page's h1, the product's name. */
export function IndexIdentity() {
  return (
    <div className="index-identity">
      <MarkButton />
      <h1 className="index-title">{productName()}</h1>
    </div>
  );
}

/* ---------- Command search ---------- */

interface QuickOption {
  id: string;
  kind: 'entry' | 'all';
  render: ReactNode;
  run: () => void;
}

/** The strings a quick search looks in. */
const searchText = (entry: FeedEntry) =>
  entry.kind === 'session'
    ? [
        entry.summary.title,
        entry.summary.id,
        entry.summary.url,
        entry.summary.host,
        ...(entry.summary.tags ?? []),
        ...(entry.summary.sources ?? []).map(sourceText),
      ]
    : [
        entry.suite.title,
        entry.suite.id,
        ...(entry.suite.subject ? [sourceText(entry.suite.subject)] : []),
        ...entry.suite.runDetails.map((run) => run.label),
      ];

/** Entries whose title, id, URL, host, tag or source text contains `query`, newest first. */
export function quickMatches(entries: readonly FeedEntry[], query: string, limit = 5) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return entries
    .filter((entry) => searchText(entry).some((value) => value.toLowerCase().includes(needle)))
    .toSorted((a, b) => entryTime(b).localeCompare(entryTime(a)))
    .slice(0, limit);
}

const isCommandK = (event: globalThis.KeyboardEvent) =>
  (event.key === 'k' || event.key === 'K') && (event.metaKey || event.ctrlKey) && !event.altKey;

/**
 * The search field as a command bar (combobox pattern): typing filters the feed as before, and a small
 * listbox offers quick jumps to the top matches and "Show all results". ↑/↓ move,
 * Enter opens the active option (the first by default), Esc closes, then clears.
 */
export function CommandSearch({
  value,
  onChange,
  entries,
  total,
  compact,
}: {
  value: string;
  onChange: (value: string) => void;
  entries: readonly FeedEntry[] | undefined;
  /** How many feed results the query has (for "Show all"). */
  total: number | undefined;
  compact: boolean;
}) {
  const hasKeyboard = useHasKeyboard();
  const input = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLDivElement>(null);
  // invariant: on phones the field is positioned against the top bar in both states, resting over this slot.
  useRestAnchor(search, '.app-topbar', compact);
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();

  // "/" jumps to the search from anywhere on the index (not while typing elsewhere). ⌘K / Ctrl+K opens the command
  // palette on wide screens; without one (phones with a keyboard) it falls back to the search.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inField = target?.closest('input, textarea, select, [contenteditable="true"]');
      const palette = window.matchMedia(PALETTE_MEDIA).matches;
      if (!palette && isCommandK(event)) {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      } else if (event.key === '/' && !inField && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const matches = useMemo(() => (entries ? quickMatches(entries, value) : []), [entries, value]);
  const options = useMemo<QuickOption[]>(() => {
    if (!value.trim()) return [];
    const list: QuickOption[] = matches.map((entry) => {
      const href = entry.kind === 'session' ? replayHref(entry.summary.id) : suiteHref(entry.suite.id);
      const posterRun = entry.kind === 'session' ? undefined : suitePosterRun(entry.suite.runDetails);
      const posterId = entry.kind === 'session' ? entry.summary.id : posterRun?.replayId;
      const thumbhash = entry.kind === 'session' ? entry.summary.thumbhash : posterRun?.replay?.thumbhash;
      const host = entry.kind === 'session' ? entry.summary.host : (entry.hosts[0] ?? '');
      const title = entry.kind === 'session' ? entry.summary.title : entry.suite.title;
      const detail =
        entry.kind === 'session'
          ? [
              entry.summary.sources?.[0]
                ? sourceText(entry.summary.sources[0])
                : entry.summary.source === 'human'
                  ? 'rrweb import'
                  : 'Agent capture',
              formatRelative(entry.summary.capturedAt, undefined, 'narrow'),
            ]
          : [
              'Review suite',
              ...(entry.suite.subject ? [sourceText(entry.suite.subject)] : []),
              formatRelative(entry.suite.createdAt, undefined, 'narrow'),
            ];
      return {
        id: `${entry.kind}:${entry.id}`,
        kind: 'entry',
        // In-document, like a click on the row: same transition, same cache (routing/navigate.ts).
        run: () => {
          // Closed first: the index stays mounted behind the viewer and comes back as it was left.
          setOpen(false);
          if (!navigate(href)) location.assign(href);
        },
        render: (
          <>
            <span className={entry.kind === 'suite' ? 'command-thumb command-thumb-stack' : 'command-thumb'}>
              <Poster id={posterId} host={host} thumbhash={thumbhash} size="mini" />
            </span>
            <span className="command-text">
              <span className="command-title">{title}</span>
              <span className="command-detail">
                {entry.kind === 'suite' ? <LayersIcon aria-hidden="true" /> : null}
                {detail.join(' · ')}
              </span>
            </span>
          </>
        ),
      };
    });
    list.push({
      id: 'all',
      kind: 'all',
      run: () => {
        setOpen(false);
        document.querySelector('.feed-groups, .feed-list')?.scrollIntoView({ block: 'start' });
      },
      render: (
        <>
          <AnimatedIcon name="search" className="command-icon" />
          <span className="command-title">
            Show all {total === undefined ? '' : `${total} `}results for “{value.trim()}”
          </span>
        </>
      ),
    });
    return list;
  }, [matches, value, total]);

  const expanded = open && options.length > 0;
  useListArrival(search, '.command-option', expanded, options.map((option) => option.id).join('|'));
  useCommandSearchMotion(search, compact, typing, Boolean(value));
  const current = Math.min(active, Math.max(0, options.length - 1));
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!options.length) return;
      event.preventDefault();
      setOpen(true);
      setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    } else if (event.key === 'Enter' && expanded) {
      event.preventDefault();
      options[current]?.run();
    } else if (event.key === 'Escape') {
      // A native search field clears itself on Escape; the first Escape only closes the results.
      event.preventDefault();
      if (expanded) setOpen(false);
      else if (value) onChange('');
      else input.current?.blur();
    }
  };

  return (
    // data-icon-host: entering the field (not just hovering it) plays the search glyph.
    <div ref={search} className="command-search" role="search" data-icon-host>
      <label className="search-field command-field">
        <span className="visually-hidden">Search replays</span>
        <AnimatedIcon name="search" />
        {compact && value && !typing ? <MotionLabel kind="number" className="command-query-dot" aria-hidden="true" /> : null}
        <input
          ref={input}
          type="search"
          name="q"
          role="combobox"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={expanded ? `${listId}-${current}` : undefined}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          placeholder={compact ? 'Search replays' : 'Search'}
          value={value}
          onChange={(event) => {
            onChange(event.currentTarget.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => {
            setTyping(true);
            setOpen(true);
          }}
          onBlur={() => {
            setTyping(false);
            setOpen(false);
          }}
          onKeyDown={onKeyDown}
        />
        {compact && typing ? (
          <CommandCancel
            onClose={() => {
              onChange('');
              setOpen(false);
              input.current?.blur();
            }}
          />
        ) : null}
        {compact || !hasKeyboard ? null : (
          // The tooltip lives on the key cap, so entering the field never pops it over the results.
          <Hint label="Search replays" shortcut={INDEX_SEARCH_ALT_KEY} side="bottom" disabled={typing}>
            <span className="command-kbd" aria-hidden="true">
              <Kbd>{INDEX_SEARCH_ALT_KEY}</Kbd>
            </span>
          </Hint>
        )}
      </label>
      {/* The listbox stays in the DOM (aria-controls must resolve); hidden while closed. */}
      <SurfaceMotion
        open={expanded}
        kind="popover"
        id={listId}
        role="listbox"
        aria-label="Quick results"
        className="command-results"
        hidden={!expanded}
      >
        {options.map((option, index) => (
          // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- keys are handled on the combobox input.
          <div
            key={option.id}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === current}
            className="command-option"
            data-kind={option.kind}
            style={{ '--i': index } as CSSProperties}
            // Keep the caret in the input; the click runs the option.
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => setActive(index)}
            onClick={() => option.run()}
          >
            {option.render}
            {index === current ? <AnimatedIcon name="corner-down-left" className="command-enter" trigger="state" play={current} /> : null}
          </div>
        ))}
      </SurfaceMotion>
    </div>
  );
}

/* ---------- Scope bar ---------- */

/**
 * Row 2, one toolbar: the profile tabs (`lead`) or, without profiles, the result count on the left; the active
 * filters, Filter, sort and layout (desktop) on the right. With tabs the count stays for screen readers only.
 */
export function ScopeBar({
  count,
  lead,
  entering = false,
  children,
}: {
  count: ReactNode;
  lead?: ReactNode;
  /** Arriving after the first-run state (the library just got its first replay): it fades in and rises once. */
  entering?: boolean;
  children?: ReactNode;
}) {
  return (
    <SurfaceMotion
      open
      kind="pane"
      instant={!entering}
      className="scope-bar"
      data-lead={lead ? '' : undefined}
      data-entering={entering || undefined}
    >
      {lead}
      {count}
      {children ? <div className="scope-bar-end">{children}</div> : null}
    </SurfaceMotion>
  );
}

/* ---------- Profile segments ---------- */

/** Entries per profile segment; `all` counts everything (an entry without a profile only counts there). */
export type ProfileCounts = Record<string, number> & { all: number };

/**
 * All · <each profile>: native radios (arrow keys), muted counts, a sliding underline. Only rendered when the
 * deployment defines profiles (src/client/profiles.ts); the choice lives in the URL as `profile=`.
 */
export function ProfileSegments({
  profiles,
  value,
  counts,
  onChange,
  forYou = false,
}: {
  profiles: readonly ProfileInfo[];
  value: string | undefined;
  counts: ProfileCounts | undefined;
  onChange: (value: string | undefined) => void;
  /** Adds a first "For you" segment (id `for-you`) for rows the viewer is involved in. */
  forYou?: boolean;
}) {
  const group = useRef<HTMLDivElement>(null);
  const indicator = useSlidingPill(group, { selector: `.profile-segment[data-segment="${value ?? ''}"]`, value });
  const segments = [...(forYou ? [{ id: FOR_YOU, label: 'For you' }] : []), { id: undefined, label: 'All' }, ...profiles];
  return (
    <div className="profile-bar">
      <div ref={group} className="profile-segments" role="radiogroup" aria-label="Profile" data-testid="profile-segments">
        <HoverGlide container={group} itemSelector=".profile-segment-label" />
        <span ref={indicator} className="profile-indicator" aria-hidden="true" />
        {segments.map((segment) => {
          const count = counts?.[segment.id ?? 'all'];
          return (
            <label key={segment.id ?? ''} className="profile-segment" data-segment={segment.id ?? ''}>
              <input
                type="radio"
                name="profile"
                className="visually-hidden"
                checked={value === segment.id}
                onChange={() => onChange(segment.id)}
              />
              <span className="profile-segment-label">
                {segment.label}
                <span className="profile-segment-count" data-ready={count !== undefined}>
                  {count}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
