import { Replayer } from 'rrweb';

import { withDottedMasks } from '../../shared/mask-display.ts';
import type { ReplayBundle } from '../../shared/replay.ts';
import { isRecord } from '../../shared/validate.ts';
import { withoutForeignMediaEvents } from './media-events.ts';
import { rrwebEvents } from './rrweb-wire.ts';

const INCREMENTAL = 3;
const CUSTOM = 5;
const MUTATION = 0;
const MOUSE_MOVE = 1;
const SEEK_MARK = 'replays-seek';

type ReplayerConfig = ConstructorParameters<typeof Replayer>[1];
type ApplyStep = 'applyIncremental' | 'rebuildFullSnapshot';

/**
 * The rrweb player every Replays surface mounts (viewer, comparison, scrubber preview, stills, video export).
 * Playback leaves the recording as recorded: rrweb edits the events it applies (it drops the removals of a mutation
 * whose nodes are already gone, rewrites snapshot styles, and stores a delay on every event), so one pass used to
 * change what every later pass, and every other player on the same recording, drew.
 */
export function createReplayer(events: ReplayBundle['events'], config: ReplayerConfig): Replayer {
  // why: rrweb stores each event's delay on the event itself; players sharing a recording must not share delays.
  const own = withoutForeignMediaEvents(withDottedMasks(events)).map((event) => ({ ...event }));
  const replayer = new Replayer(rrwebEvents(own), config);
  let fastForwardedTo: unknown;
  replaceStep(replayer, 'rebuildFullSnapshot', withOwnData);
  replaceStep(replayer, 'applyIncremental', (event, fastForward) => {
    fastForwardedTo = fastForward === true ? event : undefined;
    return isRecord(event) && isRecord(event.data) && event.data.source === MUTATION ? withOwnData(event) : event;
  });
  replayer.on('flush', () => {
    const last = replayer.service.state.context.lastPlayedEvent;
    const seekedTo = fastForwardedTo;
    fastForwardedTo = undefined;
    if (!last || last !== seekedTo || last.type !== INCREMENTAL || last.data.source !== MOUSE_MOVE) return;
    /* why: rrweb resumes a pointer move from its first position, right while it plays but about half a second
     * early after a seek that ended on one; the next forward seek then applied the events in between a second time. */
    replayer.service.send({
      type: 'CAST_EVENT',
      payload: { event: { type: CUSTOM, data: { tag: SEEK_MARK, payload: null }, timestamp: last.timestamp } },
    });
  });
  return replayer;
}

/** The event with a copy of its payload, so whatever rrweb writes while applying it never reaches the recording. */
function withOwnData(event: unknown) {
  return isRecord(event) ? { ...event, data: structuredClone(event.data) } : event;
}

/**
 * Hands one of rrweb's internal apply steps the event `prepare` returns instead of the recorded one.
 * invariant: a Replayer without the step is an rrweb this guard does not know; mounting it would bring the edits back.
 */
function replaceStep(replayer: Replayer, step: ApplyStep, prepare: (event: unknown, fastForward: unknown) => unknown) {
  const original: unknown = Reflect.get(replayer, step);
  if (typeof original !== 'function') throw new Error(`rrweb Replayer has no ${step}; playback would edit the recording`);
  Reflect.set(replayer, step, (event: unknown, fastForward: unknown) => {
    Reflect.apply(original, replayer, [prepare(event, fastForward), fastForward]);
  });
}
