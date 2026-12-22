import type { ReactNode } from 'react';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs.tsx';
import { Identity } from '../../../compare/Identity.tsx';
import { type Playback, PlayerContext } from '../../../player.ts';
import { useViewer, ViewerContext } from '../../context.ts';
import { ReviewSummary } from '../ReviewSummary.tsx';
import { Verdict } from '../Verdict.tsx';
import type { GlanceModel } from './model.ts';
import { Numbers } from './Numbers.tsx';
import { Steps } from './Steps.tsx';
import { stepOwner } from './steps.ts';

/** Which part of the details is open: the comparison, the context, or one recording's own overview by id. */
export type DetailsTab = 'comparison' | 'context' | (string & {});

const STRINGS = {
  title: 'Overview details',
  single: 'Everything this recording says about itself.',
  compared: 'The whole comparison, then each recording on its own.',
  comparison: 'Comparison',
  context: 'Context',
  results: 'Results',
  numbers: 'Numbers',
  notes: 'Notes',
  review: 'Review notes',
  differs: 'What differs',
  shared: 'The same on every recording',
  same: 'Every recording has the same context.',
  none: 'none',
  fact: 'Fact',
};

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="gl-section-title">{children}</h3>;
}

function Comparison({
  model,
  players,
  suiteSummary,
}: {
  model: GlanceModel;
  players: ReadonlyMap<string, Playback>;
  suiteSummary: string | undefined;
}) {
  const { sides, verdicts } = model;
  const results = verdicts.all.length ? verdicts.all : [verdicts.lead];
  return (
    <div className="gl-sections">
      <section>
        <Heading>{STRINGS.results}</Heading>
        <div className="gl-results">
          {results.map((verdict) => {
            const side = sides.find((item) => item.id === verdict.sides[0]);
            return (
              <div key={verdict.sides.join(' ') || 'suite'} className="gl-result">
                {side?.colour ? <Identity tile={{ name: side.name, colour: side.colour }} /> : null}
                <Verdict result={verdict.result} title={verdict.title} detail={verdict.detail} />
              </div>
            );
          })}
        </div>
      </section>
      {model.metrics.length ? (
        <section>
          <Heading>{STRINGS.numbers}</Heading>
          <Numbers rows={model.metrics} sides={sides} players={players} />
        </section>
      ) : null}
      <Steps rows={model.steps} sides={sides} players={players} owner={stepOwner(model)} detailed />
      {model.notes.length ? (
        <section>
          <Heading>{STRINGS.notes}</Heading>
          <ul className="gl-notes">
            {model.notes.map((note) => {
              const side = sides.find((item) => item.id === note.side);
              return (
                <li key={`${note.side} ${note.text}`}>
                  {side?.colour ? <Identity tile={{ name: side.name, colour: side.colour }} /> : null}
                  <p>{note.text}</p>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {suiteSummary ? <ReviewSummary summary={suiteSummary} heading={STRINGS.review} testId="overview-suite-summary" /> : null}
    </div>
  );
}

function ContextTable({ model }: { model: GlanceModel }) {
  const { sides, context } = model;
  return (
    <div className="gl-sections">
      <section>
        <Heading>{STRINGS.differs}</Heading>
        {context.differing.length ? (
          <table className="gl-context-table" data-testid="glance-context-differences">
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">{STRINGS.fact}</span>
                </th>
                {sides.map((side) => (
                  <th key={side.id} scope="col">
                    {side.colour ? <Identity tile={{ name: side.name, colour: side.colour }} /> : side.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {context.differing.map((fact) => (
                <tr key={fact.key}>
                  <th scope="row">{fact.label}</th>
                  {sides.map((side, index) => (
                    <td key={side.id} data-mono={fact.mono ? true : undefined} data-absent={fact.values[index] === undefined || undefined}>
                      {fact.values[index] ?? STRINGS.none}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="gl-muted">{STRINGS.same}</p>
        )}
      </section>
      {context.shared.length ? (
        <section>
          <Heading>{STRINGS.shared}</Heading>
          <dl className="gl-shared">
            {context.shared.map((fact) => (
              <div key={fact.key}>
                <dt>{fact.label}</dt>
                <dd data-mono={fact.mono ? true : undefined}>{fact.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  );
}

/**
 * Everything the panel folds away, on demand: for one recording its whole overview; for a comparison the merged page
 * without limits, the context differences, and each recording's own overview under its name and colour.
 */
export function Details({
  model,
  players,
  pages,
  suiteSummary,
  tab,
  onTab,
}: {
  model: GlanceModel;
  players: ReadonlyMap<string, Playback>;
  /** Each recording's own full overview, by id. */
  pages: ReadonlyMap<string, ReactNode>;
  suiteSummary: string | undefined;
  /** Undefined keeps the details closed. */
  tab: DetailsTab | undefined;
  onTab: (tab: DetailsTab | undefined) => void;
}) {
  const viewer = useViewer();
  const { sides } = model;
  const compared = sides.length > 1;
  const close = () => onTab(undefined);
  // why: a step or a guide inside the details leads to another tab, which the open details would cover.
  const leaving: typeof viewer = {
    ...viewer,
    setTab: (next) => {
      close();
      viewer.setTab(next);
    },
  };
  return (
    <Dialog open={tab !== undefined} onOpenChange={(open) => (open ? undefined : close())}>
      <DialogContent className="gl-details sm:max-w-[min(980px,calc(100%-2rem))]" data-testid="glance-details-dialog">
        <DialogTitle>{STRINGS.title}</DialogTitle>
        <DialogDescription className="sr-only">{compared ? STRINGS.compared : STRINGS.single}</DialogDescription>
        <ViewerContext value={leaving}>
          {compared ? (
            <Tabs value={tab ?? 'comparison'} onValueChange={(next) => onTab(String(next))}>
              <TabsList className="gl-details-tabs">
                <TabsTrigger value="comparison">{STRINGS.comparison}</TabsTrigger>
                <TabsTrigger value="context">{STRINGS.context}</TabsTrigger>
                {sides.map((side) => (
                  <TabsTrigger key={side.id} value={side.id}>
                    {side.colour ? <Identity tile={{ name: side.name, colour: side.colour }} /> : side.name}
                  </TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value="comparison">
                <Comparison model={model} players={players} suiteSummary={suiteSummary} />
              </TabsContent>
              <TabsContent value="context">
                <ContextTable model={model} />
              </TabsContent>
              {sides.map((side) => {
                const player = players.get(side.id);
                return (
                  <TabsContent key={side.id} value={side.id}>
                    {player ? <PlayerContext value={player}>{pages.get(side.id)}</PlayerContext> : null}
                  </TabsContent>
                );
              })}
            </Tabs>
          ) : (
            pages.get(sides[0]?.id ?? '')
          )}
        </ViewerContext>
      </DialogContent>
    </Dialog>
  );
}
