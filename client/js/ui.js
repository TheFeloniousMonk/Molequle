// ui.js — Accordion-based control panel, mini-status header, parameter sliders, charts, toggles

import { ELEMENTS, ELEMENT_NAMES } from './elements.js';
import { effectiveMathMode } from './simmath.js';
import { normalizePerturb } from './chaos.js';

export class UI {
  constructor(config, callbacks) {
    this.config = config;
    this.callbacks = callbacks;
    this.metricsHistory = []; // last 500 population readings for chart
    this.lastUpdateTick = 0;

    this.panelEl = document.getElementById('control-panel');
    this.overlayEl = document.getElementById('panel-overlay');
    this.panelInner = document.getElementById('panel-inner');
    this.gearBtn = document.getElementById('gear-btn');

    // Wire up panel open/close
    this.gearBtn.addEventListener('click', () => this.togglePanel());
    this.overlayEl.addEventListener('click', () => this.togglePanel());

    this.buildSections();
  }

  // ── Panel toggle ────────────────────────────────────────────────────

  togglePanel() {
    this.panelEl.classList.toggle('panel-open');
    this.overlayEl.classList.toggle('panel-open');
  }

  // ── Build all accordion sections ────────────────────────────────────

  buildSections() {
    this.panelInner.innerHTML = '';

    // 1. STATUS (expanded)
    this.panelInner.appendChild(this._buildStatusSection());

    // 2. CHARTS (collapsed)
    this.panelInner.appendChild(this._buildChartsSection());

    // 3. SIMULATION (collapsed)
    this.panelInner.appendChild(this._buildSimulationSection());

    // 4. BONDS (collapsed)
    this.panelInner.appendChild(this._buildBondsSection());

    // 5. DISRUPTION (collapsed)
    this.panelInner.appendChild(this._buildDisruptionSection());

    // 6. POPULATION (collapsed)
    this.panelInner.appendChild(this._buildPopulationSection());

    // 7. WEATHER (collapsed)
    this.panelInner.appendChild(this._buildWeatherSection());

    // 8. PHYSICS & CHAOS (collapsed)
    this.panelInner.appendChild(this._buildPhysicsSection());

    // 9. VISUAL (collapsed)
    this.panelInner.appendChild(this._buildVisualSection());

    // 10. TOGGLES (expanded)
    this.panelInner.appendChild(this._buildTogglesSection());
  }

  // ── Accordion section factory ───────────────────────────────────────

  _createSection(title, expanded, contentBuilder) {
    const section = document.createElement('div');
    section.className = 'section' + (expanded ? ' expanded' : '');

    const header = document.createElement('div');
    header.className = 'section-header';
    header.innerHTML = `<span>${title}</span><span class="chevron">&#9656;</span>`;
    header.addEventListener('click', () => section.classList.toggle('expanded'));
    section.appendChild(header);

    const content = document.createElement('div');
    content.className = 'section-content';
    contentBuilder(content);
    section.appendChild(content);

    return section;
  }

  // ── 1. STATUS ───────────────────────────────────────────────────────

  _buildStatusSection() {
    return this._createSection('STATUS', true, (container) => {
      container.innerHTML = `
        <div class="status-row">
          <span class="status-label">Population</span>
          <span class="status-value" id="status-population">0</span>
        </div>
        <div class="status-row">
          <span class="status-label">Bonds</span>
          <span class="status-value" id="status-bonds">0</span>
        </div>
        <hr class="status-separator">
        <div id="param-bars"></div>
        <hr class="status-separator">
        <div class="status-row">
          <span class="status-label">Tick</span>
          <span class="status-value" id="status-tick">0</span>
        </div>
        <div class="status-row">
          <span class="status-label">Run Time</span>
          <span class="status-value" id="status-runtime">0:00:00</span>
        </div>
        <div class="status-row">
          <span class="status-label">Seed</span>
          <span class="status-value" id="status-seed">-</span>
        </div>
        <div class="status-row">
          <span class="status-label">Smoother</span>
          <span class="status-value" id="status-smoother">OFF</span>
        </div>
        <div class="status-row">
          <span class="status-label">Physics</span>
          <span class="status-value" id="status-physics">-</span>
        </div>
        <hr class="status-separator">
        <div class="status-row">
          <span class="status-label">Season</span>
          <span class="status-value" id="status-season">-</span>
        </div>
        <div class="status-row">
          <span class="status-label">Warmth</span>
          <span class="status-value" id="status-warmth">-</span>
        </div>
        <div class="status-row">
          <span class="status-label">Blooms</span>
          <span class="status-value" id="status-blooms">0</span>
        </div>
        <div class="status-row">
          <span class="status-label">Storms</span>
          <span class="status-value" id="status-storms">0</span>
        </div>
        <div class="status-row">
          <span class="status-label">Currents</span>
          <span class="status-value" id="status-currents">0</span>
        </div>
      `;

      // Parameter bar indicators
      const paramBars = container.querySelector('#param-bars');
      const params = ['Sociability', 'Inertia', 'Volatility', 'Bond Affinity', 'Disruption'];
      const paramKeys = ['sociability', 'inertia', 'volatility', 'bondAffinity', 'disruptionCharge'];

      for (let i = 0; i < params.length; i++) {
        const bar = document.createElement('div');
        bar.className = 'param-bar-container';
        bar.innerHTML = `
          <div class="param-bar-label">
            <span>${params[i]}</span>
            <span id="param-val-${paramKeys[i]}">0.50</span>
          </div>
          <div class="param-bar">
            <div class="param-bar-fill" id="param-bar-${paramKeys[i]}" style="width:50%"></div>
          </div>
        `;
        paramBars.appendChild(bar);
      }
    });
  }

