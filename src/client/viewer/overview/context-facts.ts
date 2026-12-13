import type { ReplayContext } from '../../../shared/context.ts';
import type { ReplayBundle } from '../../../shared/replay.ts';
import { signalsOf } from '../context-fields.ts';

/** One headline value of a recording's context, the unit the Overview strip shows and compare diffs. */
export interface ContextFact {
  key: string;
  label: string;
  value: string;
  mono?: boolean;
}

const short = (commit: string) => commit.slice(0, 7);

type FactBundle = Pick<ReplayBundle, 'meta' | 'context'>;

const FIELD_KEYS = {
  browser: /^(browsers?|browser[_-]?(name|version)?|user[_-]?agent)$/i,
  user: /^(user|users?[_-]?(name|email|id)|email|account|uploaded[_-]?by)$/i,
  org: /^(org|orgs|organi[sz]ation|org[_-]?(name|id)|tenant|workspace|company)$/i,
  flags: /^(feature[_-]?)?(flags?|toggles?)$/i,
  branch: /^(branch|git[_-]?branch|ref)$/i,
};

const scalar = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : undefined);

/** The first top-level field whose key matches `pattern`: its schema title (else a plain label) and its value. */
function field(fields: Record<string, unknown> | undefined, pattern: RegExp) {
  const key = Object.keys(fields ?? {}).find((name) => pattern.test(name));
  return key === undefined ? undefined : { key, value: fields?.[key] };
}

/** Flags as the names that are on: `{ a: true, b: false }` or signal entries; `none on` when every one is off. */
function flagsText(value: unknown) {
  let on: string[] | undefined;
  if (Array.isArray(value)) {
    const signals = signalsOf(value);
    on = signals?.filter((signal) => signal.state === 'enabled').map((signal) => signal.label ?? signal.key);
  } else if (value && typeof value === 'object') {
    on = Object.entries(value)
      .filter(([, state]) => state === true)
      .map(([name]) => name);
  }
  if (!on) return undefined;
  return on.length ? on.toSorted().join(', ') : 'none on';
}

function browserText(value: unknown) {
  const text = Array.isArray(value) ? value.map(scalar).filter(Boolean).join(', ') : scalar(value);
  if (!text) return undefined;
  const agent = /(Edg|Firefox|Chrome|Version)\/(\d+)/.exec(text);
  if (!agent) return text;
  return `${agent[1] === 'Edg' ? 'Edge' : agent[1] === 'Version' ? 'Safari' : agent[1]} ${agent[2]}`;
}

/** The page the recording is of, without its query string or fragment. */
function pageText(url: string) {
  try {
    const { host, pathname } = new URL(url);
    return `${host}${pathname === '/' ? '' : pathname}`;
  } catch {
    return undefined;
  }
}

/** The pull request a recording belongs to (`#42`) from its sources; `main` only when a field says so. */
function changeText(context: ReplayContext | undefined) {
  const pull = context?.sources?.find((source) => source.ref && /#\d+$/.test(source.ref));
  if (pull?.ref) return { label: 'Change', value: `#${/#(\d+)$/.exec(pull.ref)?.[1]}` };
  const branch = field(context?.fields, FIELD_KEYS.branch);
  const name = scalar(branch?.value);
  return name ? { label: 'Branch', value: name } : undefined;
}

/**
 * The values worth a glance, from what the recording itself carries: the page and viewport from its meta, then app,
 * environment, build, branch or pull request, browser, user, organization, flags and test from its context. Nothing
 * is scraped; a value absent from the bundle is simply not shown. The full context stays one expand away.
 */
export function contextFacts(bundle: FactBundle | undefined): ContextFact[] {
  if (!bundle) return [];
  const { meta, context } = bundle;
  const { app, test, fields } = context ?? {};
  const page = meta.url ? pageText(meta.url) : undefined;
  const change = changeText(context);
  const pick = (pattern: RegExp, text: (value: unknown) => string | undefined) => {
    const found = field(fields, pattern);
    return found ? text(found.value) : undefined;
  };
  const browser = pick(FIELD_KEYS.browser, browserText);
  const user = pick(FIELD_KEYS.user, scalar);
  const org = pick(FIELD_KEYS.org, scalar);
  const flags = pick(FIELD_KEYS.flags, flagsText);
  const sameOrigin = Boolean(app?.origin && page && app.origin.endsWith(`//${page.split('/')[0]}`));
  const facts: Array<ContextFact | undefined> = [
    page ? { key: 'url', label: 'Page', value: page, mono: true } : undefined,
    meta.viewport?.width
      ? { key: 'viewport', label: 'Viewport', value: `${meta.viewport.width}\u00d7${meta.viewport.height}`, mono: true }
      : undefined,
    browser ? { key: 'browser', label: 'Browser', value: browser } : undefined,
    app?.name ? { key: 'app', label: 'App', value: app.name } : undefined,
    app?.environment ? { key: 'environment', label: 'Environment', value: app.environment } : undefined,
    app?.version ? { key: 'version', label: 'Version', value: app.version, mono: true } : undefined,
    app?.commit ? { key: 'commit', label: 'Commit', value: short(app.commit), mono: true } : undefined,
    change ? { key: 'change', label: change.label, value: change.value, mono: true } : undefined,
    app?.origin && !sameOrigin ? { key: 'origin', label: 'Origin', value: app.origin, mono: true } : undefined,
    user ? { key: 'user', label: 'User', value: user } : undefined,
    org ? { key: 'org', label: 'Org', value: org } : undefined,
    flags ? { key: 'flags', label: 'Flags', value: flags } : undefined,
    test?.suite ? { key: 'suite', label: 'Suite', value: test.suite } : undefined,
    test?.case ? { key: 'case', label: 'Case', value: test.case } : undefined,
  ];
  return facts.filter((fact) => fact !== undefined);
}

/**
 * Keys whose value is not the same in every compared recording: a fact one side lacks counts as different, so a
 * baseline without a version still marks the run that has one. Alone, or beside recordings with no context at all,
 * nothing differs: there is nothing to compare against.
 */
export function differingKeys(own: readonly ContextFact[], peers: ReadonlyArray<readonly ContextFact[]>): ReadonlySet<string> {
  const differing = new Set<string>();
  for (const peer of peers) {
    if (!peer.length) continue;
    const theirs = new Map(peer.map((fact) => [fact.key, fact.value]));
    const mine = new Map(own.map((fact) => [fact.key, fact.value]));
    for (const key of new Set([...mine.keys(), ...theirs.keys()])) if (mine.get(key) !== theirs.get(key)) differing.add(key);
  }
  return differing;
}
