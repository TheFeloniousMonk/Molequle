// The server's data folder when the project folder is moved while it runs.
//   node tests/data-folder.test.mjs

import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const TrendStore = require('../server/trends.js');
const WeatherLog = require('../server/weather-log.js');

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'molequle-data-'));
const project = path.join(root, 'project');
const moved = path.join(root, 'moved');
const data = path.join(project, 'server', 'data');
fs.mkdirSync(data, { recursive: true });

// Everything the server logs, so that the message can be checked
const logged = [];
const original = { log: console.log, warn: console.warn, error: console.error };
function quietly(fn) {
  for (const k of Object.keys(original)) console[k] = (...args) => logged.push(args.join(' '));
  try { return fn(); } finally { Object.assign(console, original); }
}

try {
  const stores = {
    'trend history': new TrendStore(path.join(data, 'trends.json')),
    'weather log': new WeatherLog(path.join(data, 'weather-log.json')),
  };
  const saveAll = () => quietly(() => Object.values(stores).map(s => s.save()));

  check('saves into its folder', saveAll().every(Boolean) && fs.readdirSync(data).length === 2);

  fs.renameSync(project, moved);
  for (const [name, store] of Object.entries(stores)) {
    const saved = quietly(() => store.save());
    check(`${name}: says it could not save`, saved === false);
    check(`${name}: doesn't recreate the old folder`, !fs.existsSync(project));
    fs.rmSync(project, { recursive: true, force: true });   // so each store is tested by itself
  }
  saveAll();
  const notices = logged.filter(line => line.includes('NOT SAVING') && line.includes(data));
  check('says once that the folder is gone', notices.length === 1, `${notices.length} times`);

  // What wasn't saved is kept, and saved once the folder is back
  quietly(() => stores['weather log'].append({ tick: 7, event_type: 'storm_spawn', details: {} }));
  fs.rmSync(project, { recursive: true, force: true });
  fs.renameSync(moved, project);
  check('saves again once the folder is back', saveAll().every(Boolean));
  check('says that it is saving again', logged.filter(line => line.includes('Saving again')).length === 1);
  const events = JSON.parse(fs.readFileSync(path.join(data, 'weather-log.json'), 'utf8')).events;
  check('nothing was lost meanwhile', events.length === 1 && events[0].tick === 7);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

if (failures) {
  console.error(`data-folder: ${failures} failed`);
  process.exit(1);
}
console.log('data-folder: all passed');
