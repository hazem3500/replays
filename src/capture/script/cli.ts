import { PRODUCT_SLUG } from '../../shared/brand.ts';
import { parsePeopleFlags } from '../../shared/people.ts';
import { assertReplayId, assertReplayTags } from '../../shared/replay.ts';
import { SourceProviders } from '../../shared/source-providers.ts';
import { flagMap, profileFlag } from '../bundle-io.ts';
import { privacyFlag } from '../capture-privacy.ts';
import { networkFlag } from '../capture-settings.ts';
import { assertCaptureUrl } from '../capture-steps.ts';
import { parseViewport } from '../capture.ts';
import { createTerminal, reportCliFailure, type Terminal } from '../terminal.ts';
import { loadRecordingScript } from './loader.ts';
import { redactOutputText } from './redact.ts';
import { runRecordingScript, type HelperFactory } from './runner.ts';
import type { CaseRunResult, RunScriptOptions, RunScriptResult, SideTarget } from './types.ts';

const p = PRODUCT_SLUG;

export const RUN_USAGE = `usage: ${p} run <file.rec.ts> [options]

Run a programmable TypeScript recording script locally and compute each case's pass or fail verdict from its checks.

  <file.rec.ts>            recording script whose default export is { title, cases }
  --side <spec>            main, pr, both (from script sides or --origin), or name=https://origin (repeatable)
  --origin <name=url>      origin URL for a named side (repeatable, e.g. --origin main=https://...)
  --only <case>            run only this case id (repeatable; updates the same suite and result.json)
  --suite <id>             suite id to register or update (with --upload or --upload-url)
  --state <file|name=file> Playwright storage state file; pass b=path or side:b=path for secondary sessions (repeatable)
  --output <dir>           output directory (default: replays-run/<suite-or-script-id>)
  --viewport <WxH>         default 1440x900
  --privacy <mode>         inputs-masked (default), visible, text-masked, interface-visible, masked
  --hide <selector>        hide matching elements from the first frame (repeatable)
  --network <mode>         headers (default), off, or bodies
  --performance            keep performance timings (default: on)
  --no-performance         omit performance timings
  --video                  also record session.mp4 (needs ffmpeg)
  --headed                 show the browser window
  --concurrency <n>        parallel cases at once, default 3 (cases with timing: true always run alone)
  --helpers <name>         load an optional app helper module (for example: focus)
  --profile <id>           replay profile id
  --source <p:ref>         source link such as github:owner/repo#12 (repeatable)
  --tag <tag>              replay tag (repeatable)
  --person <spec>          role:email[:handle=value] (repeatable)
  --config <file>          replays.config.* whose redaction rules apply
  --upload                 upload recordings to the configured server and update the suite
  --upload-url <url>       upload recordings to <server>/api/replays
  --server <name>          saved server name for --upload
  --header-file <file>     JSON file of upload headers
  --login                  start sign-in before uploading
  --rerecord               re-record cases that already passed on the server
  --json                   print one JSON result object on stdout

Each case is { id, title, timing?, setup?, run, cleanup? }. run gets page, origin, side, data (what setup returned),
step(label, fn), expect.requests(pattern, { from, to }).count(n | { min, max }), expect.text(locator, text),
expect.timing(fromStep, toStep, { max }), until(fn), session(name), open(path), shot(name) and helpers.
Pass or fail comes only from the expect checks. The README section "Program a recording" has a full example.`;

const BOOLEAN_FLAGS = new Set(['json', 'video', 'headed', 'upload', 'login', 'performance', 'no-performance', 'rerecord']);

function splitKeyValue(spec: string, flag: string): readonly [string, string] {
  const at = spec.indexOf('=');
  if (at < 1 || at === spec.length - 1) throw new Error(`${flag} expects name=value, got "${spec}"`);
  return [spec.slice(0, at), spec.slice(at + 1)] as const;
}

function parseSidesFlags(sideValues: readonly string[], originValues: readonly string[]) {
  const explicitSides: SideTarget[] = [];
  const selection: string[] = [];
  const origins: Record<string, string> = {};
  for (const raw of originValues) {
    const [name, origin] = splitKeyValue(raw, '--origin');
    assertCaptureUrl(origin, `--origin ${name}`);
    origins[name] = origin;
  }
  for (const raw of sideValues) {
    if (raw.includes('=')) {
      const [name, origin] = splitKeyValue(raw, '--side');
      assertCaptureUrl(origin, `--side ${name}`);
      explicitSides.push({ name, origin });
    } else if (raw === 'both') {
      selection.push('main', 'pr');
    } else {
      selection.push(raw);
    }
  }
  return { explicitSides, origins, ...(selection.length ? { sideSelection: selection } : {}) };
}

function parseStateFlags(stateValues: readonly string[]) {
  let defaultState: string | undefined;
  const sessionStates: Record<string, string> = {};
  for (const raw of stateValues) {
    const at = raw.indexOf('=');
    if (at > 0 && at < raw.length - 1) {
      sessionStates[raw.slice(0, at)] = raw.slice(at + 1);
    } else {
      defaultState = raw;
    }
  }
  return { ...(defaultState ? { defaultState } : {}), sessionStates };
}

function splitScriptArg(argv: string[]): { readonly scriptPath: string; readonly flags: string[] } {
  let scriptPath: string | undefined;
  const flags: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token) continue;
    if (token === '--') continue;
    if (token.startsWith('--')) {
      flags.push(token);
      if (!BOOLEAN_FLAGS.has(token.slice(2))) {
        const next = argv[index + 1];
        if (next !== undefined) {
          flags.push(next);
          index += 1;
        }
      }
      continue;
    }
    if (scriptPath) throw new Error(`unexpected argument: ${token}`);
    scriptPath = token;
  }
  if (!scriptPath) throw new Error(`required: <file.rec.ts> (run \`${p} run --help\` for options)`);
  return { scriptPath, flags };
}

