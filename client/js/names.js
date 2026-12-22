// names.js — Names people and constructs give to dots.
//
// Labels only. They are kept beside the simulation, never inside it: entities
// don't know their names, and nothing here draws random numbers. Shared by the
// page, the server (server/index.js) and the headless harness.

export const MAX_NAME_LENGTH = 40;   // characters, in any script
export const MAX_NAMES = 200;

// Words that stand for a dot wherever one is asked for (see resolveDot)
export const DOT_SELECTORS = ['oldest', 'newest', 'bonded', 'random'];

const MIN_ID_PREFIX = 4;

// Worlds are traded, so nothing in a save is taken on trust: what is listed for
// a dot ends up in front of people and AIs. Only these get through.
const DEATH_CAUSES = ['age', 'loneliness', 'overcrowding'];   // as in Entity.checkDeath()
const isDotId = (id) => typeof id === 'string' && /^[0-9a-f-]{1,36}$/.test(id);
const count = (value) => Number.isSafeInteger(value) && value > 0 ? value : 0;
const deathRecord = (d) => d && typeof d === 'object'
  ? { tick: count(d.tick), age: count(d.age), cause: DEATH_CAUSES.includes(d.cause) ? d.cause : 'unknown' } : null;

// Characters that take up room, or none, without showing anything. Some have a
// use inside a name (joiners, Hangul fillers), but they aren't one by themselves.
const VISIBLE = /[^\s\p{Default_Ignorable_Code_Point}\u2800\u{1D159}\u{13441}\u{13442}]/u;

/**
 * Plain one-line text: no control, invisible formatting or text-direction
 * characters (joiners stay: some scripts and emoji need them), at most
 * MAX_NAME_LENGTH characters. Returns '' if nothing visible is left.
 */
export function cleanName(value) {
  if (typeof value !== 'string') return '';
  const text = value.normalize('NFC')
    .replace(/[\p{Zs}\p{Zl}\p{Zp}\t\r\n]+/gu, ' ')
    .replace(/(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]/gu, '')
    .trim();
  const name = Array.from(text).slice(0, MAX_NAME_LENGTH).join('').trim();
  return VISIBLE.test(name) ? name : '';
}

/** The names of one world. */
export class DotNames {
  /** @param {Array} [saved] - from toJSON() */
  constructor(saved) {
    this.onChange = () => {};
    this.restore(saved);
  }

  /** Replace all names with saved ones. Saves from before names existed have none. */
  restore(saved) {
    this.byId = new Map();   // entity id -> { name, died: null | { tick, age, cause } }
    for (const entry of Array.isArray(saved) ? saved : []) {
      const name = cleanName(entry?.name);
      if (!name || !isDotId(entry.id) || this.byId.size >= MAX_NAMES) continue;
      this.byId.set(entry.id, { name, died: deathRecord(entry.died) });
    }
  }

  get size() { return this.byId.size; }

  get(id) { return this.byId.get(id)?.name; }

  /**
   * Name a dot, or rename it. An empty name clears it.
   * @param {object} [died] - how it died, if it already has
   * @returns {string|null} what went wrong, or null
   */
  set(id, value, died = null) {
    if (!isDotId(id)) return 'that is not the id of a dot';
    const name = cleanName(value);
    const known = this.byId.get(id);
    if (!name) {
      if (value) return 'the name has no visible characters';
      if (!known) return null;
      this.byId.delete(id);
    } else if (known) {
      known.name = name;
    } else {
      if (this.byId.size >= MAX_NAMES) return `a world can have at most ${MAX_NAMES} names; clear one first`;
      this.byId.set(id, { name, died: deathRecord(died) });
    }
    this.onChange();
    return null;
  }

  /** Takes every simulation event (see Simulation's onEvent): notes how named dots die. */
  record(type, tick, data) {
    if (type !== 'entity_died') return;
    const known = this.byId.get(data.entityId);
    if (known) known.died = deathRecord({ tick, age: data.age, cause: data.cause });
  }

  /** The same world starts over from its seed: the same dots will live again. */
  rewind() {
    for (const known of this.byId.values()) known.died = null;
  }

  toJSON() {
    return [...this.byId].map(([id, { name, died }]) => ({ id, name, died }));
  }
}

/** Saved names with what is known of each dot now: 'alive', 'dead', or 'absent' (not born yet). */
export function describeNames(names, entities) {
  const alive = new Map(entities.filter(e => e.alive !== false).map(e => [e.id, e]));
  return new DotNames(names).toJSON().map(({ id, name, died }) => {
    const e = alive.get(id);
    if (e) return { id, name, state: 'alive', age: count(e.age), bonds: count(e.bonds?.length) };
    return died ? { id, name, state: 'dead', ...died } : { id, name, state: 'absent' };
  });
}

/**
 * Find the dot meant by `dot`: an id, the unique start of one, the name of a
 * named dot, or a selector among living dots: oldest, newest, bonded (most
 * bonds) or random (one without a name; not the simulation's randomness).
 * @returns {{ id: string } | { error: string }}
 */
export function resolveDot(dot, entities, names = []) {
  const text = typeof dot === 'string' ? dot.trim() : '';
  if (!text) return { error: 'say which dot: an id, a name, or one of ' + DOT_SELECTORS.join(', ') };
  entities = entities.filter(e => isDotId(e.id));
  const alive = entities.filter(e => e.alive !== false);
  if (DOT_SELECTORS.includes(text.toLowerCase())) {
    if (!alive.length) return { error: 'no dot is alive' };
    const best = (better) => ({ id: alive.reduce((a, b) => (better(b, a) ? b : a)).id });
    switch (text.toLowerCase()) {
      case 'oldest': return best((a, b) => a.age > b.age);
      case 'newest': return best((a, b) => a.age < b.age);
      case 'bonded': return best((a, b) => a.bonds.length > b.bonds.length);
      default: {
        const taken = new Set(names.map(n => n.id));
        const free = alive.filter(e => !taken.has(e.id));
        return free.length ? { id: free[Math.floor(Math.random() * free.length)].id } : { error: 'every living dot has a name' };
      }
    }
  }
  const pick = (ids, what) => ids.length === 1 ? { id: ids[0] }
    : { error: `${ids.length} dots ${what}; use more of the id: ${ids.slice(0, 5).map(id => id.slice(0, 13)).join(', ')}` };

  const wanted = cleanName(text).toLowerCase();
  const named = names.filter(n => n.name.toLowerCase() === wanted).map(n => n.id);
  if (named.length) return pick(named, 'have that name');

  const ids = [...new Set([...entities.map(e => e.id), ...names.map(n => n.id)])];
  const prefix = text.toLowerCase();
  if (ids.includes(prefix)) return { id: prefix };
  const matches = prefix.length >= MIN_ID_PREFIX ? ids.filter(id => id.startsWith(prefix)) : [];
  if (matches.length) return pick(matches, 'have ids starting that way');
  return { error: 'no such dot is alive or named (a newborn takes a few seconds to be known here)' };
}
