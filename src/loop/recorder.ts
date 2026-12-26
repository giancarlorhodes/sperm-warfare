/**
 * Command recorder and replay. A match's applied commands, together with its
 * config and seed, reproduce the match exactly (same runtime and build).
 *
 * The log is bounded. When it fills, recording stops and the log is marked
 * INCOMPLETE; replay() refuses an incomplete log so a truncated recording can
 * never be mistaken for a faithful one. Gameplay is unaffected.
 */
import type { MatchConfig } from '../config';
import { createMatch, step, type Command, type World } from '../sim';

export class CommandLog {
  private readonly items: Command[] = [];
  private completeValue = true;

  constructor(readonly max: number) {}

  get commands(): readonly Command[] {
    return this.items;
  }

  get complete(): boolean {
    return this.completeValue;
  }

  get length(): number {
    return this.items.length;
  }

  record(cmd: Command): void {
    if (!this.completeValue) return;
    if (this.items.length >= this.max) {
      this.completeValue = false;
      return;
    }
    this.items.push(cmd);
  }

  clear(): void {
    this.items.length = 0;
    this.completeValue = true;
  }
}

/** Re-runs a recorded match from scratch for `ticks` ticks (or until it is decided). */
export function replay(config: MatchConfig, seed: number, log: CommandLog, ticks: number): World {
  if (!log.complete) throw new Error('Cannot replay an incomplete command log (it hit its cap).');
  const world = createMatch(config, seed);
  const cmds = log.commands;
  let k = 0;
  const batch: Command[] = [];
  for (let t = 0; t < ticks; t++) {
    batch.length = 0;
    while (k < cmds.length && cmds[k].tick <= world.tick) {
      if (cmds[k].tick === world.tick) batch.push(cmds[k]);
      k++;
    }
    step(world, batch);
  }
  return world;
}
