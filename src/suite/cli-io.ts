import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { flagMap } from '../capture/bundle-io.ts';
import { ReviewSuiteHttpError } from '../capture/review-suite.ts';
import { createTerminal, failureHint, type Terminal } from '../capture/terminal.ts';
import { PRODUCT_SLUG } from '../shared/brand.ts';
import { assertOverview, type OverviewSpec, redactOverview } from '../shared/overview.ts';
import { assertReplayId } from '../shared/replay.ts';
import { assertFocus, type FocusMarker, parseFocusSpec } from '../shared/run-focus.ts';
import { assertSummary, MAX_GROUP_LENGTH, MAX_TARGET_LENGTH, type ReviewRunStatus } from '../shared/review-suite.ts';
import { RUN_ID_PATTERN } from './plan.ts';

export class UsageError extends Error {
  readonly exitCode = 2;
}

const CONNECTION = ['server', 'upload-url', 'header-file'];

export interface Parsed {
  positionals: string[];
  values: Record<string, string>;
  lists: Record<string, string[]>;
  booleans: Set<string>;
}

export interface ParseSpec {
  command: string;
  positionals: number;
  values?: string[];
  booleans?: string[];
}

export function parse(argv: string[], spec: ParseSpec): Parsed {
  const booleans = new Set(['json', ...(spec.booleans ?? [])]);
  const split = argv.findIndex((token) => token.startsWith('--') && token !== '--');
  const head = split === -1 ? argv : argv.slice(0, split);
  const positionals = head.filter((token) => token !== '--');
  if (positionals.length !== spec.positionals)
    throw new UsageError(
      `${PRODUCT_SLUG} suite ${spec.command} takes ${spec.positionals} argument${spec.positionals === 1 ? '' : 's'}, got ${positionals.length}; see \`${PRODUCT_SLUG} suite --help\``,
    );
  const known = new Set([...booleans, ...(spec.values ?? []), ...CONNECTION]);
  const parsed = flagMap(split === -1 ? [] : argv.slice(split), booleans);
  for (const name of [...Object.keys(parsed.values), ...parsed.booleans])
    if (!known.has(name)) throw new UsageError(`unknown option --${name} for suite ${spec.command}; see \`${PRODUCT_SLUG} suite --help\``);
  return { positionals, ...parsed };
}

/** Plain text, or `@file` for the file's text. */
export async function textArgument(raw: string | undefined, name: string): Promise<string | undefined> {
  if (raw === undefined) return undefined;
  let text = raw;
  if (raw.startsWith('@')) {
    try {
      text = await readFile(resolve(raw.slice(1)), 'utf8');
    } catch {
      throw new UsageError(`${name}: cannot read ${raw.slice(1)}`);
    }
  }
  text = text.replace(/\r\n/g, '\n').trim();
  try {
    assertSummary(text, name);
  } catch {
    throw new UsageError(
      `${name} must be 1 to 4000 characters of plain text without control characters (paragraphs split by blank lines and "- " bullet lines)`,
    );
  }
  return text;
}

/**
 * Repeated `--focus` values: `panel:pattern # note` specs, or `@file` with a JSON list of markers or one spec per line
 * (blank and `//` lines skipped). `none` alone clears the run's markers; no flag at all keeps them.
 */
