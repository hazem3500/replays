import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { captureBody } from '../src/shared/network-bodies.ts';
import { compileRedaction } from '../src/shared/redaction.ts';
import { assertReplayBundle } from '../src/shared/replay.ts';
import { assertReviewSuite } from '../src/shared/review-suite.ts';
import { createDemoSeed, writeStable } from './demo-seed.mjs';

const DEFAULT_OUTPUT = resolve(import.meta.dirname, '..', 'demo-seed-output');
const CREATED_AT = '2026-10-26T12:00:00.000Z';

// why: `scale` stretches a run and `leadIn` holds its first frame, so the shared clock has real differences to show.
const SUITES = [
  {
    name: 'performance',
    title: 'Checkout performance',
    runs: [
      { side: 'before', label: 'Before', scale: 1.6 },
      { side: 'after', label: 'After', scale: 0.7 },
    ],
  },
  {
    name: 'design',
    title: 'Checkout design review',
    runs: [
      { side: 'before', label: 'Before', scale: 1 },
      { side: 'after', label: 'After', scale: 1.1 },
    ],
  },
  {
    name: 'browsers',
    title: 'Checkout across four browsers',
    runs: [
      { side: 'chrome', label: 'Chrome', scale: 0.9 },
      { side: 'firefox', label: 'Firefox', scale: 1.15, leadIn: 1200 },
      { side: 'safari', label: 'Safari', scale: 1.3, leadIn: 600 },
      { side: 'edge', label: 'Edge', scale: 1, leadIn: 2400 },
    ],
  },
  {
    // why: the same test failing then passing after the fix, so compare shows a real split between a red and a green run.
    name: 'coupon',
    title: 'Checkout coupon · before and after the fix',
    runs: [
      { side: 'failed', label: 'Before the fix', scale: 1, status: 'failed' },
      { side: 'passed', label: 'After the fix', scale: 0.92, status: 'passed', fixed: true },
    ],
  },
  {
    name: 'nightly',
    title: 'Checkout nightly',
    runs: [
      { side: 'run-1', label: 'Run 1', scale: 1 },
      { side: 'run-2', label: 'Run 2', scale: 1.05, leadIn: 400 },
      { side: 'run-3', label: 'Run 3', scale: 0.85 },
      { side: 'run-4', label: 'Run 4', scale: 1.4, leadIn: 1800 },
      { side: 'run-5', label: 'Run 5', scale: 0.75, leadIn: 900 },
      { side: 'run-6', label: 'Run 6', scale: 1.2 },
    ],
  },
];

/** Synthetic examples, not measurements: a slow run paints late and blocks longer. */
function syntheticPerformance(slow, leadIn) {
  return {
    supported: ['paint', 'largest-contentful-paint', 'longtask', 'event'],
    entries: [
      { at: leadIn + (slow ? 1700 : 540), kind: 'first-contentful-paint', value: slow ? 1700 : 540 },
      { at: leadIn + (slow ? 2900 : 880), kind: 'largest-contentful-paint', value: slow ? 2900 : 880 },
      { at: leadIn + 3200, kind: 'long-task', value: slow ? 310 : 62 },
      { at: leadIn + 4100, kind: 'slow-interaction', value: slow ? 380 : 96, eventType: 'click' },
    ],
  };
}

const EXPIRED = 'That demo code has expired. Your cart is still saved.';
const APPLIED = 'SPRING10 applied. You save $3.80.';
const COUPON_OK = JSON.stringify({
  code: 'SPRING10',
  discount: 380,
  cart: { id: 'cart_demo_42', subtotal: 3420 },
  requestId: 'req_demo_coupon',
});

