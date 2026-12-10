import { OVERVIEW_TABS } from './overview-blocks.ts';
import { aggregationProblem, seriesInfo, STORY_AGGREGATIONS, type StoryAggregation } from './story-series.ts';
import { DIRECTIVE, parseAttributes, parseInline, parseStoryTime, type StoryInline, StorySyntaxError } from './story-syntax.ts';

export type { StoryInline } from './story-syntax.ts';
export { formatStoryTime, inlineText, parseStoryTime, redactStorySource, StorySyntaxError } from './story-syntax.ts';

/**
 * Story: an Overview written as short text, version 2 of the Overview contract (overview.ts keeps v1 JSON blocks).
 * An agent writes it after a run; a strict parser turns it into time-anchored blocks. No raw HTML, no scripts: only the
 * directives below, plain sentences, `code`, links to http(s) or `#t=<time>`, and bindings to playback state.
 *
 *   ::verdict[fail] One line.                     ::moment[0:07.1]{step=14 tab=network filter=failed} Title
 *   ::still[0:07.4]                              ::action[Label]{seek=0:07.1 tab=network filter=failed} or {do=note}
 *   ::counter{series=network.requests filter="GET /api/coupons/*" agg=count label="Coupon lookups"}
 *   ::chart{series=network.requests agg=rate bucket=500ms}   ::track{series="steps network.failed console.errors"}
 *   ::note[0:08.6]{by=agent id=n1} One sentence.  :::when{from=0:07.1 to=0:08.6} ... :::   {{currentStep.label}}
 */

export const STORY_LIMITS = { bytes: 32 * 1024, nodes: 80, line: 400, sentence: 160, title: 120, label: 60, tracks: 4 } as const;

export type StoryResult = 'pass' | 'fail' | 'partial' | 'info';
export type StoryTab = (typeof OVERVIEW_TABS)[number];

/** Where a block jumps or what it opens: the moment, the tab and its filter (the guide's plumbing, guide-step.ts). */
export interface StoryTarget {
  at?: number;
  step?: number;
  tab?: StoryTab;
  filter?: string;
}

interface Base {
  /** Stable for writers: the author's `id=`, else derived from the directive and its time. */
  id: string;
  /** 1-based source lines the block spans, for patching it by id and for lint messages. */
  line: number;
  end: number;
}

export type StoryData =
  | (Base & { type: 'counter'; series: string; filter?: string; agg: StoryAggregation; label: string; good?: 'zero' | 'nonzero' })
  | (Base & { type: 'chart'; series: string; filter?: string; agg: StoryAggregation; bucket: number; label: string })
  | (Base & { type: 'track'; series: string[]; label?: string });

export type StoryLeaf =
  | (Base & { type: 'text'; inline: StoryInline[] })
  | (Base & { type: 'still'; at: number; caption?: string })
  | (Base & { type: 'action'; label: string; target: StoryTarget; do?: 'note' | 'play' | 'pause' })
  | StoryData;

export interface StoryCondition {
  from?: number;
  to?: number;
  /** Inclusive step index range: `step=14` or `step=14-16`. */
  steps?: [number, number];
  playing?: boolean;
  /** Only in this compare column (its side name or run id). */
  side?: string;
}

export type StoryNode =
  | StoryLeaf
  | (Base & { type: 'moment'; target: StoryTarget; until?: number; title: StoryInline[]; by?: string; children: StoryLeaf[] })
  | (Base & { type: 'when'; when: StoryCondition; children: StoryLeaf[] })
  | (Base & { type: 'note'; at: number; by: string; inline: StoryInline[] });

export interface StoryDoc {
  title?: string;
  /** `lyrics`: moments grow when current, shrink when past, dim ahead; `none`: a plain list. The author's choice. */
  follow: 'lyrics' | 'none';
  verdict?: { result: StoryResult; text: StoryInline[] };
  nodes: StoryNode[];
}

export interface StoryProblem {
  line: number;
  column: number;
  message: string;
  severity: 'error' | 'warning';
}

const RESULTS: readonly StoryResult[] = ['pass', 'fail', 'partial', 'info'];
const LEAF_TYPES = new Set(['still', 'action', 'counter', 'chart', 'track']);
const FRONT_KEYS = new Set(['story', 'title', 'follow']);