export async function focusArgument(raw: string[] | undefined): Promise<FocusMarker[] | undefined> {
  if (!raw?.length) return undefined;
  if (raw.length === 1 && raw[0] === 'none') return [];
  const markers: unknown[] = [];
  for (const item of raw) {
    if (!item.startsWith('@')) {
      markers.push(focusMarker(item));
      continue;
    }
    let text: string;
    try {
      text = await readFile(resolve(item.slice(1)), 'utf8');
    } catch {
      throw new UsageError(`--focus: cannot read ${item.slice(1)}`);
    }
    if (text.trimStart().startsWith('[')) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new UsageError(`--focus: ${item.slice(1)} is not valid JSON`);
      }
      if (!Array.isArray(parsed)) throw new UsageError(`--focus: ${item.slice(1)} must hold a list of markers`);
      markers.push(...parsed.map((entry) => (typeof entry === 'string' ? focusMarker(entry) : entry)));
    } else {
      const lines = text.split(/\r?\n/).map((line) => line.trim());
      markers.push(...lines.filter((line) => line && !line.startsWith('//')).map(focusMarker));
    }
  }
  try {
    assertFocus(markers, '--focus');
    return markers;
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

function focusMarker(spec: string): FocusMarker {
  try {
    return parseFocusSpec(spec);
  } catch (error) {
    throw new UsageError(`--focus: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function need(values: Record<string, string>, name: string, command: string): string {
  const value = values[name];
  if (!value) throw new UsageError(`suite ${command} needs --${name}; see \`${PRODUCT_SLUG} suite --help\``);
  return value;
}

export function suiteId(value: string | undefined) {
  try {
    return assertReplayId(value ?? '');
  } catch {
    throw new UsageError('suite id must contain lowercase letters, digits and dashes (at most 80)');
  }
}

export function runId(value: string | undefined) {
  if (!value || !RUN_ID_PATTERN.test(value)) throw new UsageError('run id must contain letters, digits and hyphens (at most 80)');
  return value;
}

const STATUSES: readonly ReviewRunStatus[] = ['running', 'passed', 'failed', 'partial'];

export function status(value: string | undefined): ReviewRunStatus | undefined {
  if (value === undefined) return undefined;
  const found = STATUSES.find((item) => item === value);
  if (!found) throw new UsageError(`--status must be one of ${STATUSES.join(', ')}`);
  return found;
}

const MEASURE_MAX = 160;

function named(value: string | undefined, flag: string, max: number): string | undefined {
  if (value === undefined) return undefined;
  if (!value.trim() || value.length > max) throw new UsageError(`${flag} must be 1 to ${max} characters`);
  return value;
}

/** The grouping flags of a run; each is undefined when its flag was left out, so an update keeps what the run has. */
export function groupingFlags(values: Record<string, string>) {
  return {
    group: named(values.group, '--group', MAX_GROUP_LENGTH),
    target: named(values.target, '--target', MAX_TARGET_LENGTH),
    measure: named(values.measure, '--measure', MEASURE_MAX),
  };
}

export const baselineFlag = (values: Record<string, string>) => named(values.baseline, '--baseline', MAX_TARGET_LENGTH);

export function suiteHint(error: unknown): string | undefined {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof ReviewSuiteHttpError) {
    const { status: code } = error;
    if (code === 0) return 'Check the server address (`replays config`) and your network connection.';
    if (code === 401 || code === 403)
      return 'This account may not manage suites. Behind a sign-in proxy pass the host credentials with --header-file; otherwise run `replays login`.';
    if (code === 404) return 'Check the suite id with `replays suite list`.';
    if (code === 409) return 'A suite keeps its title, source and profile, and a run keeps its label and finished status; use a new id.';
    if (code === 400 || code === 413 || code === 422) return 'The server refused a field; the message says which.';
    if (code >= 500) return 'The server had a problem; try again in a moment.';
  }
  return failureHint(message);
}

export function report(error: unknown, json: boolean, env: NodeJS.ProcessEnv) {
  const message = error instanceof Error ? error.message : String(error);
  const hint = suiteHint(error);
  const term = createTerminal({ env, stream: process.stderr, json });
  if (term.fancy) process.stderr.write(`\n${term.failed(message)}${hint ? `\n  ${term.dim(`→ ${hint}`)}` : ''}\n`);
  else process.stderr.write(`${JSON.stringify({ success: false, error: message, ...(hint ? { hint } : {}) })}\n`);
  process.exitCode =
    typeof error === 'object' && error !== null && 'exitCode' in error && typeof error.exitCode === 'number' ? error.exitCode : 1;
}

export const print = (text: string) => process.stdout.write(`${text}\n`);
export const printJson = (value: Record<string, unknown>) => print(JSON.stringify({ success: true, ...value }));

export const seconds = (ms: number | undefined) => (ms === undefined ? '-' : `${(ms / 1000).toFixed(1)}s`);

export function firstLine(text: string | undefined, max = 60) {
  const line =
    (text ?? '')
      .split('\n')
      .find((part) => part.trim())
      ?.trim() ?? '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

const GOOD = new Set(['passed', 'Complete']);
const BAD = new Set(['failed', 'upload-failed', 'Failed']);
const WAITING = new Set(['running', 'Running', 'partial', 'Partial']);

export function paint(term: Terminal, state: string) {
  if (GOOD.has(state)) return term.green(state);
  if (BAD.has(state)) return term.red(state);
  return WAITING.has(state) ? term.yellow(state) : term.dim(state);
}

export interface Cell {
  text: string;
  shown?: string;
}

export function table(term: Terminal, header: string[], rows: Cell[][]) {
  const widths = header.map((name, column) => Math.max(name.length, ...rows.map((row) => row[column]?.text.length ?? 0)));
  const line = (cells: Cell[]) =>
    `  ${cells
      .map((cell, column) => (cell.shown ?? cell.text) + ' '.repeat(Math.max(0, (widths[column] ?? 0) - cell.text.length)))
      .join('  ')
      .trimEnd()}`;
  return [term.dim(line(header.map((name) => ({ text: name })))), ...rows.map(line)].join('\n');
}

/**
 * `--overview @file` with the Overview spec as JSON (src/shared/overview.ts). `none` clears the run's spec; no flag at
 * all keeps it. Human text in the spec is redacted before it leaves the machine.
 */
export async function overviewArgument(raw: string | undefined): Promise<OverviewSpec | undefined> {
  if (!raw) return undefined;
  if (raw === 'none') return { version: 1, blocks: [] };
  if (!raw.startsWith('@')) throw new UsageError('--overview takes @file (JSON) or none');
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(resolve(raw.slice(1)), 'utf8'));
  } catch {
    throw new UsageError(`--overview: ${raw.slice(1)} is missing or not valid JSON`);
  }
  try {
    assertOverview(parsed, '--overview');
    return redactOverview(parsed);
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}
