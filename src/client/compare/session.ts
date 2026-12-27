import type { ReplayBundle } from '../../shared/replay.ts';
import { playerOptions, ReplayController } from '../player.ts';
import { alignSteps } from './step-align.ts';
import { SharedClock } from './clock.ts';
import { SharedPlayer } from './shared-player.ts';
import { type CompareTile, isLoaded, type LoadedTile } from './tiles.ts';

/**
 * The recordings of one comparison: a controller per recording (made once, so a tile that moves between layouts
 * keeps its player), the shared clock that drives them, and the viewer's player scoped to the focused one.
 */
export class CompareSession {
  readonly clock = new SharedClock();
  readonly player: SharedPlayer;
  private readonly controllers = new Map<string, { bundle: ReplayBundle; controller: ReplayController }>();
  private readonly views = new Map<string, { controller: ReplayController; player: SharedPlayer }>();
  private aligned: readonly ReplayBundle[] = [];
  private alignedIds: readonly string[] = [];
  private readonly failures = new Map<string, string>();
  private readonly failureListeners = new Set<() => void>();

  /** invariant: at least one tile has loaded (the viewer waits for that before it compares). */
  constructor(tiles: readonly CompareTile[], focus: string) {
    const ready = tiles.filter(isLoaded);
    const first = ready.find((tile) => tile.id === focus) ?? ready[0];
    if (!first) throw new Error('A comparison needs a loaded recording');
    for (const tile of ready) this.clock.add(tile.id, this.controller(tile));
    this.player = new SharedPlayer(this.clock, this.controller(first), first.id);
    this.align(ready);
  }

  /** The recording's player, the same one for as long as its bundle is. */
  controller(tile: { id: string; bundle: ReplayBundle }) {
    const known = this.controllers.get(tile.id);
    if (known?.bundle === tile.bundle) return known.controller;
    const controller = new ReplayController(tile.bundle, playerOptions(tile.bundle));
    this.controllers.set(tile.id, { bundle: tile.bundle, controller });
    return controller;
  }

  /** A recording's own view of the clock, so its captions read its own time; the focused recording's is the viewer's. */
  playerFor(tile: { id: string; bundle: ReplayBundle }) {
    const controller = this.controller(tile);
    const known = this.views.get(tile.id);
    if (known?.controller === controller) return known.player;
    const player = new SharedPlayer(this.clock, controller, tile.id, 'tile');
    this.views.set(tile.id, { controller, player });
    return player;
  }

  /** The stage gained or lost recordings: the clock follows, and players already on stage carry on. */
  sync(tiles: readonly CompareTile[], scope?: string) {
    const ids = new Set(tiles.map((tile) => tile.id));
    const ready = tiles.filter(isLoaded);
    for (const tile of ready) this.clock.add(tile.id, this.controller(tile));
    // why: the new scoped player must exist before the old one leaves, or a zero duration resets the playhead.
    this.clock.setScope(scope);
    this.align(ready);
    for (const id of this.controllers.keys()) {
      if (ids.has(id)) continue;
      this.clock.remove(id);
      this.controllers.delete(id);
      this.views.delete(id);
    }
  }

  /** Lines the recordings up by the steps they share, recomputed only when the set of recordings changes. */
  private align(ready: readonly LoadedTile[]) {
    const bundles = ready.map((tile) => tile.bundle);
    const same = bundles.length === this.aligned.length && bundles.every((bundle, index) => bundle === this.aligned[index]);
    if (same && ready.every((tile, index) => tile.id === this.alignedIds[index])) return;
    this.aligned = bundles;
    this.alignedIds = ready.map((tile) => tile.id);
    this.clock.setAlignment(
      alignSteps(ready.map((tile) => ({ id: tile.id, steps: tile.bundle.steps, duration: this.controller(tile).duration }))),
    );
  }

  /** A tile whose recorded page could not be mounted keeps the reason, shown in place of its picture. */
  readonly fail = (id: string, reason: string) => {
    this.failures.set(id, reason);
    for (const listener of this.failureListeners) listener();
  };

  readonly failure = (id: string) => this.failures.get(id) ?? '';

  readonly subscribeFailures = (listener: () => void) => {
    this.failureListeners.add(listener);
    return () => void this.failureListeners.delete(listener);
  };

  /**
   * The viewer's chrome follows the focused recording once it has loaded. `restart` is for Single: browsing one run
   * at a time should open at zero, not keep the shared compare playhead from the previous run.
   */
  focus(id: string, restart = false) {
    const known = this.controllers.get(id);
    if (known) this.player.focus(known.controller, id);
    if (!restart) return;
    this.clock.pause();
    this.clock.seek(0);
  }
}