type Directive = {
  colons: number;
  name: string;
  bracket?: string;
  attrs?: string;
  rest: string;
  bracketCol: number;
  attrsCol: number;
  restCol: number;
};

function directiveOf(raw: string, line: number): Directive | undefined {
  if (!raw.startsWith('::')) return undefined;
  const match = DIRECTIVE.exec(raw);
  if (!match) throw new StorySyntaxError(line, 1, 'a directive is ::name[value]{key=value} text; check the brackets');
  const [, colons = '', name = '', bracket, attrs, rest = ''] = match;
  const bracketCol = colons.length + name.length + 2;
  const attrsCol = bracketCol + (bracket === undefined ? 0 : bracket.length + 2);
  return {
    colons: colons.length,
    name,
    ...(bracket === undefined ? {} : { bracket }),
    ...(attrs === undefined ? {} : { attrs }),
    rest: rest.trim(),
    bracketCol,
    attrsCol: attrsCol + 1,
    restCol: raw.length - rest.length + 1,
  };
}

function frontMatter(lines: readonly string[], doc: StoryDoc): number {
  if (lines[0]?.trim() !== '---') throw new StorySyntaxError(1, 1, 'a story starts with front matter: ---, story: 1, ---');
  let version = false;
  for (let index = 1; index < lines.length; index += 1) {
    const raw = lines[index] ?? '';
    if (raw.trim() === '---') {
      if (!version) throw new StorySyntaxError(index + 1, 1, 'front matter needs story: 1');
      return index + 1;
    }
    const pair = /^([a-z]+):\s*(.*)$/.exec(raw);
    if (!pair) throw new StorySyntaxError(index + 1, 1, 'front matter lines are key: value');
    const [, key = '', value = ''] = pair;
    if (!FRONT_KEYS.has(key)) throw new StorySyntaxError(index + 1, 1, `unknown front matter key "${key}"; use story, title or follow`);
    if (key === 'story') {
      if (value.trim() !== '1') throw new StorySyntaxError(index + 1, key.length + 3, 'story must be 1');
      version = true;
    }
    if (key === 'title') doc.title = value.trim().slice(0, STORY_LIMITS.title);
    if (key === 'follow') {
      if (value !== 'lyrics' && value !== 'none') throw new StorySyntaxError(index + 1, key.length + 3, 'follow must be lyrics or none');
      doc.follow = value;
    }
  }
  throw new StorySyntaxError(1, 1, 'front matter is not closed with ---');
}

function targetOf(attrs: ReadonlyMap<string, { value: string; column: number }>, line: number): StoryTarget {
  const target: StoryTarget = {};
  const seek = attrs.get('seek');
  if (seek) target.at = parseStoryTime(seek.value, line, seek.column);
  const step = attrs.get('step');
  if (step) {
    if (!/^\d{1,4}$/.test(step.value)) throw new StorySyntaxError(line, step.column, 'step must be a step index such as 14');
    target.step = Number(step.value);
  }
  const tab = attrs.get('tab');
  if (tab) {
    if (!(OVERVIEW_TABS as readonly string[]).includes(tab.value))
      throw new StorySyntaxError(line, tab.column, `tab must be ${OVERVIEW_TABS.join(', ')}`);
    target.tab = tab.value as StoryTab;
  }
  const filter = attrs.get('filter');
  if (filter) {
    if (!target.tab) throw new StorySyntaxError(line, filter.column, 'filter needs a tab= to apply to');
    target.filter = filter.value.slice(0, STORY_LIMITS.label);
  }
  return target;
}

function seriesOf(name: string, line: number, column: number) {
  if (!seriesInfo(name)) throw new StorySyntaxError(line, column, `unknown series "${name}"; run \`replays overview schema\` for the list`);
  return name;
}

