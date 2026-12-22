// Names for dots: labels that never touch the simulation.
//   node tests/names.test.mjs

import { createWorld, loadWorld, saveWorld, stateHash, trace, firstDifference } from '../tools/harness.mjs';
import { DotNames, MAX_NAME_LENGTH, MAX_NAMES, cleanName, describeNames, resolveDot } from '../client/js/names.js';

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
}

// ── Text ───────────────────────────────────────────────────────────────
for (const name of ['Sparq', 'Искра', 'गीता', '火花', 'نجمة', '👩‍🚀', "O'Brien & <b>"]) {
  check(`keeps ${name}`, cleanName(name) === name.normalize('NFC'));
}
check('one line, trimmed', cleanName('  a\n\t b\u0000\u001b ') === 'a b');
check('no text-direction tricks', cleanName('a\u202Eb\u2066c\u200Bd') === 'abcd');
check('nothing visible is no name', cleanName(' \u200B\u200D\u00A0') === '' && cleanName(7) === '');
check('length is counted in characters', Array.from(cleanName('🔥'.repeat(99))).length === MAX_NAME_LENGTH);

// ── The world doesn't notice ───────────────────────────────────────────
const CONFIG = { maxPopulation: 300, maxAge: 1200, physicsVersion: 2, mathMode: 'deterministic' };
{
  const plain = createWorld(23, CONFIG);
  const half = createWorld(23, CONFIG);
  for (let i = 0; i < 600; i++) { plain.step(); half.step(); }

  const names = new DotNames();
  for (const e of half.entities.slice(0, 60)) names.set(e.id, `Искра ${e.id.slice(0, 4)}`);
  half.names = names;
  const save = JSON.parse(JSON.stringify(saveWorld(half)));
  const named = loadWorld(save);
  check('names are saved and restored', named.names.size === 60 && JSON.stringify(named.names) === JSON.stringify(names));
  check('hash is the same with and without names', stateHash(named) === stateHash(plain));
  const at = firstDifference(trace(named, 900), trace(plain, 900));
  check('history is the same with and without names', at === -1, at === -1 ? '900 ticks' : `differs at ${at + 1}`);

  const list = describeNames(named.names.toJSON(), named.entities);
  const dead = list.filter(n => n.state === 'dead');
  check('the dead keep their names', list.length === 60 && dead.length > 0 && dead.every(n => n.cause && n.age > 0), `${dead.length} died`);
  check('the living are listed as alive', list.every(n => (n.state === 'alive') === named.entities.some(e => e.id === n.id && e.alive)));

  delete save.names;
  check('saves without names load', loadWorld(save).names.size === 0);
  save.names = [{ id: 5, name: 'x' }, null, { id: 'a', name: '\n' }, { id: 'b', name: 'ok' }];
  check('broken names are dropped', loadWorld(save).names.size === 1);
}

// ── Finding and changing ───────────────────────────────────────────────
{
  const dot = (id, age, bonds, alive = true) => ({ id, age, bonds: Array(bonds).fill({}), alive });
  const dots = [dot('aaaa1111', 5, 0), dot('aaaa2222', 90, 1), dot('bbbb3333', 40, 3), dot('cccc4444', 99, 9, false)];
  const names = [{ id: 'dddd5555', name: 'Gita' }, { id: 'aaaa1111', name: 'Twin' }, { id: 'bbbb3333', name: 'twin' }];
  const find = d => resolveDot(d, dots, names);
  check('by id, prefix and name', find('aaaa2222').id === 'aaaa2222' && find('BBBB').id === 'bbbb3333' && find('gita').id === 'dddd5555');
  check('oldest, newest, bonded among the living', find('oldest').id === 'aaaa2222' && find('newest').id === 'aaaa1111' && find('bonded').id === 'bbbb3333');
  check('random takes one without a name', find('random').id === 'aaaa2222');
  check('unclear or unknown dots are errors', !!find('aaaa').error && !!find('twin').error && !!find('aa').error && !!find('zzzz').error && !!find('').error && !!find(null).error);

  const n = new DotNames();
  let changes = 0;
  n.onChange = () => changes++;
  n.set('a', 'One'); n.set('a', 'Two');
  check('rename', n.get('a') === 'Two' && n.size === 1);
  check('invisible name is refused', n.set('a', '\u200B') !== null && n.get('a') === 'Two');
  n.record('entity_died', 9, { entityId: 'a', age: 3, cause: 'age' });
  n.set('a', 'Three');
  check('a dead dot can be renamed', n.toJSON()[0].died.cause === 'age' && n.get('a') === 'Three');
  n.rewind();
  check('reset forgets deaths, not names', n.toJSON()[0].died === null);
  n.set('a', '');
  check('clear', n.size === 0 && changes === 4);
  for (let i = 0; i < MAX_NAMES; i++) n.set(`x${i}`, 'x');
  check('limited number of names', n.set('more', 'x') !== null && n.size === MAX_NAMES);
}

console.log(failures ? `${failures} FAILED` : 'names: all passed');
process.exit(failures ? 1 : 0);