  // ── 2. CHARTS ───────────────────────────────────────────────────────

  _buildChartsSection() {
    return this._createSection('CHARTS', false, (container) => {
      container.innerHTML = `
        <div class="mini-chart">
          <h3>Population Over Time</h3>
          <canvas id="chart-population" width="400" height="100"></canvas>
        </div>
        <div class="mini-chart">
          <h3>Parameter Distribution</h3>
          <canvas id="chart-params" width="400" height="120"></canvas>
        </div>
      `;

      // Defer canvas reference until DOM is ready
      requestAnimationFrame(() => {
        this.popChartCanvas = document.getElementById('chart-population');
        this.paramChartCanvas = document.getElementById('chart-params');
      });
    });
  }

  // ── 3. SIMULATION ──────────────────────────────────────────────────

  _buildSimulationSection() {
    return this._createSection('SIMULATION', false, (container) => {
      container.appendChild(this._sliderRow('Speed', 'ticksPerFrame', 1, 5, 1, 1));

      const seedDiv = document.createElement('div');
      seedDiv.className = 'seed-input';
      seedDiv.innerHTML = `
        <label style="font-size:11px;color:#8a8a9a;">Seed</label>
        <input type="text" id="seed-input" value="">
        <button class="btn" id="btn-new-run">New Run</button>
        <button class="btn" id="btn-reset">Reset</button>
      `;
      container.appendChild(seedDiv);

      // Defer event binding until DOM is ready
      requestAnimationFrame(() => {
        document.getElementById('btn-new-run').addEventListener('click', () => {
          const val = document.getElementById('seed-input').value;
          this.callbacks.onNewRun(val ? parseInt(val) || Date.now() : null);
        });
        document.getElementById('btn-reset').addEventListener('click', () => {
          this.callbacks.onReset();
        });
      });
    });
  }

  // ── 4. BONDS ───────────────────────────────────────────────────────

  _buildBondsSection() {
    return this._createSection('BONDS', false, (container) => {
      container.appendChild(this._sliderRow('Bond Radius', 'bondRadius', 20, 80, 1, 40));
      container.appendChild(this._sliderRow('Bond Duration', 'bondDuration', 20, 120, 1, 60));
      container.appendChild(this._sliderRow('Bond Rest Distance', 'bondRestDistance', 10, 60, 1, 25));
      container.appendChild(this._sliderRow('Bond Hardening Age', 'bondHardeningAge', 50, 500, 10, 200));
      container.appendChild(this._sliderRow('Bond Hardening Resist', 'bondHardeningResistance', 0.05, 0.5, 0.01, 0.2));
      container.appendChild(this._sliderRow('Bonded S Floor', 'bondedSociabilityFloor', 0.0, 0.4, 0.01, 0.15));
      container.appendChild(this._sliderRow('Bonded V Floor', 'bondedVolatilityFloor', 0.0, 0.4, 0.01, 0.2));
      container.appendChild(this._sliderRow('Introduction Factor', 'introductionFactor', 0.0, 0.8, 0.01, 0.3));
    });
  }

