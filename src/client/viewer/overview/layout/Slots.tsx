import { useId, useRef, useState } from 'react';

import { AnimatedIcon } from '../../../components/animated-icon.tsx';
import { useStill } from '../../../hooks/use-still.ts';
import { usePlayhead } from '../../../player.ts';
import { formatClock, type ReplayStep } from '../../../../shared/replay.ts';
import type { LayoutCard, LayoutHero, LayoutVerdict } from '../../../../shared/overview.ts';
import { guideWhere } from '../guide-step.ts';
import { anchorTime, type FirstFailure, type ResolvedLayout } from './defaults.ts';
import { PREVIEW_ROWS, SeeAll } from './SeeAll.tsx';
import { PageSource, SlotEdit, SourceLabel } from './SlotEdit.tsx';
import { useHolds, useLayout } from './when.ts';

const STRINGS = {
  result: { pass: 'Passed', fail: 'Failed', partial: 'Partly passed' },
  verdict: 'verdict',
  first: 'First failure',
  firstAt: (at: number) => `at ${formatClock(at)}`,
  firstOpen: (what: string, where: string, at: number) => `First failure: ${what}. Go to ${formatClock(at)} and open it in ${where}`,
  tabs: { network: 'Network', console: 'Console' },
  hero: 'the big picture',
  card: 'card',
  title: 'Title',
  summary: 'Summary',
  caption: 'Caption',
  why: 'Why it matters',
  noStill: 'No picture for this recording',
  lookHere: 'Look here',
  seek: (title: string, at: number) => `${title}, go to ${formatClock(at)}`,
  open: (title: string, where: string) => `${title}: open ${where}`,
  follows: 'Follows the playhead',
};

const RESULT_ICON = { pass: 'circle-check', fail: 'circle-x', partial: 'circle-alert' } as const;

/** A masked frame at `time`, with a skeleton until it lands and a plain note when there is none. */
export function Still({ time, label }: { time: number; label: string }) {
  const { source } = useLayout();
  const host = useRef<HTMLDivElement>(null);
  const ready = useStill(host, source, time);
  const viewport = source?.meta.viewport;
  return (
    <div
      className="lo-still"
      style={{ aspectRatio: viewport ? `${viewport.width} / ${viewport.height}` : '16 / 10' }}
      data-ready={ready || undefined}
      role="img"
      aria-label={label}
    >
      {source ? <div ref={host} className="lo-still-frame" /> : <span className="lo-still-none">{STRINGS.noStill}</span>}
    </div>
  );
}

/** Where it first went wrong, as the one link in the card: it seeks there and opens the failing row. */
function FirstFailureLink({ failure }: { failure: FirstFailure }) {
  const { openFailure } = useLayout();
  return (
    <p className="lo-first">
      <span>{STRINGS.first}</span>
      <button
        type="button"
        className="lo-link"
        aria-label={STRINGS.firstOpen(failure.what, STRINGS.tabs[failure.tab], failure.at)}
        onClick={() => openFailure(failure)}
      >
        <span className="lo-first-what">{failure.what}</span>
        <span className="lo-first-at">{STRINGS.firstAt(failure.at)}</span>
        <AnimatedIcon name="arrow-up-right" size={12} />
      </button>
    </p>
  );
}

/**
 * The outcome in one line and one sentence, with who wrote the page said once, here, for every slot that shares it.
 * The first-failure link comes from the recording's own rows, so it shows under an author's words too, unless the
 * author called the run a pass.
 */
export function VerdictSlot({ verdict, failure }: { verdict: LayoutVerdict; failure: FirstFailure | undefined }) {
  return (
    <section className="lo-verdict" data-tone={verdict.result}>
      <div className="lo-meta">
        <span className="lo-pill">
          <AnimatedIcon name={RESULT_ICON[verdict.result]} size={14} trigger="none" />
          {STRINGS.result[verdict.result]}
        </span>
        <PageSource />
        <SourceLabel slot="verdict" id={verdict.id} />
      </div>
      <h2>{verdict.title}</h2>
      {verdict.summary ? <p>{verdict.summary}</p> : null}
      {failure && verdict.result !== 'pass' ? <FirstFailureLink failure={failure} /> : null}
      <SlotEdit
        block={verdict.id}
        what={STRINGS.verdict}
        base={{ ...verdict }}
        fields={[
          { name: 'title', label: STRINGS.title, value: verdict.title },
          { name: 'summary', label: STRINGS.summary, value: verdict.summary ?? '', long: true },
        ]}
      />
    </section>
  );
}