/** The fixed run: the coupon request succeeds, the warning is gone and the page says the code applied. */
function applyFix(original) {
  const replay = original;
  replay.console = replay.console.filter((entry) => !entry.message.includes('coupon_expired'));
  for (const entry of replay.network) {
    if (entry.id !== 'checkout-coupon') continue;
    entry.status = 200;
    entry.statusText = 'OK';
    const size = new TextEncoder().encode(COUPON_OK).length;
    entry.responseBody = captureBody({ text: COUPON_OK, mimeType: 'application/json', size }, {}, { rules: compileRedaction({}) });
    for (const header of entry.responseHeaders) if (header.name === 'content-length') header.value = String(size);
  }
  const replace = (target) => {
    const node = target;
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string' && value === EXPIRED) node[key] = APPLIED;
      else replace(value);
    }
  };
  for (const event of replay.events) if (event.type === 3) replace(event.data);
  const pending = replay.events.filter((event) => event.type === 2).map((event) => event.data.node);
  while (pending.length) {
    const node = pending.pop();
    if (node.attributes?.id === 'coupon-result') node.attributes.class = 'ok';
    pending.push(...(node.childNodes ?? []));
  }
}

// why: the demo shows the practice the format docs ask for: the number a verdict is about is counted from where the
// comparison starts, and a whole-recording failure count is not added by habit.
const COUPON_FAILURES = {
  type: 'stat',
  label: 'Failed requests from the coupon step',
  count: 'network:failed',
  fromStep: 3,
  headline: true,
  better: 'lower',
};
const WARNINGS = { type: 'stat', label: 'Console warnings', count: 'console:warn', good: 'zero' };
const ORDER_STEP = {
  title: 'Order request',
  detail: 'The order goes through either way.',
  tab: 'network',
  filter: 'orders',
  step: 5,
};

/**
 * What each run says about itself, in the per-run format authors already write. The coupon runs disagree (a fail and a
 * pass, one step only the failing run has); only the faster performance run has an overview at all.
 */
const OVERVIEWS = {
  'coupon-failed': {
    version: 1,
    blocks: [
      {
        type: 'verdict',
        result: 'fail',
        title: 'Coupon SPRING10 is rejected as expired',
        detail: 'The cart is kept, the discount is not applied.',
      },
      {
        type: 'guide',
        steps: [
          {
            title: 'Coupon request',
            detail: 'Answers 422 with coupon_expired.',
            tab: 'network',
            filter: 'coupons',
            step: 3,
          },
          {
            title: 'Validation warning',
            detail: 'The page logs the rejected code.',
            tab: 'console',
            step: 4,
          },
          ORDER_STEP,
        ],
      },
      COUPON_FAILURES,
      WARNINGS,
    ],
  },
  'coupon-passed': {
    version: 1,
    blocks: [
      {
        type: 'verdict',
        result: 'pass',
        title: 'Coupon SPRING10 applies and saves $3.80',
        detail: 'The request succeeds and the warning is gone.',
      },
      {
        type: 'scorecard',
        baselineLabel: 'Before the fix',
        candidateLabel: 'After the fix',
        rows: [{ label: 'Checkout total', baseline: 34.2, candidate: 30.4, unit: '$', better: 'lower' }],
      },
      {
        type: 'guide',
        steps: [
          {
            title: 'Coupon request',
            detail: 'Answers 200 with the discount.',
            tab: 'network',
            filter: 'coupons',
            step: 3,
          },
          ORDER_STEP,
        ],
      },
      COUPON_FAILURES,
      WARNINGS,
    ],
  },
  'performance-after': {
    version: 1,
    blocks: [
      {
        type: 'verdict',
        result: 'pass',
        title: 'Checkout paints two seconds sooner',
        detail: 'Synthetic example values, not measurements.',
      },
      {
        type: 'scorecard',
        baselineLabel: 'Before',
        candidateLabel: 'After',
        rows: [
          { label: 'Largest paint', baseline: 2900, candidate: 880, unit: 'ms', better: 'lower' },
          { label: 'First paint', baseline: 1700, candidate: 540, unit: 'ms', better: 'lower' },
          { label: 'Longest task', baseline: 310, candidate: 62, unit: 'ms', better: 'lower' },
        ],
      },
      {
        type: 'guide',
        steps: [
          { title: 'First paint', tab: 'performance', step: 0 },
          { title: 'Coupon request', tab: 'network', filter: 'coupons', step: 3 },
        ],
      },
      { type: 'stat', label: 'Requests', count: 'network:*' },
    ],
  },
};