function dataNode(d: Directive, line: number, attrs: ReturnType<typeof parseAttributes>, id: string): StoryData {
  const series = attrs.get('series');
  if (!series) throw new StorySyntaxError(line, d.attrsCol, `::${d.name} needs series=`);
  if (d.name === 'track') {
    const names = series.value.split(/\s+/).filter(Boolean);
    if (names.length === 0 || names.length > STORY_LIMITS.tracks)
      throw new StorySyntaxError(line, series.column, `a track lists 1 to ${STORY_LIMITS.tracks} series`);
    for (const name of names) seriesOf(name, line, series.column);
    const label = attrs.get('label')?.value;
    return { type: 'track', id, line, end: line, series: names, ...(label ? { label } : {}) };
  }
  seriesOf(series.value, line, series.column);
  const aggAttr = attrs.get('agg');
  const agg = (aggAttr?.value ?? (d.name === 'chart' ? 'rate' : 'count')) as StoryAggregation;
  if (!STORY_AGGREGATIONS.includes(agg))
    throw new StorySyntaxError(line, aggAttr?.column ?? d.attrsCol, `agg must be ${STORY_AGGREGATIONS.join(', ')}`);
  const misfit = aggregationProblem(series.value, agg);
  if (misfit) throw new StorySyntaxError(line, aggAttr?.column ?? d.attrsCol, misfit);
  const filterAttr = attrs.get('filter');
  if (filterAttr && !seriesInfo(series.value)?.filter)
    throw new StorySyntaxError(line, filterAttr.column, `${series.value} takes no filter`);
  const filter = filterAttr?.value.slice(0, STORY_LIMITS.label);
  const label = (attrs.get('label')?.value ?? series.value).slice(0, STORY_LIMITS.label);
  if (d.name === 'counter') {
    const good = attrs.get('good');
    if (good && good.value !== 'zero' && good.value !== 'nonzero')
      throw new StorySyntaxError(line, good.column, 'good must be zero or nonzero');
    return {
      type: 'counter',
      id,
      line,
      end: line,
      series: series.value,
      agg,
      label,
      ...(filter ? { filter } : {}),
      ...(good ? { good: good.value as 'zero' } : {}),
    };
  }
  const bucketAttr = attrs.get('bucket');
  const bucket = bucketAttr ? parseStoryTime(bucketAttr.value, line, bucketAttr.column) : 500;
  if (bucket < 100 || bucket > 60_000)
    throw new StorySyntaxError(line, bucketAttr?.column ?? d.attrsCol, 'bucket must be between 100ms and 60s');
  return { type: 'chart', id, line, end: line, series: series.value, agg, bucket, label, ...(filter ? { filter } : {}) };
}

const ALLOWED: Record<string, readonly string[]> = {
  verdict: [],
  moment: ['id', 'step', 'until', 'tab', 'filter', 'by'],
  still: ['id'],
  action: ['id', 'seek', 'step', 'tab', 'filter', 'do'],
  note: ['id', 'by'],
  counter: ['id', 'series', 'filter', 'agg', 'label', 'good'],
  chart: ['id', 'series', 'filter', 'agg', 'label', 'bucket'],
  track: ['id', 'series', 'label'],
  when: ['from', 'to', 'step', 'playing', 'side'],
};

