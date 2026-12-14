// ride.js — "Inhabit one" mode. The watcher dives into a single entity and
// goes along for the ride: the camera follows it through the tank, a HUD shows
// what it's living through, and a clearly-marked exit lifts you back out.
//
// Visual + UI only. Never touches the simulation, its RNG, or entity state —
// it only reads positions and parameters, exactly like the renderer does.

import { entityHue } from './renderer.js';

const W = 1920;
const H = 1080;
const RIDE_ZOOM = 3.0;      // how close the ride sits
const FOLLOW_LERP = 0.12;   // camera easing toward the entity
const ZOOM_LERP = 0.07;     // dive-in / surface easing
const EXIT_EPS = 0.02;      // zoom this close to 1 ends the surface

const PARAMS = [
  ['S', 'Sociability', 'sociability'],
  ['I', 'Inertia', 'inertia'],
  ['V', 'Volatility', 'volatility'],
  ['B', 'Bonding', 'bondAffinity'],
  ['D', 'Disruption', 'disruptionCharge'],
];

const SEASON_LABEL = {
  early_spring: 'Early spring', late_spring: 'Late spring',
  early_summer: 'Early summer', late_summer: 'Late summer',
  early_autumn: 'Early autumn', late_autumn: 'Late autumn',
  early_winter: 'Early winter', late_winter: 'Late winter',
};

const DIARY_MAX = 7;        // diary entries kept in the HUD
const COLOUR_LOG_DEG = 60;  // hue shift worth a diary line
const COLOUR_LOG_GAP_MS = 5000;
const EDGE_STICK = 1.3;     // weather boundary hysteresis (leave at 1.3x the entry size)

// Sensation priority: a louder event overrides a quieter one still showing.
const PRI = { ambient: 0, self: 1, weather: 2, bond: 3, fate: 4 };

export class Ride {
  constructor(renderer, canvas) {
    this.renderer = renderer;
    this.canvas = canvas;

    this.riding = false;      // the user wants to be inside
    this.active = false;      // the camera is engaged or animating back out
    this.targetId = null;
    this.lastPartnerId = null;

    this.cam = { x: W / 2, y: H / 2, zoom: 1 };
    this.wantZoom = 1;

    this.prevPartners = new Set();
    this.inStorm = false;
    this.inBloom = false;
    this.inCurrent = false;
    this.highCharge = false;
    this.loggedHue = null;    // hue at the last logged colour shift
    this.prevSeason = null;

    // Diary: what happened recently, so a visitor who looks in snapshots
    // (every few seconds) still sees what happened between looks.
    this.diary = [];
    this._diaryDirty = true;
    this._diaryPaintAt = 0;

    this.sense = { text: '', pri: -1, ttl: 0 };
    this._lastT = performance.now();

    this._buildHud();
  }

  // ── Enter / exit ───────────────────────────────────────────────────────

  toggle(entities) {
    if (this.riding || this.active) this.exit();
    else this.enter(entities);
  }

  enter(entities) {
    const e = this._pick(entities, W / 2, H / 2);
    if (!e) return;
    this.riding = true;
    this.active = true;
    this.wantZoom = RIDE_ZOOM;
    this.diary = [];
    this.prevSeason = null;
    this._adopt(e, `You arrived as entity ${short(e.id)}.`);
    this._setSense(
      e.bonds && e.bonds.length
        ? 'You settle into a life already tangled with others.'
        : 'You settle into a small, solitary light.',
      'fate', 5);
    this.hud.classList.add('ride-on');
  }

  exit() {
    if (!this.active) return;
    this.riding = false;
    this.wantZoom = 1;
    this._setSense('You lift away, back above the glass.', 'fate', 4);
    this.hud.classList.remove('ride-on');
  }

