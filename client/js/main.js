// main.js — Entry point for the browser app
// Drives the simulation core (sim.js) from the animation loop, renders it,
// and handles the UI, keyboard shortcuts and server communication.

import { Simulation } from './sim.js';
import { Renderer } from './renderer.js';
import { EventSystem } from './events.js';
import { UI } from './ui.js';
import { DEFAULT_CONFIG } from './params.js';
import { ELEMENT_NAMES } from './elements.js';
import { FpsMeter } from './fps.js';
import { LifeLog } from './lifelog.js';
import { DotNames } from './names.js';
import { checkGraphics, showNotice } from './graphics.js';

// Earlier defaults of trailDecayRate (1.x, 2.0.0–2.0.2), migrated on load
const PREVIOUS_TRAIL_DECAY_DEFAULTS = [0.003, 0.0015];

// ── App state ──────────────────────────────────────────────────────────

let sim = null;
let renderer = null;
let eventSystem = null;
let ui = null;
let slow3DAccepted = false;   // told that 3D would be slow here, and asked again
let view3d = null;     // created the first time the 3D view is opened
let show3d = false;
let effectsQuality = 'full';   // full | light | minimal (3D view only; kept per browser)
let fpsMeter = null;
const lifeLog = new LifeLog();   // broken bonds and deaths, for the 3D view's bead readout
const names = new DotNames();    // names given to dots, on the page or through the API
let pausedFrames = 0;
let startTime = Date.now();
let running = false;
let lastFrameTime = 0;

// ── Initialization ─────────────────────────────────────────────────────

async function init() {
  const mainCanvas = document.getElementById('main-canvas');
  const query = new URLSearchParams(location.search);
  const dev = query.has('dev');

  // ?dev in the URL samples trail-layer luminance into window.__molequleDev,
  // exposes the running simulation there, and shows the frame rate in 2D too
  renderer = new Renderer(mainCanvas, { dev });
  eventSystem = new EventSystem();
  eventSystem.onSaveResult = showSaveResult;
  sim = new Simulation({
    onEvent: (type, tick, data) => {
      eventSystem.logEvent(type, tick, data);
      lifeLog.record(type, tick, data);
      names.record(type, tick, data);
    },
    onBondBreak: (x1, y1, x2, y2) => renderer.addBondBreakFlash(x1, y1, x2, y2),
  });
  // Read sim state at call time — reset/new run/restore replace its parts
  eventSystem.setStateProvider(() => ({
    entities: sim.entities, contextMap: sim.contextMap, config: sim.config, tick: sim.tick,
    seed: sim.seed, smoother: sim.config.smoother, startTime, weatherSystem: sim.weatherSystem, names,
    exactState: () => sim.exactState()
  }));

  // Try to load saved state
  const savedState = await eventSystem.loadState();

  if (sim.restore(savedState)) {
    // The default trail decay has been lowered (visual only). Saves store the
    // full config, so worlds saved with an earlier default would never pick up
    // the new one; custom values are left alone.
    if (PREVIOUS_TRAIL_DECAY_DEFAULTS.includes(sim.config.trailDecayRate)) sim.config.trailDecayRate = DEFAULT_CONFIG.trailDecayRate;
    startTime = Date.now() - (savedState.runTime || 0);
    console.log(`Restored state: tick ${sim.tick}, ${sim.entities.length} entities`);
  } else {
    // Fresh start
    sim.reset();
    console.log(`Fresh start: seed ${sim.seed}, ${sim.entities.length} entities`);
  }

  lifeLog.begin(sim.tick);
  names.restore(savedState?.names);
  // Kept right away, so a name isn't lost to a reload before the next autosave
  names.onChange = () => {
    eventSystem.requestStatePush();
    eventSystem.requestSave();
  };

  try {
    effectsQuality = localStorage.getItem('molequle-3d-effects') || effectsQuality;
  } catch { /* storage blocked: the default is fine */ }

  // Initialize UI
  ui = new UI(sim.config, {
    onConfigChange: (key, value) => {
      sim.setParam(key, value);
    },
    onNewRun: (newSeed) => {
      startNewRun(newSeed || Date.now());
    },
    onReset: () => {
      resetSimulation();
    },
    onTogglePause: () => {
      sim.config.paused = !sim.config.paused;
    },
    onToggleSmoother: () => {
      sim.config.smoother = !sim.config.smoother;
    },
    onToggleTrails: () => {
      sim.config.showTrails = !sim.config.showTrails;
      if (!sim.config.showTrails) renderer.clearTrails();
    },
    onToggleContextMap: () => {
      sim.config.showContextMap = !sim.config.showContextMap;
    },
    effectsQuality,
    onEffectsQuality: (value) => {
      effectsQuality = value;
      if (view3d) view3d.setQuality(value);
      try {
        localStorage.setItem('molequle-3d-effects', value);
      } catch { /* not kept, still applied */ }
    }
  });

  // 2D/3D switch (?view=3d opens in 3D)
  fpsMeter = new FpsMeter(document.getElementById('canvas-container'));
  fpsMeter.visible = dev;
  if (dev) Object.assign(window.__molequleDev, { sim, renderer, setView3D });
  document.getElementById('view-btn').addEventListener('click', () => setView3D(!show3d));
  if (query.get('view') === '3d') {
    setView3D(true).then(() => {
      // &follow=<bead id, the start of one, or a name> rides along with that bead
      if (show3d && query.get('follow')) view3d.follow.followDot(query.get('follow'));
    });
  }

  // Keyboard controls
  document.addEventListener('keydown', handleKeyboard);

  // Start loop
  running = true;
  lastFrameTime = performance.now();
  requestAnimationFrame(loop);
}