  // ── 5. DISRUPTION ──────────────────────────────────────────────────

  _buildDisruptionSection() {
    return this._createSection('DISRUPTION', false, (container) => {
      container.appendChild(this._sliderRow('Disruption Thresh', 'disruptionThreshold', 0.3, 0.9, 0.01, 0.6));
      container.appendChild(this._sliderRow('Disruption Radius', 'disruptionRadius', 40, 150, 1, 80));
      container.appendChild(this._sliderRow('Disruption Regen Cap', 'disruptionRegenCap', 0.3, 1.0, 0.01, 0.8));
    });
  }

  // ── 6. POPULATION ─────────────────────────────────────────────────

  _buildPopulationSection() {
    return this._createSection('POPULATION', false, (container) => {
      container.appendChild(this._sliderRow('Spawn Threshold', 'spawnThreshold', 3, 10, 1, 5));
      container.appendChild(this._sliderRow('Community Thresh', 'communityThreshold', 0.2, 0.8, 0.01, 0.4));
      container.appendChild(this._sliderRow('Loneliness Thresh', 'lonelinessThreshold', 200, 800, 10, 400));
      container.appendChild(this._sliderRow('Crush Threshold', 'crushThreshold', 6, 40, 1, 12));
      container.appendChild(this._sliderRow('Max Population', 'maxPopulation', 100, 800, 10, 500));
      container.appendChild(this._sliderRow('Max Age', 'maxAge', 5000, 50000, 500, 20000));
    });
  }

  // ── 7. WEATHER ─────────────────────────────────────────────────────

  _buildWeatherSection() {
    return this._createSection('WEATHER', false, (container) => {
      // Seasons
      container.appendChild(this._subHeading('Seasons'));
      container.appendChild(this._sliderRow('Season Length', 'seasonLength', 2000, 50000, 500, 12000));
      container.appendChild(this._sliderRow('Season Amplitude', 'seasonAmplitude', 0.0, 1.0, 0.05, 0.5));

      // Currents
      container.appendChild(this._subHeading('Currents'));
      container.appendChild(this._sliderRow('Max Currents', 'currentCount', 0, 5, 1, 2));
      container.appendChild(this._sliderRow('Current Strength', 'currentStrength', 0.0, 1.0, 0.05, 0.3));
      container.appendChild(this._sliderRow('Current Width', 'currentWidth', 50, 500, 10, 200));
      container.appendChild(this._sliderRow('Current Lifetime', 'currentLifetime', 1000, 20000, 500, 5000));
      container.appendChild(this._sliderRow('Current Spawn Rate', 'currentSpawnRate', 0.0001, 0.002, 0.0001, 0.0005));

      // Blooms
      container.appendChild(this._subHeading('Blooms'));
      container.appendChild(this._sliderRow('Bloom Spawn Rate', 'bloomSpawnRate', 0.00005, 0.001, 0.00005, 0.0002));
      container.appendChild(this._sliderRow('Bloom Radius Min', 'bloomRadiusMin', 50, 200, 10, 100));
      container.appendChild(this._sliderRow('Bloom Radius Max', 'bloomRadiusMax', 100, 400, 10, 250));
      container.appendChild(this._sliderRow('Bloom Lifetime Min', 'bloomLifetimeMin', 500, 5000, 100, 2000));
      container.appendChild(this._sliderRow('Bloom Lifetime Max', 'bloomLifetimeMax', 1000, 10000, 100, 5000));
      container.appendChild(this._sliderRow('Bloom Intensity', 'bloomIntensity', 0.5, 3.0, 0.1, 1.5));
      container.appendChild(this._sliderRow('Max Blooms', 'bloomMax', 0, 5, 1, 3));

      // Storms
      container.appendChild(this._subHeading('Storms'));
      container.appendChild(this._sliderRow('Storm Spawn Rate', 'stormSpawnRate', 0.00002, 0.0005, 0.00002, 0.00008));
      container.appendChild(this._sliderRow('Storm Radius Min', 'stormRadiusMin', 40, 200, 10, 80));
      container.appendChild(this._sliderRow('Storm Radius Max', 'stormRadiusMax', 80, 400, 10, 200));
      container.appendChild(this._sliderRow('Storm Lifetime Min', 'stormLifetimeMin', 300, 3000, 100, 1000));
      container.appendChild(this._sliderRow('Storm Lifetime Max', 'stormLifetimeMax', 500, 5000, 100, 3000));
      container.appendChild(this._sliderRow('Storm Intensity', 'stormIntensity', 0.5, 3.0, 0.1, 1.5));
      container.appendChild(this._sliderRow('Max Storms', 'stormMax', 0, 3, 1, 2));
    });
  }

