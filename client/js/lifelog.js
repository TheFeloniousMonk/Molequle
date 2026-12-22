// lifelog.js — What the event stream says about each bead's life (view only).
//
// The simulation doesn't count a bead's broken bonds or keep its cause of
// death, but it announces both. This listens in, for the 3D view's readout.
// It is never read by the simulation or saved with a world.

// How long a dead bead's record is kept, in ticks
const KEEP_TICKS = 2000;

export class LifeLog {
  constructor() {
    this.begin(0);
  }

  /** Start over at `tick`. Nothing is known about events before it. */
  begin(tick) {
    this.since = tick;
    this.breaks = new Map();   // entity id -> ticks at which a bond broke
    this.causes = new Map();   // entity id -> cause of death
    this.dead = [];            // { id, tick }, oldest first
  }

  /** Takes every simulation event (see Simulation's onEvent). */
  record(type, tick, data) {
    if (type === 'bond_broken') {
      this._addBreak(data.entityA, tick);
      this._addBreak(data.entityB, tick);
    } else if (type === 'entity_died') {
      this.causes.set(data.entityId, data.cause);
      this.dead.push({ id: data.entityId, tick });
      while (this.dead[0].tick < tick - KEEP_TICKS) {
        const { id } = this.dead.shift();
        this.causes.delete(id);
        this.breaks.delete(id);
      }
    }
  }

  _addBreak(id, tick) {
    if (this.causes.has(id)) return;   // its partners letting go of it, after its death
    const ticks = this.breaks.get(id);
    if (ticks) ticks.push(tick);
    else this.breaks.set(id, [tick]);
  }

  /**
   * The broken bonds of a bead: the ticks they broke at, and whether that is
   * all of them (it isn't if the bead was already alive when the log began).
   */
  breaksOf(entity, tick) {
    const known = this.breaks.get(entity.id) || [];
    const complete = tick - entity.age >= this.since;
    // The bead itself remembers its latest break, even from before the log
    const last = entity.recentBondBreakTick;
    const ticks = !known.length && last >= 0 ? [last] : known;
    return { ticks, complete };
  }

  causeOf(entity) {
    return this.causes.get(entity.id);
  }
}