/** The moment the hero shows: its own anchor, or with `bind: timeline` the latest moment the playhead has reached. */
function heroMoment(hero: LayoutHero, moments: ResolvedLayout['timeline']['moments'], steps: readonly ReplayStep[], time: number) {
  const own = { title: hero.title, caption: hero.caption, at: anchorTime(hero, steps) };
  if (hero.bind !== 'timeline') return own;
  let reached: (typeof moments)[number] | undefined;
  for (const moment of moments) if (moment.time <= time) reached = moment;
  return reached ? { title: hero.title, caption: reached.title, at: reached.time } : own;
}

export function HeroSlot({ hero, moments }: { hero: LayoutHero; moments: ResolvedLayout['timeline']['moments'] }) {
  const { data, seek } = useLayout();
  // why: selecting the moment's index keeps the still from redrawing on every clock tick.
  const index = usePlayhead((time) => (hero.bind === 'timeline' ? moments.filter((moment) => moment.time <= time).length : -1));
  const shown = heroMoment(hero, moments, data.steps, index < 0 ? 0 : (moments[index - 1]?.time ?? -1));
  return (
    <section className="lo-hero">
      <button
        type="button"
        className="lo-hero-still"
        aria-label={STRINGS.seek(shown.caption ?? shown.title, shown.at)}
        onClick={() => seek({ at: shown.at })}
      >
        <Still time={shown.at} label={shown.caption ?? shown.title} />
        <span className="lo-hero-time">{formatClock(shown.at)}</span>
      </button>
      <div className="lo-hero-text">
        <div className="lo-meta">
          <h3>{shown.title}</h3>
          {hero.bind === 'timeline' ? <span className="lo-live">{STRINGS.follows}</span> : null}
          <SourceLabel slot="hero" id={hero.id} />
        </div>
        {/* invariant: the caption box keeps two lines whatever moment it shows, so playback never moves the page. */}
        <p className="lo-hero-caption">{shown.caption}</p>
      </div>
      <SlotEdit
        block={hero.id}
        what={STRINGS.hero}
        base={{ ...hero }}
        fields={[
          { name: 'title', label: STRINGS.title, value: hero.title },
          { name: 'caption', label: STRINGS.caption, value: hero.caption ?? '', long: true },
        ]}
      />
    </section>
  );
}

function Card({ card, index, editable }: { card: LayoutCard; index: number; editable: boolean }) {
  const { data, open, pinned } = useLayout();
  const lit = useHolds(card.when);
  const at = anchorTime(card, data.steps);
  const where = guideWhere({ title: card.title, tab: card.tab, ...(card.filter ? { filter: card.filter } : {}) }, at);
  return (
    <li className="lo-card" data-lit={lit || undefined}>
      <button type="button" aria-label={STRINGS.open(card.title, where)} onClick={() => open(card)}>
        <span className="lo-card-index">{index + 1}</span>
        <span className="lo-card-title">{card.title}</span>
        {card.why ? <span className="lo-card-why">{card.why}</span> : null}
        <span className="lo-card-where">
          {where}
          <AnimatedIcon name="arrow-up-right" size={12} />
          {pinned.has(card.id) ? <SourceLabel slot="lookHere" id={card.id} /> : null}
        </span>
      </button>
      {editable ? (
        <SlotEdit
          block={card.id}
          what={STRINGS.card}
          base={{ ...card }}
          fields={[
            { name: 'title', label: STRINGS.title, value: card.title },
            { name: 'why', label: STRINGS.why, value: card.why ?? '', long: true },
          ]}
        />
      ) : null}
    </li>
  );
}

/** Where to look next, as short rows that open the right tab: the hero already shows the page, so rows carry no stills. */
export function LookHereSlot({ cards }: { cards: LayoutCard[] }) {
  const { sources } = useLayout();
  const [all, setAll] = useState(false);
  const list = useId();
  const shown = all ? cards : cards.slice(0, PREVIEW_ROWS);
  return (
    <section className="lo-section">
      <header className="lo-section-head">
        <h3>{STRINGS.lookHere}</h3>
        <SourceLabel slot="lookHere" />
      </header>
      <ol id={list} className="lo-cards">
        {shown.map((card, index) => (
          <Card key={card.id} card={card} index={index} editable={sources.lookHere === 'author'} />
        ))}
      </ol>
      <SeeAll total={cards.length} open={all} controls={list} onToggle={() => setAll(!all)} />
    </section>
  );
}