type Flags = ReturnType<typeof flagMap>;

function parsePerformance(booleans: Flags['booleans']): boolean | undefined {
  if (booleans.has('no-performance')) return false;
  return booleans.has('performance') ? true : undefined;
}

/** What to record and how: viewport, privacy, network, video and the replay's metadata. */
function recordingFlags({ values, lists, booleans }: Flags) {
  const tags = lists.tag ?? [];
  if (tags.length) assertReplayTags(tags, '--tag');
  const profile = profileFlag(values);
  const providers = new SourceProviders();
  const privacy = privacyFlag(values.privacy);
  const network = networkFlag(values.network);
  const performance = parsePerformance(booleans);
  return {
    viewport: parseViewport(values.viewport),
    ...(privacy ? { privacy } : {}),
    hide: lists.hide ?? [],
    ...(network ? { network } : {}),
    ...(performance === undefined ? {} : { performance }),
    video: booleans.has('video'),
    headed: booleans.has('headed'),
    ...(values.config ? { configFile: values.config } : {}),
    ...(profile ? { profile } : {}),
    sources: (lists.source ?? []).map((spec) => providers.parse(spec)),
    tags,
    people: parsePeopleFlags(lists.person ?? []),
  };
}

/** Where recordings go: the server, its headers and sign-in. */
function uploadFlags({ values, booleans }: Flags) {
  const uploadUrl = values['upload-url'];
  if (booleans.has('login') && !booleans.has('upload') && !uploadUrl) throw new Error('--login requires --upload or --upload-url');
  return {
    upload: booleans.has('upload'),
    ...(uploadUrl ? { uploadUrl } : {}),
    ...(values.server ? { serverName: values.server } : {}),
    ...(values['header-file'] ? { headerFile: values['header-file'] } : {}),
    login: booleans.has('login'),
  };
}

/** Parses `replays run <file.rec.ts> [options]` arguments without touching the browser or network. */
export function parseRunArgs(argv: string[]): RunScriptOptions {
  const { scriptPath, flags } = splitScriptArg(argv);
  const parsed = flagMap(flags, BOOLEAN_FLAGS);
  const { values, lists, booleans } = parsed;
  const concurrency = values.concurrency === undefined ? 3 : Number(values.concurrency);
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('--concurrency must be a positive integer');
  const suiteId = values.suite ? assertReplayId(values.suite) : undefined;
  return {
    scriptPath,
    ...parseSidesFlags(lists.side ?? [], lists.origin ?? []),
    only: lists.only ?? [],
    ...(suiteId ? { suiteId } : {}),
    ...parseStateFlags(lists.state ?? []),
    ...(values.output ? { output: values.output } : {}),
    ...recordingFlags(parsed),
    concurrency,
    ...uploadFlags(parsed),
    rerecord: booleans.has('rerecord'),
    ...(values.helpers ? { helpersName: values.helpers } : {}),
    json: booleans.has('json'),
  };
}

async function resolveHelperFactory(name: string | undefined): Promise<HelperFactory | undefined> {
  if (!name) return undefined;
  if (name === 'focus') {
    const mod = await import('./focus-helpers.ts');
    return (page, origin) => ({ ...mod.createFocusHelpers(page, origin) });
  }
  throw new Error(`unknown --helpers module "${name}" (supported: focus)`);
}

function formatCaseLine(out: Terminal, item: CaseRunResult): string {
  const mark = item.verdict === 'passed' ? out.green('✓') : out.red('✗');
  const sideNotes = item.sides.map((side) => `${side.side}:${side.verdict}`).join(' ');
  const failures = item.sides.flatMap((side) => (side.error ? [`${side.side}: ${side.error}`] : []));
  const detail = failures.length ? `\n      ${out.dim(failures.join(' | '))}` : '';
  return `  ${mark} ${item.id.padEnd(24)} ${sideNotes}${detail}`;
}

function printSummary(out: Terminal, result: RunScriptResult): void {
  const lines = [
    ...(out.fancy ? [out.header(), ''] : []),
    `${result.title} (${result.sides.join(', ')})`,
    ...result.cases.map((item) => formatCaseLine(out, item)),
    ...(result.warnings.length ? ['', ...result.warnings.map((warning) => `  warning: ${warning}`)] : []),
    ...(result.suite?.url ? ['', `Suite: ${out.link(result.suite.url)}`] : []),
  ];
  process.stdout.write(`${lines.join('\n')}\n`);
}

/** `replays run <file.rec.ts> [options]` CLI entry point. */
export async function runScriptCli(argv: string[], env: NodeJS.ProcessEnv = {}): Promise<void> {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(`${RUN_USAGE}\n`);
    return;
  }
  const json = argv.includes('--json');
  try {
    const options = parseRunArgs(argv);
    const spec = await loadRecordingScript(options.scriptPath);
    const helperFactory = await resolveHelperFactory(options.helpersName);
    const result = await runRecordingScript(spec, options, {
      env,
      ...(helperFactory ? { helperFactory } : {}),
      onCaseStart: (item) => process.stderr.write(`${item.id}: started\n`),
      onCaseFinish: (item) => process.stderr.write(`${item.id}: ${item.verdict}\n`),
    });
    const out = createTerminal({ env, stream: process.stdout, json });
    if (json) process.stdout.write(`${JSON.stringify(result)}\n`);
    else printSummary(out, result);
    if (!result.success) process.exitCode = 1;
  } catch (error) {
    const clean = error instanceof Error ? new Error(redactOutputText(error.message)) : new Error(redactOutputText(String(error)));
    process.exitCode = reportCliFailure(clean, { env, stream: process.stderr, json });
  }
}