function leafOrBlock(d: Directive, line: number): StoryNode | { type: 'verdict'; result: StoryResult; text: StoryInline[] } {
  const allowed = ALLOWED[d.name];
  if (!allowed)
    throw new StorySyntaxError(
      line,
      3,
      `unknown directive ::${d.name}; use verdict, moment, still, action, note, counter, chart, track or :::when`,
    );
  const attrs = parseAttributes(d.attrs ?? '', line, d.attrsCol, allowed);
  const bracketTime = () => (d.bracket ? parseStoryTime(d.bracket, line, d.bracketCol + 1) : undefined);
  const id = (fallback: string) => attrs.get('id')?.value ?? fallback;
  const rest = () => parseInline(d.rest, line, d.restCol);
  switch (d.name) {
    case 'verdict': {
      if (!RESULTS.includes(d.bracket as StoryResult))
        throw new StorySyntaxError(line, d.bracketCol + 1, `verdict must be ${RESULTS.join(', ')}`);
      if (!d.rest) throw new StorySyntaxError(line, d.restCol, 'a verdict needs one line of text');
      return { type: 'verdict', result: d.bracket as StoryResult, text: rest() };
    }
    case 'moment': {
      const target = targetOf(attrs, line);
      const at = bracketTime();
      if (at !== undefined) target.at = at;
      if (target.at === undefined && target.step === undefined)
        throw new StorySyntaxError(line, d.bracketCol, 'a moment needs a time, ::moment[0:07.1], or step=');
      if (!d.rest) throw new StorySyntaxError(line, d.restCol, 'a moment needs a short title after the directive');
      const until = attrs.get('until');
      const by = attrs.get('by')?.value;
      return {
        type: 'moment',
        id: id(`m-${target.at ?? `s${target.step}`}`),
        line,
        end: line,
        target,
        title: rest(),
        children: [],
        ...(until ? { until: parseStoryTime(until.value, line, until.column) } : {}),
        ...(by ? { by } : {}),
      };
    }
    case 'still': {
      const at = bracketTime();
      if (at === undefined) throw new StorySyntaxError(line, d.bracketCol, 'a still needs a time, ::still[0:07.4]');
      return { type: 'still', id: id(`s-${at}`), line, end: line, at, ...(d.rest ? { caption: d.rest.slice(0, STORY_LIMITS.label) } : {}) };
    }
    case 'action': {
      if (!d.bracket?.trim()) throw new StorySyntaxError(line, d.bracketCol, 'an action needs a label, ::action[Jump to the failure]');
      const verb = attrs.get('do');
      if (verb && !['note', 'play', 'pause'].includes(verb.value))
        throw new StorySyntaxError(line, verb.column, 'do must be note, play or pause');
      const target = targetOf(attrs, line);
      if (!verb && target.at === undefined && target.step === undefined && !target.tab)
        throw new StorySyntaxError(line, d.attrsCol, 'an action needs seek=, step=, tab= or do=');
      const label = d.bracket.trim().slice(0, STORY_LIMITS.label);
      return { type: 'action', id: id(`a-${line}`), line, end: line, label, target, ...(verb ? { do: verb.value as 'note' } : {}) };
    }
    case 'note': {
      const at = bracketTime();
      if (at === undefined) throw new StorySyntaxError(line, d.bracketCol, 'a note needs a time, ::note[1:23]');
      if (!d.rest) throw new StorySyntaxError(line, d.restCol, 'a note needs one sentence');
      return { type: 'note', id: id(`n-${at}`), line, end: line, at, by: attrs.get('by')?.value ?? 'agent', inline: rest() };
    }
    default:
      return dataNode(d, line, attrs, id(`${d.name}-${line}`));
  }
}

function conditionOf(d: Directive, line: number): StoryCondition {
  const attrs = parseAttributes(d.attrs ?? '', line, d.attrsCol, ALLOWED.when ?? []);
  const when: StoryCondition = {};
  const from = attrs.get('from');
  const to = attrs.get('to');
  const step = attrs.get('step');
  const playing = attrs.get('playing');
  const side = attrs.get('side');
  if (from) when.from = parseStoryTime(from.value, line, from.column);
  if (to) when.to = parseStoryTime(to.value, line, to.column);
  if (step) {
    const range = /^(\d{1,4})(?:-(\d{1,4}))?$/.exec(step.value);
    if (!range) throw new StorySyntaxError(line, step.column, 'step must be an index or a range, step=14 or step=14-16');
    when.steps = [Number(range[1]), Number(range[2] ?? range[1])];
  }
  if (playing) {
    if (playing.value !== 'true' && playing.value !== 'false')
      throw new StorySyntaxError(line, playing.column, 'playing must be true or false');
    when.playing = playing.value === 'true';
  }
  if (side) when.side = side.value;
  if (Object.keys(when).length === 0) throw new StorySyntaxError(line, d.attrsCol, ':::when needs from=, to=, step=, playing= or side=');
  if (when.from !== undefined && when.to !== undefined && when.to <= when.from)
    throw new StorySyntaxError(line, to?.column ?? 1, 'to must come after from');
  return when;
}