// Start a fresh world with a new seed (at the current physics version) and
// save it right away, so a reload before the first periodic autosave doesn't
// restore the previous world.
function startNewRun(newSeed) {
  startTime = Date.now();
  renderer.clearTrails();
  sim.newRun(newSeed);
  lifeLog.begin(sim.tick);
  names.restore([]);   // other dots
  if (ui) ui.syncFromConfig(sim.config);
  console.log(`New run: seed ${sim.seed}, ${sim.entities.length} entities`);
  eventSystem.requestSave();
}

// Restart the current world from its seed (same physics)
function resetSimulation() {
  startTime = Date.now();
  renderer.clearTrails();
  sim.reset();
  lifeLog.begin(sim.tick);
  names.rewind();
  console.log(`Reset: seed ${sim.seed}, ${sim.entities.length} entities`);
}

// ── 2D/3D switch ───────────────────────────────────────────────────────

// The view only changes how the world is drawn. It isn't part of the config,
// so it is never saved with a world or recorded in its run header.
async function setView3D(on) {
  const button = document.getElementById('view-btn');
  if (button.disabled) return;   // still loading
  if (on && !view3d) {
    const container = document.getElementById('canvas-container');
    const graphics = checkGraphics();
    if (graphics === 'none') return no3D(button, container);
    if (graphics === 'software' && !slow3DAccepted && !renderer.dev) {
      slow3DAccepted = true;
      showNotice(container, '3D needs graphics acceleration, and this browser is drawing without it, so it would be very slow. '
        + 'You are still in 2D and the world keeps running. Press 3D again to open it anyway.');
      return;
    }
    button.disabled = true;
    try {
      const { View3D } = await import('./view3d.js');
      view3d = new View3D(container, renderer, lifeLog, names);
      view3d.setQuality(effectsQuality);
      if (renderer.dev) window.__molequleDev.view3d = view3d;
    } catch (err) {
      console.error('3D view unavailable:', err);
      return no3D(button, container);
    }
    button.disabled = false;
  }
  show3d = on;
  document.getElementById('canvas-container').classList.toggle('view-3d', on);
  button.textContent = on ? '2D' : '3D';   // the view a click switches to
  fpsMeter.visible = on || renderer.dev;
}

function no3D(button, container) {
  button.disabled = true;   // 2D carries on
  button.textContent = 'No 3D';
  button.title = '3D view unavailable: it needs WebGL 2 and graphics acceleration';
  showNotice(container, '3D could not start: it needs a browser with WebGL 2 and graphics acceleration. '
    + 'You are still in 2D and the world keeps running.');
}

// Visible from the first failed save until one succeeds
function showSaveResult(saved) {
  const notice = document.getElementById('save-notice');
  notice.hidden = saved;
  // Set each time it appears, so that screen readers announce it
  notice.textContent = saved ? '' : 'This world is not being saved. Keep this page open, and check that the server is running '
    + 'and that the Molequle folder is still where it was when the server started.';
}

// ── Keyboard handler ───────────────────────────────────────────────────