  // ── 8. PHYSICS & CHAOS ─────────────────────────────────────────────
  // Every change here is logged as an event; physics and math changes alter
  // the world's history from that tick on.

  _buildPhysicsSection() {
    return this._createSection('PHYSICS &amp; CHAOS', false, (container) => {
      container.appendChild(this._segmentedRow('Physics', 'physicsVersion', [
        { value: 2, label: 'v2' }, { value: 1, label: 'v1 (legacy)' },
      ]));
      container.appendChild(this._segmentedRow('Math', 'mathMode', [
        { value: 'deterministic', label: 'Deterministic' }, { value: 'platform', label: 'Platform' },
      ]));
      const note = document.createElement('div');
      note.className = 'panel-note';
      note.textContent = 'Deterministic: the same seed grows the same world on every machine. Platform: native math, so worlds differ between browsers and Node versions. v1 always uses platform math.';
      container.appendChild(note);

      container.appendChild(this._subHeading('Cosmic rays'));
      container.appendChild(this._sliderRow('Flips / entity / 1k ticks', 'cosmicRate', 0, 5, 0.05, 0));
      container.appendChild(this._segmentedRow('Flip mode', 'cosmicMode', [
        { value: 'fixed16', label: 'Fixed 16-bit' }, { value: 'ieee754', label: 'IEEE 754' },
      ]));

      container.appendChild(this._subHeading('Perturb'));
      const form = document.createElement('div');
      form.className = 'perturb-form';
      form.innerHTML = `
        <input type="number" id="perturb-tick" min="1" step="1" placeholder="tick" title="Tick (absolute)">
        <input type="text" id="perturb-target" value="random" title="random, &lt;entity id or prefix&gt;.S|I|V|B|D, season.phase, storm.intensity, bloom.intensity, current.strength">
        <input type="number" id="perturb-ulps" value="1" step="1" title="ulps (nonzero integer)">
        <button class="btn" id="btn-perturb-add">Add</button>
        <button class="btn" id="btn-perturb-clear">Clear</button>
        <div class="panel-note" id="perturb-status"></div>
      `;
      container.appendChild(form);
      const $ = (sel) => form.querySelector(sel);
      $('#btn-perturb-add').addEventListener('click', () => {
        const tickVal = $('#perturb-tick').value;
        const entry = {
          tick: tickVal ? Number(tickVal) : (this.config.currentTick || 0) + 600,
          target: $('#perturb-target').value.trim() || 'random',
          ulps: Number($('#perturb-ulps').value || 1),
        };
        const { value, error } = normalizePerturb([...(this.config.perturb || []), entry]);
        if (error) {
          $('#perturb-status').textContent = error;
          return;
        }
        this.callbacks.onConfigChange('perturb', value);
        this._showPerturbStatus();
      });
      $('#btn-perturb-clear').addEventListener('click', () => {
        this.callbacks.onConfigChange('perturb', []);
        this._showPerturbStatus();
      });
      requestAnimationFrame(() => this._showPerturbStatus());
    });
  }

  _showPerturbStatus() {
    const el = document.getElementById('perturb-status');
    if (!el) return;
    const list = this.config.perturb || [];
    const now = this.config.currentTick || 0;
    const upcoming = list.filter(p => p.tick > now);
    const text = list.length === 0
      ? 'None scheduled. Blank tick = 600 ticks from now.'
      : `${upcoming.length} upcoming, ${list.length - upcoming.length} done: ` +
        list.map(p => `${p.tick} ${p.target} ${p.ulps > 0 ? '+' : ''}${p.ulps}`).join('; ');
    if (el.textContent !== text) el.textContent = text;
  }

  // ── 9. VISUAL ──────────────────────────────────────────────────────

  _buildVisualSection() {
    return this._createSection('VISUAL', false, (container) => {
      container.appendChild(this._sliderRow('Trail Decay Rate', 'trailDecayRate', 0.0005, 0.01, 0.000125, 0.001125));
      container.appendChild(this._sliderRow('Light Angle', 'lightAngle', 0, 360, 5, 225));
      container.appendChild(this._sliderRow('Context Map Half Life', 'halfLifeTicks', 1000, 20000, 100, 5000));
    });
  }