  // Hop to whatever the user clicked — life goes on, just through someone else.
  hopToClick(ev, entities) {
    if (!this.riding) return;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width) return;
    const nx = (ev.clientX - rect.left) / rect.width;
    const ny = (ev.clientY - rect.top) / rect.height;
    const wx = this.cam.x + (nx * W - W / 2) / this.cam.zoom;
    const wy = this.cam.y + (ny * H - H / 2) / this.cam.zoom;
    const e = this._nearest(entities, wx, wy);
    if (!e || e.id === this.targetId) return;
    this._adopt(e, `You hopped into entity ${short(e.id)}.`);
    this._setSense('You slip across a bond into another.', 'fate', 4);
  }

  // Become this entity: reset what we compare against, and note it in the diary.
  _adopt(e, note) {
    this.targetId = e.id;
    this.prevPartners = partnerSet(e);
    this.loggedHue = entityHue(e);
    this.inStorm = this.inBloom = this.inCurrent = false;
    this.highCharge = e.disruptionCharge > 0.66;
    this._log(note);
  }

  // ── Per-frame update (called before renderer.render) ─────────────────────

  update(entities, config, weather) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this._lastT) / 1000);
    this._lastT = now;
    if (!this.active) return;

    if (this.riding) {
      const e = this._find(entities, this.targetId);
      if (!e) { this._onLost(entities); return this._drive(dt, config, weather, entities); }
      // Remember a bond partner, so if this light goes out we can pass to them.
      if (e.bonds && e.bonds.length) this.lastPartnerId = e.bonds[0].targetId;
      this._followTo(e.x, e.y);
      this._sense(e, weather);
      this._paintHud(e, weather);
    } else {
      // Surfacing: ease back to the whole view, then let go of the camera.
      this._followTo(W / 2, H / 2);
    }
    this._drive(dt, config, weather, entities);
  }

  _drive(dt, config, weather, entities) {
    // Ease zoom toward its target.
    this.cam.zoom += (this.wantZoom - this.cam.zoom) * ZOOM_LERP;

    if (!this.riding && Math.abs(this.cam.zoom - 1) < EXIT_EPS) {
      // Fully surfaced: release the camera and hide the HUD.
      this.cam.zoom = 1; this.cam.x = W / 2; this.cam.y = H / 2;
      this.renderer.setCamera(1, W / 2, H / 2);
      this.active = false;
      this.targetId = null;
      this.hud.style.display = 'none';
      return;
    }
    this.hud.style.display = 'block';
    this._clampCam();
    this.renderer.setCamera(this.cam.zoom, this.cam.x, this.cam.y);

    // Let the sensation fade.
    if (this.sense.ttl > 0) {
      this.sense.ttl -= dt;
      if (this.sense.ttl <= 0) this.sense.pri = -1;
    }
    if (this.sense.ttl <= 0 && this.riding) {
      const name = weather ? SEASON_LABEL[weather.getSeasonName()] || 'The season' : 'The season';
      this._showSense(`${name}. The field breathes around you.`, 'faint');
    }
  }

  // Follow a world point, taking the short way around the toroidal edges.
  _followTo(tx, ty) {
    let dx = tx - this.cam.x;
    let dy = ty - this.cam.y;
    if (dx > W / 2) this.cam.x += W; else if (dx < -W / 2) this.cam.x -= W;
    if (dy > H / 2) this.cam.y += H; else if (dy < -H / 2) this.cam.y -= H;
    this.cam.x += (tx - this.cam.x) * FOLLOW_LERP;
    this.cam.y += (ty - this.cam.y) * FOLLOW_LERP;
    this.cam.x = ((this.cam.x % W) + W) % W;
    this.cam.y = ((this.cam.y % H) + H) % H;
  }

  // Keep the view full of world — never show the void past the tank's edge.
  _clampCam() {
    const hw = W / (2 * this.cam.zoom);
    const hh = H / (2 * this.cam.zoom);
    this.cam.x = 2 * hw >= W ? W / 2 : Math.max(hw, Math.min(W - hw, this.cam.x));
    this.cam.y = 2 * hh >= H ? H / 2 : Math.max(hh, Math.min(H - hh, this.cam.y));
  }

  _onLost(entities) {
    const partner = this.lastPartnerId && this._find(entities, this.lastPartnerId);
    if (partner) {
      this._adopt(partner, `Your light went out. You passed to ${short(partner.id)}, who you were bound to.`);
      this._setSense('Your light goes out — and passes to one you were bound to.', 'fate', 6);
    } else {
      // No one to pass to: you're carried to the nearest stranger, and the
      // diary keeps going. Only the visitor's own Esc / button ends the ride.
      const near = this._nearest(entities, this.cam.x, this.cam.y);
      if (near) {
        this._adopt(near, `Your light went out, with no one bound to you. You were carried to a stranger, ${short(near.id)}.`);
        this._setSense('Your light goes out. Something nearby takes you in.', 'fate', 6);
      } else {
        this._log('Your light went out.');
        this.exit();
      }
    }
  }

  // ── Sensations ───────────────────────────────────────────────────────────

  _sense(e, weather) {
    // Bonds, by partner, so the diary can say who.
    const partners = partnerSet(e);
    for (const id of partners) {
      if (!this.prevPartners.has(id)) {
        this._log(`Bonded with ${short(id)}.`);
        this._setSense('A new bond forms — you are a little less alone.', 'bond', 4.5);
      }
    }
    for (const id of this.prevPartners) {
      if (!partners.has(id)) {
        this._log(`Your bond with ${short(id)} broke.`);
        this._setSense('A bond breaks. Your colour lurches, and keeps the mark.', 'bond', 4.5);
      }
    }
    this.prevPartners = partners;

    const hot = e.disruptionCharge > 0.66;
    if (hot && !this.highCharge) {
      this._log('Disruption charge built up in you.');
      this._setSense('Something volatile gathers in you.', 'self', 3.5);
    }
    this.highCharge = hot;

    // Colour as biography: note each sizeable shift.
    const hue = entityHue(e);
    const now = performance.now();
    if (this.loggedHue !== null && hueDistance(hue, this.loggedHue) >= COLOUR_LOG_DEG &&
        now - (this._colourLogAt || 0) >= COLOUR_LOG_GAP_MS) {
      this._log(`Your colour shifted toward ${hueName(hue)}.`);
      this.loggedHue = hue;
      this._colourLogAt = now;
    }

    if (weather) {
      // Sticky edges: you leave a storm/bloom/current a little further out
      // than where you entered, so riding along a boundary doesn't flap.
      const s = within(weather.storms, e.x, e.y, this.inStorm ? EDGE_STICK : 1);
      const b = within(weather.blooms, e.x, e.y, this.inBloom ? EDGE_STICK : 1);
      const c = inCurrent(weather.currents, e.x, e.y, this.inCurrent ? EDGE_STICK : 1);
      if (s && !this.inStorm) { this._log('A storm closed over you.'); this._setSense('A storm closes over you. The light goes grey and cold.', 'weather', 5); }
      if (!s && this.inStorm) this._log('You came out of the storm.');
      if (b && !this.inBloom) { this._log('You drifted into a bloom.'); this._setSense('Warmth wells up around you; everything glows a little harder.', 'weather', 5); }
      if (!b && this.inBloom) this._log('You left the bloom.');
      if (c && !this.inCurrent) { this._log('A current caught you.'); this._setSense('A current catches you. You stop deciding, and drift.', 'weather', 4.5); }
      if (!c && this.inCurrent) this._log('The current let you go.');
      this.inStorm = s; this.inBloom = b; this.inCurrent = c;

      const season = weather.getSeasonName();
      if (this.prevSeason && season !== this.prevSeason) {
        this._log(`The season turned: ${(SEASON_LABEL[season] || season).toLowerCase()}.`);
      }
      this.prevSeason = season;
    }
  }

  // ── Diary ──────────────────────────────────────────────────────────────

  _log(text) {
    this.diary.push({ t: performance.now(), text });
    if (this.diary.length > DIARY_MAX) this.diary.shift();
    this._diaryDirty = true;
  }

  _paintDiary() {
    const now = performance.now();
    // Repaint when something new arrived, and every second for the "ago" labels.
    if (!this._diaryDirty && now - this._diaryPaintAt < 1000) return;
    this._diaryDirty = false;
    this._diaryPaintAt = now;
    const rows = [];
    for (let i = this.diary.length - 1; i >= 0; i--) {
      const d = this.diary[i];
      rows.push(`<li><span class="ago">${ago(now - d.t)}</span>${escapeHtml(d.text)}</li>`);
    }
    this.el.diary.innerHTML = rows.join('');
  }

  _setSense(text, kind, seconds) {
    const pri = PRI[kind] ?? 0;
    if (this.sense.ttl > 0 && pri < this.sense.pri) return;
    this.sense = { text, pri, ttl: seconds };
    this._showSense(text, 'loud');
  }

  _showSense(text, tone) {
    if (this.el.sense.textContent !== text) this.el.sense.textContent = text;
    this.el.sense.className = 'ride-sense ' + tone;
  }

  // ── Picking entities ───────────────────────────────────────────────────

  _find(entities, id) {
    for (let i = 0; i < entities.length; i++) if (entities[i].id === id && entities[i].alive) return entities[i];
    return null;
  }

  _pick(entities, fx, fy) {
    const alive = entities.filter(e => e.alive);
    if (!alive.length) return null;
    const bonded = alive.filter(e => e.bonds && e.bonds.length);
    const pool = bonded.length ? bonded : alive;
    // Nearest to where you're looking, so you dive into what's in front of you.
    return this._nearest(pool, fx, fy);
  }

  _nearest(pool, x, y) {
    let best = null, bd = Infinity;
    for (let i = 0; i < pool.length; i++) {
      const e = pool[i];
      if (!e.alive) continue;
      const dx = e.x - x, dy = e.y - y;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  // ── HUD ────────────────────────────────────────────────────────────────

  _paintHud(e, weather) {
    const hue = entityHue(e);
    const accent = `hsl(${hue.toFixed(0)}, 72%, 60%)`;
    this.el.swatch.style.background = accent;
    this.el.swatch.style.boxShadow = `0 0 14px ${accent}`;
    this.el.id.textContent = 'entity ' + String(e.id).slice(0, 4);

    for (const p of this.el.params) {
      const v = Math.max(0, Math.min(1, e[p.key] ?? 0));
      p.fill.style.width = (v * 100).toFixed(1) + '%';
      p.fill.style.background = accent;
      p.val.textContent = v.toFixed(2);
    }

    const spd = Math.sqrt(e.vx * e.vx + e.vy * e.vy);
    this.el.stats.textContent =
      `${fmt(e.age)} ticks old · ${e.bonds ? e.bonds.length : 0} bond${(e.bonds && e.bonds.length === 1) ? '' : 's'} · speed ${spd.toFixed(1)}`;

    let wx = weather ? (SEASON_LABEL[weather.getSeasonName()] || '—') : '—';
    const tags = [];
    if (this.inStorm) tags.push('in a storm');
    if (this.inBloom) tags.push('in a bloom');
    if (this.inCurrent) tags.push('in a current');
    this.el.weather.textContent = wx + (tags.length ? ' · ' + tags.join(', ') : '');

    this._paintDiary();
  }

  _buildHud() {
    const style = document.createElement('style');
    style.textContent = `
#ride-hud{position:fixed;left:16px;bottom:16px;width:290px;z-index:150;display:none;
  font-family:'IBM Plex Mono',monospace;color:#e8e8f0;
  background:rgba(12,12,20,.72);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
  border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:14px 15px;
  box-shadow:0 10px 40px rgba(0,0,0,.5);opacity:0;transform:translateY(8px);
  transition:opacity .5s ease,transform .5s ease;pointer-events:auto;}
#ride-hud.ride-on{opacity:1;transform:translateY(0);}
#ride-hud .ride-head{display:flex;align-items:center;gap:10px;margin-bottom:4px;}
#ride-hud .ride-swatch{width:22px;height:22px;border-radius:50%;flex:0 0 auto;background:#888;}
#ride-hud .ride-title{font-size:10px;letter-spacing:.18em;text-transform:uppercase;color:#9aa;}
#ride-hud .ride-id{font-size:12px;color:#cfd;}
#ride-hud .ride-sense{min-height:2.6em;font-size:12.5px;line-height:1.35;margin:8px 0 11px;
  font-family:'Fraunces',Georgia,serif;font-style:italic;transition:color .4s ease,opacity .4s ease;}
#ride-hud .ride-sense.loud{color:#f2f2fb;opacity:1;}
#ride-hud .ride-sense.faint{color:#8a8aa0;opacity:.85;}
#ride-hud .ride-row{display:flex;align-items:center;gap:8px;margin:3px 0;font-size:11px;}
#ride-hud .ride-row .lab{width:12px;color:#aab;text-align:center;}
#ride-hud .ride-row .nm{width:74px;color:#889;}
#ride-hud .ride-track{flex:1;height:5px;border-radius:3px;background:rgba(255,255,255,.08);overflow:hidden;}
#ride-hud .ride-track .fill{height:100%;width:0;border-radius:3px;transition:width .25s ease;}
#ride-hud .ride-row .pv{width:30px;text-align:right;color:#99a;}
#ride-hud .ride-stats{font-size:10.5px;color:#8a8aa0;margin-top:10px;}
#ride-hud .ride-weather{font-size:10.5px;color:#8a8aa0;margin-top:3px;}
#ride-hud .ride-diary-title{font-size:9.5px;letter-spacing:.16em;text-transform:uppercase;color:#778;
  margin-top:12px;padding-top:9px;border-top:1px solid rgba(255,255,255,.08);}
#ride-hud .ride-diary{list-style:none;margin:6px 0 0;padding:0;max-height:9.5em;overflow:hidden;}
#ride-hud .ride-diary li{font-size:10.5px;line-height:1.35;color:#b8b8c8;margin:2px 0;}
#ride-hud .ride-diary li:first-child{color:#ececf6;}
#ride-hud .ride-diary .ago{display:inline-block;width:52px;color:#6f6f84;}
#ride-hud .ride-exit{margin-top:12px;width:100%;padding:8px;cursor:pointer;
  font-family:'IBM Plex Mono',monospace;font-size:11px;letter-spacing:.06em;color:#dfe;
  background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.16);border-radius:8px;
  transition:background .2s ease;}
#ride-hud .ride-exit:hover{background:rgba(255,255,255,.14);}
`;
    document.head.appendChild(style);

    const hud = document.createElement('div');
    hud.id = 'ride-hud';
    const rows = PARAMS.map(([ab, nm]) =>
      `<div class="ride-row"><span class="lab">${ab}</span><span class="nm">${nm}</span>` +
      `<span class="ride-track"><span class="fill"></span></span><span class="pv">0.00</span></div>`).join('');
    hud.innerHTML =
      `<div class="ride-head"><span class="ride-swatch"></span>` +
      `<span><span class="ride-title">Ride-along</span><br><span class="ride-id">entity —</span></span></div>` +
      `<div class="ride-sense faint">&nbsp;</div>` +
      rows +
      `<div class="ride-stats">—</div><div class="ride-weather">—</div>` +
      `<div class="ride-diary-title">Since you last looked</div><ul class="ride-diary"></ul>` +
      `<button class="ride-exit" type="button">&#9195;&nbsp; Leave the ride &nbsp;·&nbsp; Esc</button>`;
    document.body.appendChild(hud);
    this.hud = hud;

    const fills = hud.querySelectorAll('.ride-track .fill');
    const vals = hud.querySelectorAll('.pv');
    this.el = {
      swatch: hud.querySelector('.ride-swatch'),
      id: hud.querySelector('.ride-id'),
      sense: hud.querySelector('.ride-sense'),
      stats: hud.querySelector('.ride-stats'),
      weather: hud.querySelector('.ride-weather'),
      diary: hud.querySelector('.ride-diary'),
      params: PARAMS.map((p, i) => ({ key: p[2], fill: fills[i], val: vals[i] })),
    };
    hud.querySelector('.ride-exit').addEventListener('click', (ev) => {
      ev.currentTarget.blur();
      this.exit();
    });
  }
}

// ── Geometry helpers ───────────────────────────────────────────────────────

function fmt(n) { return Math.round(n).toLocaleString('en-US'); }

function short(id) { return String(id).slice(0, 4); }

function partnerSet(e) {
  const s = new Set();
  if (e.bonds) for (let i = 0; i < e.bonds.length; i++) s.add(e.bonds[i].targetId);
  return s;
}

function ago(ms) {
  const s = Math.floor(ms / 1000);
  if (s < 2) return 'now';
  if (s < 60) return `${s}s ago`;
  return `${Math.floor(s / 60)}m ago`;
}

function hueDistance(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

// Plain-language name for a hue, for the diary.
function hueName(h) {
  if (h < 20 || h >= 340) return 'red';
  if (h < 45) return 'orange';
  if (h < 70) return 'gold';
  if (h < 160) return 'green';
  if (h < 200) return 'teal';
  if (h < 250) return 'blue';
  if (h < 290) return 'violet';
  return 'magenta';
}

function escapeHtml(s) {
  return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function within(list, x, y, scale = 1) {
  if (!list) return false;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    const dx = x - o.center[0], dy = y - o.center[1];
    const r = o.radius * scale;
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}

function inCurrent(list, x, y, scale = 1) {
  if (!list) return false;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const px = x - c.origin[0], py = y - c.origin[1];
    const perp = Math.abs(px * c.direction[1] - py * c.direction[0]); // |(P-o) x dir|
    if (perp < ((c.width || 0) / 2) * scale) return true;
  }
  return false;
}