/** Parses a story or throws the first error with its line and column. `lintStory` collects warnings as well. */
export function parseStory(source: string): StoryDoc {
  if (new TextEncoder().encode(source).length > STORY_LIMITS.bytes)
    throw new StorySyntaxError(1, 1, `a story is at most ${STORY_LIMITS.bytes / 1024} KiB`);
  const lines = source.replaceAll('\r\n', '\n').split('\n');
  const doc: StoryDoc = { follow: 'lyrics', nodes: [] };
  let moment: Extract<StoryNode, { type: 'moment' }> | undefined;
  let when: Extract<StoryNode, { type: 'when' }> | undefined;
  for (let index = frontMatter(lines, doc); index < lines.length; index += 1) {
    const line = index + 1;
    const raw = (lines[index] ?? '').trimEnd();
    if (raw.length > STORY_LIMITS.line)
      throw new StorySyntaxError(line, STORY_LIMITS.line + 1, `lines are at most ${STORY_LIMITS.line} characters`);
    if (!raw.trim()) continue;
    if (raw.trim() === ':::') {
      if (!when) throw new StorySyntaxError(line, 1, '::: closes a :::when, but none is open');
      when.end = line;
      when = undefined;
      continue;
    }
    const d = directiveOf(raw.trim(), line);
    const container = when ?? moment;
    if (d?.colons === 3) {
      if (d.name !== 'when') throw new StorySyntaxError(line, 4, 'only :::when opens a section');
      if (when) throw new StorySyntaxError(line, 1, 'a :::when cannot hold another :::when; close the first with :::');
      when = { type: 'when', id: `w-${line}`, line, end: line, when: conditionOf(d, line), children: [] };
      moment = undefined;
      doc.nodes.push(when);
      continue;
    }
    if (d && d.colons !== 2) throw new StorySyntaxError(line, 1, 'directives start with :: (or ::: for when)');
    const node = d
      ? leafOrBlock(d, line)
      : ({ type: 'text', id: `t-${line}`, line, end: line, inline: parseInline(raw.trim(), line, 1) } as const);
    if (node.type === 'verdict') {
      if (doc.verdict) throw new StorySyntaxError(line, 1, 'a story has at most one verdict');
      if (container) throw new StorySyntaxError(line, 1, 'the verdict goes at the top, outside moments and :::when');
      doc.verdict = { result: node.result, text: node.text };
      continue;
    }
    if (node.type === 'moment' || node.type === 'note') {
      if (when) throw new StorySyntaxError(line, 1, `::${node.type} cannot go inside :::when; close it with ::: first`);
      moment = node.type === 'moment' ? node : undefined;
      doc.nodes.push(node);
      continue;
    }
    if (node.type === 'when') continue;
    // why: a moment owns the sentences, stills and actions under it; data blocks always stand on their own.
    if (
      container &&
      (node.type === 'text' || LEAF_TYPES.has(node.type)) &&
      !(moment && !when && /^(counter|chart|track)$/.test(node.type))
    ) {
      container.children.push(node);
      container.end = line;
      continue;
    }
    moment = undefined;
    doc.nodes.push(node);
  }
  if (when) throw new StorySyntaxError(when.line, 1, 'this :::when is never closed; end it with a line holding only :::');
  const count = doc.nodes.reduce((total, node) => total + 1 + ('children' in node ? node.children.length : 0), 0);
  if (count > STORY_LIMITS.nodes) throw new StorySyntaxError(1, 1, `a story holds at most ${STORY_LIMITS.nodes} blocks`);
  return doc;
}

/** Every problem a writer should fix: the first error (parsing stops there) and style warnings (long lines, order, ids). */
export function lintStory(source: string): StoryProblem[] {
  let doc: StoryDoc;
  try {
    doc = parseStory(source);
  } catch (error) {
    if (error instanceof StorySyntaxError) return [{ line: error.line, column: error.column, message: error.reason, severity: 'error' }];
    throw error;
  }
  const problems: StoryProblem[] = [];
  const ids = new Set<string>();
  let last = -1;
  const lines = source.split('\n');
  for (const node of doc.nodes) {
    if (ids.has(node.id))
      problems.push({
        line: node.line,
        column: 1,
        message: `id "${node.id}" is used twice; writers patch blocks by id`,
        severity: 'error',
      });
    ids.add(node.id);
    if (node.type === 'moment' && node.target.at !== undefined) {
      if (node.target.at < last)
        problems.push({ line: node.line, column: 1, message: 'moments read best in time order', severity: 'warning' });
      last = node.target.at;
    }
  }
  if (!doc.verdict) problems.push({ line: 1, column: 1, message: 'lead with a ::verdict line', severity: 'warning' });
  for (const [index, raw] of lines.entries())
    if (!raw.startsWith('::') && raw.length > STORY_LIMITS.sentence)
      problems.push({
        line: index + 1,
        column: STORY_LIMITS.sentence + 1,
        message: 'keep sentences short; split this line',
        severity: 'warning',
      });
  return problems.sort((a, b) => a.line - b.line);
}

/** `name:line:column: message`, the format editors and the lint command print. */
export const formatProblem = (name: string, problem: StoryProblem) =>
  `${name}:${problem.line}:${problem.column}: ${problem.severity}: ${problem.message}`;