  // ── 10. TOGGLES ────────────────────────────────────────────────────

  _buildTogglesSection() {
    return this._createSection('TOGGLES', true, (container) => {
      container.appendChild(this._segmentedRow('Element (E)', 'element',
        ELEMENT_NAMES.map(name => ({ value: name, label: ELEMENTS[name].label }))));
      container.appendChild(this._toggleRow('3D Lighting', 'lighting', this.config.lighting !== 'flat',
        () => this.callbacks.onConfigChange('lighting', this.config.lighting === 'flat' ? 'faux3d' : 'flat'), 'faux3d'));
      container.appendChild(this._toggleRow('Weather', 'showWeather', this.config.showWeather !== false,
        () => this.callbacks.onConfigChange('showWeather', this.config.showWeather === false)));
      container.appendChild(this._toggleRow('The Smoother', 'smoother', this.config.smoother, () => this.callbacks.onToggleSmoother()));
      container.appendChild(this._toggleRow('Context Map (M)', 'showContextMap', this.config.showContextMap, () => this.callbacks.onToggleContextMap()));
      container.appendChild(this._toggleRow('Trails (T)', 'showTrails', this.config.showTrails, () => this.callbacks.onToggleTrails()));
      container.appendChild(this._choiceRow('3D Effects', [['full', 'Full'], ['light', 'Light'], ['minimal', 'Minimal']],
        this.callbacks.effectsQuality, (value) => this.callbacks.onEffectsQuality(value)));
      container.appendChild(this._toggleRow('Pause (Space)', 'paused', this.config.paused, () => this.callbacks.onTogglePause()));
    });
  }

  // ── Sub-heading for weather groups ─────────────────────────────────

  _subHeading(text) {
    const div = document.createElement('div');
    div.className = 'sub-heading';
    div.textContent = text;
    return div;
  }

  // ── Slider row ─────────────────────────────────────────────────────

  _sliderRow(label, key, min, max, step, defaultVal) {
    const row = document.createElement('div');
    row.className = 'slider-row';

    const currentVal = this.config[key] !== undefined ? this.config[key] : defaultVal;

    row.innerHTML = `
      <label>${label}</label>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${currentVal}" data-key="${key}">
      <span class="slider-value">${this._formatValue(currentVal, step)}</span>
    `;

    const slider = row.querySelector('input[type="range"]');
    const valueDisplay = row.querySelector('.slider-value');
    slider.addEventListener('input', () => {
      const val = parseFloat(slider.value);
      valueDisplay.textContent = this._formatValue(val, step);
      this.callbacks.onConfigChange(key, val);
    });

    return row;
  }

  _formatValue(val, step) {
    if (step >= 1) return Math.round(val).toString();
    if (step >= 0.1) return val.toFixed(1);
    if (step >= 0.01) return val.toFixed(2);
    if (step >= 0.001) return val.toFixed(3);
    if (step >= 0.0001) return val.toFixed(4);
    return val.toFixed(5);
  }

  // ── Toggle row ─────────────────────────────────────────────────────

  // `onValue`: for non-boolean keys, the config value that means "on"
  _toggleRow(label, key, initialState, callback, onValue) {
    const row = document.createElement('div');
    row.className = 'toggle-row';

    const lbl = document.createElement('label');
    lbl.textContent = label;
    row.appendChild(lbl);

    const toggle = document.createElement('div');
    toggle.className = 'toggle-switch' + (initialState ? ' active' : '');
    toggle.dataset.key = key;
    if (onValue !== undefined) toggle.dataset.on = onValue;
    toggle.addEventListener('click', () => {
      callback();
      this.updateToggles(this.config);
    });
    row.appendChild(toggle);

    return row;
  }

  // ── Segmented selector row ─────────────────────────────────────────

  _segmentedRow(label, key, options) {
    const row = document.createElement('div');
    row.className = 'segmented-row';

    const lbl = document.createElement('label');
    lbl.textContent = label;
    row.appendChild(lbl);

    const group = document.createElement('div');
    group.className = 'segmented';
    group.dataset.key = key;
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = opt.label;
      btn.dataset.value = opt.value;
      if (String(this.config[key]) === String(opt.value)) btn.classList.add('active');
      btn.addEventListener('click', () => {
        this.callbacks.onConfigChange(key, opt.value);
        this.updateToggles(this.config);
      });
      group.appendChild(btn);
    }
    row.appendChild(group);