function handleKeyboard(e) {
  if (e.target.tagName === 'INPUT') return; // Don't capture when typing in inputs
  const config = sim.config;

  switch (e.key.toLowerCase()) {
    case ' ':
      e.preventDefault();
      config.paused = !config.paused;
      if (ui) ui.updateToggles(config);
      break;
    case 'm':
      config.showContextMap = !config.showContextMap;
      if (ui) ui.updateToggles(config);
      break;
    case 't':
      config.showTrails = !config.showTrails;
      if (!config.showTrails) renderer.clearTrails();
      if (ui) ui.updateToggles(config);
      break;
    case 's':
      config.smoother = !config.smoother;
      if (ui) ui.updateToggles(config);
      break;
    case 'e': {
      // Cycle element (visual only)
      const i = ELEMENT_NAMES.indexOf(config.element);
      config.element = ELEMENT_NAMES[(i + 1) % ELEMENT_NAMES.length];
      if (ui) ui.syncFromConfig(config);
      break;
    }
    case '3':
      setView3D(!show3d);
      break;
    case 'f':
      if (show3d && !e.ctrlKey && !e.metaKey) view3d.follow.followNewborn();
      break;
    case 'escape':
      if (show3d) view3d.follow.release();
      break;
    case 'r':
      resetSimulation();
      break;
    case 'n':
      startNewRun(Date.now());
      break;
    case 'tab':
      e.preventDefault();
      if (ui) ui.togglePanel();
      break;
    case '`':
      if (ui) ui.togglePanel();
      break;
  }
}

// ── Simulation tick + server communication ─────────────────────────────

function simulationTick() {
  sim.step();
  const tick = sim.tick;

  if (eventSystem.shouldFlushEvents(tick)) {
    eventSystem.flushEvents();
  }
  // State push and save are only flagged here; serialization runs in an
  // idle callback outside the animation frame (see EventSystem._runDeferred)
  if (eventSystem.shouldPushState(tick)) {
    eventSystem.requestStatePush();
  }
  if (eventSystem.shouldPushMetrics(tick)) {
    eventSystem.pushMetrics(sim.entities, sim.contextMap, tick, sim.config, sim.weatherSystem);
  }
  if (eventSystem.shouldSave(tick)) {
    eventSystem.requestSave();
  }
  if (eventSystem.shouldPoll(tick)) {
    pollServer();
  }
}

// ── Server polling ─────────────────────────────────────────────────────

async function pollServer() {
  pollNames();

  // Poll for parameter changes from API
  const params = await eventSystem.pollPendingParams();
  if (params && Object.keys(params).length > 0) {
    for (const [key, value] of Object.entries(params)) {
      if (key in sim.config) {
        sim.setParam(key, value);
      }
    }
    if (ui) ui.syncFromConfig(sim.config);
  }

  // Poll for control commands
  const control = await eventSystem.pollControl();
  if (control && control.command) {
    switch (control.command) {
      case 'pause':
        sim.config.paused = true;
        break;
      case 'resume':
        sim.config.paused = false;
        break;
      case 'reset':
        resetSimulation();
        break;
      case 'new_run':
        startNewRun(control.seed || Date.now());
        break;
      case 'smoother_on':
        sim.config.smoother = true;
        break;
      case 'smoother_off':
        sim.config.smoother = false;
        break;
    }
    if (ui) ui.updateToggles(sim.config);
  }
}

// Names given through the API. The server has already matched each to a dot.
async function pollNames() {
  for (const { id, name } of await eventSystem.pollNames()) {
    const entity = sim.entities.find(e => e.id === id);
    if (!entity && !names.get(id)) {
      console.warn(`Can't name ${id}: it is gone`);
      continue;
    }
    const died = entity && !entity.alive
      ? { tick: sim.tick, age: entity.age, cause: lifeLog.causeOf(entity) || 'unknown' } : null;
    const error = names.set(id, name, died);
    if (error) console.warn(`Can't name ${id}: ${error}`);
  }
}

// ── Animation loop ─────────────────────────────────────────────────────

function loop(timestamp) {
  if (!running) return;
  const frameStart = performance.now();

  if (!sim.config.paused) {
    for (let i = 0; i < (sim.config.ticksPerFrame || 1); i++) {
      simulationTick();
    }
  } else if (++pausedFrames % 120 === 0) {
    pollNames();   // names can be given to a paused world too
  }

  // Render every frame regardless of pause
  const simulated = performance.now();
  (show3d ? view3d : renderer).render(sim.entities, sim.contextMap, sim.config, sim.weatherSystem);

  fpsMeter.frame(frameStart, simulated, performance.now());

  // Update UI
  if (ui) {
    ui.update(sim.entities, sim.contextMap, sim.config, sim.tick, sim.seed, startTime, sim.weatherSystem);
  }

  requestAnimationFrame(loop);
}

// ── Start ──────────────────────────────────────────────────────────────

init().catch(err => console.error('Failed to initialize:', err));