/** Puts the run's label on the recorded shop's name, so each tile shows which run it is. */
function relabel(root, label) {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    if (typeof node.textContent === 'string') {
      const text = node.textContent.replace('Pinecone Goods', `Pinecone · ${label}`);
      node.textContent = text.replace('PINECONE GOODS', `PINECONE · ${label.toUpperCase()}`);
    }
    pending.push(...(node.childNodes ?? []));
  }
}

const authoredOverview = (name) => (OVERVIEWS[name] ? { overview: structuredClone(OVERVIEWS[name]) } : {});

function variant(source, suite, { side, label, scale, leadIn = 0, fixed = false }) {
  const replay = structuredClone(source);
  const at = (value) => leadIn + Math.round(value * scale);
  replay.meta.id = `demo-compare-${suite.name}-${side}`;
  replay.meta.title = `${suite.title} · ${label}`;
  replay.meta.tags = ['demo', 'synthetic', 'comparison', suite.name, side];
  replay.meta.capturedAt = CREATED_AT;
  replay.meta.duration = at(source.meta.duration);
  const start = source.events[0].timestamp;
  // invariant: the first full snapshot stays at the start, so a lead-in is idle time on the recorded page.
  for (const [index, event] of replay.events.entries()) event.timestamp = start + (index === 0 ? 0 : at(event.timestamp - start));
  for (const step of replay.steps) step.at = at(step.at);
  for (const entry of replay.console) entry.at = at(entry.at);
  for (const entry of replay.network) {
    entry.at = at(entry.at);
    entry.duration = Math.round(entry.duration * scale);
    // why: every run is its own recording, so its requests carry their own ids.
    for (const header of [...entry.requestHeaders, ...entry.responseHeaders])
      if (header.name === 'x-request-id') header.value = `${header.value}_${suite.name}_${side}`;
  }
  if (fixed) applyFix(replay);
  replay.performance =
    suite.name === 'design' || suite.name === 'coupon' ? { supported: [], entries: [] } : syntheticPerformance(scale > 1.2, leadIn);
  replay.context.fields = {
    ...replay.context.fields,
    demo: true,
    fictional: true,
    comparison: suite.name,
    variant: side,
    performanceValues: 'synthetic examples, not measurements',
  };
  for (const event of replay.events) if (event.type === 2) relabel(event.data.node, label);
  Object.assign(replay, authoredOverview(`${suite.name}-${side}`));
  assertReplayBundle(replay);
  return replay;
}

/** Five suites (2, 2, 4, 2 and 6 runs) of the demo checkout, for comparing recordings in the viewer. */
export function createComparisonSeed() {
  const source = createDemoSeed().replays.find((replay) => replay.meta.id === 'demo-seed-checkout-error');
  if (!source) throw new Error('The demo seed has no checkout recording');
  const replays = [];
  const suites = SUITES.map((suite) => {
    const runs = suite.runs.map((run, index) => {
      const replay = variant(source, suite, run);
      replays.push(replay);
      return {
        id: `${run.side}-run`,
        sequence: index + 1,
        label: run.label,
        status: run.status ?? 'passed',
        startedAt: CREATED_AT,
        finishedAt: '2026-10-26T12:01:00.000Z',
        replayId: replay.meta.id,
      };
    });
    const record = { version: 1, id: `demo-compare-${suite.name}`, title: suite.title, createdAt: CREATED_AT, runs };
    assertReviewSuite(record);
    return record;
  });
  return { replays, suites };
}

/** Adds the comparison suites next to the demo seed's output (`sample/` and `data/_suites/`); identical files stay. */
export async function writeComparisonSeed(outputDir = DEFAULT_OUTPUT) {
  const output = resolve(outputDir);
  const { replays, suites } = createComparisonSeed();
  for (const replay of replays) await writeStable(join(output, 'sample', `${replay.meta.id}.json`), replay);
  for (const suite of suites) await writeStable(join(output, 'data', '_suites', `${suite.id}.json`), suite);
  return { output, replays: replays.length, suites: suites.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const index = args.indexOf('--output');
  try {
    const usage = 'usage: node scripts/demo-comparison-seed.mjs [--output <directory>]';
    if (args.length && (index !== 0 || args.length !== 2)) throw new Error(usage);
    console.log(JSON.stringify(await writeComparisonSeed(index === 0 ? args[1] : undefined), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