    return row;
  }

  // Like _segmentedRow, for choices that aren't part of the world's config
  _choiceRow(label, options, current, onPick) {
    const row = document.createElement('div');
    row.className = 'segmented-row';
    const lbl = document.createElement('label');
    lbl.textContent = label;
    const group = document.createElement('div');
    group.className = 'segmented';
    for (const [value, text] of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = text;
      btn.classList.toggle('active', value === current);
      btn.addEventListener('click', () => {
        for (const other of group.children) other.classList.toggle('active', other === btn);
        onPick(value);
      });
      group.appendChild(btn);
    }
    row.append(lbl, group);
    return row;
  }

  // ── Update (called each frame from main loop) ─────────────────────

  update(entities, contextMap, config, tick, seed, startTime, weatherSystem) {
    // Throttle UI updates to every 10 ticks
    if (tick - this.lastUpdateTick < 10 && tick !== 0) return;
    this.lastUpdateTick = tick;

    const alive = entities.filter(e => e.alive);
    const pop = alive.length;

    // Track population history
    this.metricsHistory.push(pop);
    if (this.metricsHistory.length > 500) this.metricsHistory.shift();

    // Bond count
    let bondCount = 0;
    for (const e of alive) bondCount += e.bonds.length;
    bondCount = Math.floor(bondCount / 2);

    // Avg params
    const paramKeys = ['sociability', 'inertia', 'volatility', 'bondAffinity', 'disruptionCharge'];
    const avgs = {};
    for (const key of paramKeys) {
      let sum = 0;
      for (const e of alive) sum += e[key];
      avgs[key] = pop > 0 ? sum / pop : 0;
    }

    // Status updates
    this._setText('status-population', pop);
    this._setText('status-bonds', bondCount);
    this._setText('status-tick', tick);
    this._setText('status-seed', seed);
    this._setText('status-smoother', config.smoother ? 'ON' : 'OFF');
    this._setColor('status-smoother', config.smoother ? '#4fd1c5' : '');
    const chaos = (config.cosmicRate > 0 ? ' · cosmic' : '') +
      ((config.perturb || []).some(p => p.tick > tick) ? ' · perturb' : '');
    this._setText('status-physics', `v${config.physicsVersion ?? 1} · ${effectiveMathMode(config)}${chaos}`);
    if (config.perturb && config.perturb.length) this._showPerturbStatus();

    // Mini-status header updates
    this._setText('mini-population', pop);
    this._setText('mini-bonds', bondCount);

    // Weather status
    if (weatherSystem) {
      const seasonName = weatherSystem.getSeasonName().replace('_', ' ');
      const warmth = weatherSystem.getWarmth();
      this._setText('status-season', seasonName);
      this._setText('status-warmth', warmth.toFixed(2));
      // Color warmth indicator: warm = amber, cool = blue
      const warmthColor = warmth > 0.5
        ? `rgb(${Math.round(180 + warmth * 60)}, ${Math.round(140 + warmth * 40)}, ${Math.round(60)})`
        : `rgb(${Math.round(80)}, ${Math.round(120 + warmth * 60)}, ${Math.round(160 + (1 - warmth) * 60)})`;
      this._setColor('status-warmth', warmthColor);
      this._setText('status-blooms', weatherSystem.blooms.length);
      this._setText('status-storms', weatherSystem.storms.length);
      this._setColor('status-storms', weatherSystem.storms.length > 0 ? '#c84a6a' : '');
      this._setText('status-currents', weatherSystem.currents.length);

      // Mini-status season
      this._setText('mini-season', seasonName);
    }

    // Runtime
    const elapsed = Date.now() - startTime;
    const secs = Math.floor(elapsed / 1000);
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    this._setText('status-runtime', `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);

    // Parameter bars
    for (const key of paramKeys) {
      if (this._el(`param-bar-${key}`) && this._el(`param-val-${key}`)) {
        this._setWidth(`param-bar-${key}`, `${avgs[key] * 100}%`);
        this._setText(`param-val-${key}`, avgs[key].toFixed(2));
      }
    }

    // Draw charts
    this._drawPopulationChart();
    this._drawParamChart(avgs);
  }

  // Cached element lookups and change-only writes: update() runs every 10
  // ticks and most values don't change, so skip redundant DOM mutations.
  _el(id) {
    if (!this._elCache) this._elCache = new Map();
    let el = this._elCache.get(id);
    if (!el || !el.isConnected) {
      el = document.getElementById(id);
      this._elCache.set(id, el);
    }
    return el;
  }

  _setText(id, value) {
    const el = this._el(id);
    const text = String(value);
    if (el && el.textContent !== text) el.textContent = text;
  }

  _setColor(id, value) {
    const el = this._el(id);
    if (el && el._lastColor !== value) {
      el.style.color = value;
      el._lastColor = value;
    }
  }

  _setWidth(id, value) {
    const el = this._el(id);
    if (el && el._lastWidth !== value) {
      el.style.width = value;
      el._lastWidth = value;
    }
  }

  _drawPopulationChart() {
    const canvas = this.popChartCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = 'rgba(10, 10, 15, 0.9)';
    ctx.fillRect(0, 0, w, h);

    if (this.metricsHistory.length < 2) return;

    const data = this.metricsHistory;
    const maxVal = Math.max(...data, 10);
    const minVal = Math.min(...data, 0);
    const range = maxVal - minVal || 1;

    ctx.strokeStyle = '#4a9ead';
    ctx.lineWidth = 1.5;
    ctx.beginPath();

    for (let i = 0; i < data.length; i++) {
      const x = (i / (data.length - 1)) * w;
      const y = h - ((data[i] - minVal) / range) * (h - 10) - 5;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Current value label
    ctx.fillStyle = '#c8c8d8';
    ctx.font = '10px IBM Plex Mono';
    ctx.fillText(`${data[data.length - 1]}`, w - 30, 12);
  }

  _drawParamChart(avgs) {
    const canvas = this.paramChartCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = 'rgba(10, 10, 15, 0.9)';
    ctx.fillRect(0, 0, w, h);

    const params = [
      { key: 'sociability', label: 'S', color: '#e8a04c' },
      { key: 'inertia', label: 'I', color: '#4a9ead' },
      { key: 'volatility', label: 'V', color: '#c84a6a' },
      { key: 'bondAffinity', label: 'B', color: '#6acc6a' },
      { key: 'disruptionCharge', label: 'D', color: '#8a6acc' }
    ];

    const barH = 16;
    const gap = 6;
    const labelW = 20;
    const barStartX = labelW + 4;
    const barMaxW = w - barStartX - 40;

    for (let i = 0; i < params.length; i++) {
      const p = params[i];
      const y = 6 + i * (barH + gap);
      const val = avgs[p.key] || 0;

      // Label
      ctx.fillStyle = '#8a8a9a';
      ctx.font = '10px IBM Plex Mono';
      ctx.fillText(p.label, 4, y + 12);

      // Background bar
      ctx.fillStyle = 'rgba(74, 158, 173, 0.1)';
      ctx.fillRect(barStartX, y, barMaxW, barH);

      // Fill bar
      ctx.fillStyle = p.color;
      ctx.globalAlpha = 0.7;
      ctx.fillRect(barStartX, y, barMaxW * val, barH);
      ctx.globalAlpha = 1.0;

      // Value
      ctx.fillStyle = '#c8c8d8';
      ctx.fillText(val.toFixed(2), barStartX + barMaxW + 4, y + 12);
    }
  }

  // ── Sync UI state from config (e.g., after API param change) ───────

  syncFromConfig(config) {
    this.config = config;
    // Update all sliders
    const sliders = document.querySelectorAll('input[type="range"][data-key]');
    for (const slider of sliders) {
      const key = slider.dataset.key;
      if (config[key] !== undefined) {
        slider.value = config[key];
        const valueDisplay = slider.parentElement.querySelector('.slider-value');
        if (valueDisplay) {
          valueDisplay.textContent = this._formatValue(config[key], parseFloat(slider.step));
        }
      }
    }
    this.updateToggles(config);
    this._showPerturbStatus();
  }

  updateToggles(config) {
    const toggles = document.querySelectorAll('.toggle-switch[data-key]');
    for (const toggle of toggles) {
      const key = toggle.dataset.key;
      const on = toggle.dataset.on !== undefined ? config[key] === toggle.dataset.on : !!config[key];
      toggle.classList.toggle('active', on);
    }
    const groups = document.querySelectorAll('.segmented[data-key]');
    for (const group of groups) {
      for (const btn of group.children) {
        btn.classList.toggle('active', String(config[group.dataset.key]) === btn.dataset.value);
      }
    }
  }
}
