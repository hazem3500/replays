import { cancelPanelMotion } from './panel-motion.ts';
import { nearestStop, sheetStops, withResistance, type SheetStop, type SheetStops } from './phone-sheet.ts';

const STIFFNESS = 260;
const DAMPING = 26;
const SETTLE_DISTANCE = 0.5;
const SETTLE_SPEED = 8;
const MAX_STEP = 1 / 30;
const VELOCITY_WINDOW = 100;

/** Reads the panel's current layout: the stops it can rest at, and where it is now. */
function measure(shell: HTMLElement): { stops: SheetStops; height: number } | undefined {
  const inspector = shell.querySelector<HTMLElement>('.inspector');
  const workspace = shell.querySelector<HTMLElement>('.workspace');
  const stage = shell.querySelector<HTMLElement>('.player-stage');
  const handle = shell.querySelector<HTMLElement>('.sheet-handle');
  const tabs = shell.querySelector<HTMLElement>('.inspector-tabs');
  if (!inspector || !workspace || !stage || !handle || !tabs) return undefined;
  const ratio = Number.parseFloat(stage.style.getPropertyValue('--viewport-aspect')) || 16 / 10;
  const stops = sheetStops({
    available: inspector.offsetHeight + workspace.offsetHeight,
    chrome: workspace.offsetHeight - stage.offsetHeight,
    handle: handle.offsetHeight + tabs.offsetHeight,
    width: shell.clientWidth,
    ratio,
    screen: window.innerHeight,
  });
  return { stops, height: inspector.offsetHeight };
}

/** Writes the panel's height straight into the grid; the player takes the rest. */
function write(shell: HTMLElement, height: number) {
  shell.setAttribute('data-panel-sizing', '');
  shell.style.setProperty('grid-template-rows', `auto minmax(0, 1fr) ${height}px`);
}

/** The release velocity in px/s of the height: positive when the finger moved up. */
function releaseVelocity(samples: { y: number; time: number }[]) {
  const first = samples[0];
  const last = samples.at(-1);
  const span = first && last ? last.time - first.time : 0;
  return first && last && span > 0 ? ((first.y - last.y) / span) * 1000 : 0;
}

/** The samples within the velocity window, with `latest` appended. */
const recent = (samples: { y: number; time: number }[], latest: { y: number; time: number }) =>
  [...samples, latest].filter((sample) => latest.time - sample.time <= VELOCITY_WINDOW);

/** One step of the spring toward `goal`. */
function springStep(height: number, speed: number, goal: number, dt: number) {
  const next = speed + (STIFFNESS * (goal - height) - DAMPING * speed) * dt;
  return { height: height + next * dt, speed: next };
}

const settled = (height: number, speed: number, goal: number) =>
  Math.abs(goal - height) < SETTLE_DISTANCE && Math.abs(speed) < SETTLE_SPEED;

function clear(shell: HTMLElement) {
  shell.style.removeProperty('grid-template-rows');
  shell.removeAttribute('data-panel-sizing');
}

/**
 * The phone panel's drag and settle. `grab` takes over (cancelling any fold or spring in flight and starting from where
 * the panel is), `move` follows the finger 1:1, `release` carries the finger's velocity into a spring toward the stop it
 * lands on, and `settleTo` runs the same spring from rest. `commit` fires once the panel is at its stop.
 */
export function createSheetMotion(shell: HTMLElement, commit: (stop: SheetStop) => void) {
  let session: { stops: SheetStops; start: number; from: number; height: number } | undefined;
  let epoch = 0;
  let frame = 0;
  let samples: { y: number; time: number }[] = [];

  const halt = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    epoch += 1;
  };

  const finish = (stop: SheetStop) => {
    if (session) write(shell, session.stops[stop]);
    commit(stop);
    // why: the stop's height equals the resting layout, so inline rows go only after the commit has rendered.
    const mine = epoch;
    requestAnimationFrame(() => requestAnimationFrame(() => (mine === epoch ? clear(shell) : undefined)));
    session = undefined;
  };

  const spring = (target: SheetStop, velocity: number): void => {
    if (!session) return;
    const { stops } = session;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return finish(target);
    let last = performance.now();
    let speed = velocity;
    const step = (now: number) => {
      if (!session) return;
      const dt = Math.min(MAX_STEP, (now - last) / 1000);
      last = now;
      const goal = stops[target];
      const next = springStep(session.height, speed, goal, dt);
      speed = next.speed;
      session.height = next.height;
      write(shell, session.height);
      if (settled(session.height, speed, goal)) finish(target);
      else frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };

  const grab = (y: number) => {
    halt();
    cancelPanelMotion(shell);
    const read = measure(shell);
    if (!read) return false;
    session = { stops: read.stops, start: read.height, from: y, height: read.height };
    samples = [{ y, time: performance.now() }];
    write(shell, read.height);
    return true;
  };

  return {
    get active() {
      return session !== undefined;
    },
    grab,
    move(y: number) {
      if (!session) return;
      samples = recent(samples, { y, time: performance.now() });
      session.height = withResistance(session.start + (session.from - y), session.stops);
      write(shell, session.height);
    },
    release() {
      if (!session) return;
      const velocity = releaseVelocity(samples);
      spring(nearestStop(session.height, velocity, session.stops), velocity);
    },
    settleTo(target: SheetStop) {
      if (grab(0)) spring(target, 0);
    },
    destroy() {
      halt();
      session = undefined;
      clear(shell);
    },
  };
}

export type SheetMotion = ReturnType<typeof createSheetMotion>;
