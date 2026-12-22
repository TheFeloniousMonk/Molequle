// follow3d.js — Riding along with one bead in the 3D view (visual only).
//
// Moves the camera with the bead, shows a readout of its life, stays for its
// death and then lets go. Like the rest of the view it only reads the world.

import * as THREE from 'three';

const RIDE_DISTANCE = 190;                 // camera to bead, in world px
const RIDE_ANGLE = 64 * Math.PI / 180;     // from straight above
const REST_DISTANCE = 620;                 // where the camera backs off to afterwards
const REST_ANGLE = 52 * Math.PI / 180;
const APPROACH_SECONDS = 1.6;
const FAREWELL_SECONDS = 2.5;              // stays this long once the bead is gone
const RELEASE_SECONDS = 3;
const SMOOTH_SECONDS = 0.12;               // evens out a bead's jitter
const PICK_SLACK = 14;                     // px around a bead that still count as a click on it
const CLICK_SLACK = 5;                     // px the pointer may move during a click
const READOUT_MS = 150;
const CROWD_RADIUS = 50;                   // as in Entity.checkDeath()
const LONELY_NOTICE = 60;                  // ticks alone before the readout mentions it

const CAUSES = { age: 'old age', loneliness: 'loneliness', overcrowding: 'overcrowding' };

const ease = t => t * t * (3 - 2 * t);
const count = n => Math.max(0, Math.round(n)).toLocaleString('en-US');
const plural = (n, word) => `${count(n)} ${word}${n === 1 ? '' : 's'}`;

export class Follow3D {
  /**
   * @param {object} view - the View3D: container, canvas, scene, camera, controls, and its bead positions
   * @param {LifeLog} lifeLog
   */
  constructor(view, lifeLog, W, H) {
    this.view = view;
    this.lifeLog = lifeLog;
    this.W = W;
    this.H = H;
    this.bead = null;            // the followed entity
    this.phase = 'free';         // free | waiting | approach | ride | farewell | release
    this.clock = 0;              // seconds in this phase
    this.at = new THREE.Vector3();         // the bead's place, last seen
    this.fromTarget = new THREE.Vector3();
    this.from = new THREE.Spherical();     // camera relative to its target when a move began
    this.to = new THREE.Spherical();
    this.offset = new THREE.Vector3();
    this.spherical = new THREE.Spherical();
    this.lastTime = 0;
    this.tick = 0;
    this.ticksPerSecond = 0;     // running average
    this.rateSamples = 0;

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.965, 1, 64),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, depthTest: false, toneMapped: false })
    );
    this.ring.renderOrder = 5;
    this.ring.visible = false;
    view.scene.add(this.ring);

    this._buildReadout();
    this._listen();
  }

  get active() { return this.phase !== 'free'; }

  /** Ride along with this entity. */
  follow(entity) {
    const riding = this.phase === 'approach' || this.phase === 'ride';
    this.bead = entity;
    this.seen = false;           // `at` is still another bead's
    this._startMove('approach', RIDE_DISTANCE, RIDE_ANGLE);
    // Moving on from one bead to another keeps the distance and angle in use
    if (riding) this.to.copy(this.from);
    this.view.controls.enablePan = false;
    this._showReadout();
  }

  /** Ride along with the next bead to be born. */
  followNewborn() {
    this.bead = null;
    this.waitingSince = this.tick;
    this._enter('waiting');
    this._showReadout();
  }

  /** Follow the entity whose id starts with `prefix`, once it is there. */
  followId(prefix) {
    this.wantedId = prefix.toLowerCase();
  }

  /** Let go: the camera backs off a little and is free again. */
  release() {
    if (!this.active) return;
    if (this.phase === 'waiting') this._enter('free');
    else if (this.phase !== 'release') this._startMove('release', REST_DISTANCE, REST_ANGLE);
    this.bead = null;
    this.view.controls.enablePan = true;
    this.readout.classList.remove('open');
  }

  /** Every frame, after the beads have been placed. */
  update(entities, config) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastTime) / 1000);
    const ticks = (config.currentTick || 0) - this.tick;
    this.tick = config.currentTick || 0;
    const elapsed = now - this.lastTime;
    if (ticks > 0 && elapsed > 0 && elapsed < 1000) {   // not after a pause, or a look at 2D
      this.rateSamples = Math.min(100, this.rateSamples + 1);
      this.ticksPerSecond += (ticks * 1000 / elapsed - this.ticksPerSecond) / this.rateSamples;
    }
    if (ticks < 0 && this.bead) this.release();   // another world was started or loaded
    this.lastTime = now;
    this.clock += dt;
    this.entities = entities;

    if (this.wantedId) {
      const found = entities.find(e => e.id.startsWith(this.wantedId));
      if (!found) console.warn(`No bead with an id starting ${this.wantedId}`);
      this.wantedId = null;
      if (found) this.follow(found);
    }
    this._updateCursor();
    if (this.phase === 'waiting') {
      if (this.tick < this.waitingSince) this.waitingSince = this.tick;   // a new world
      let youngest = null;
      for (const e of entities) {
        if (e.alive && this.tick - e.age > this.waitingSince && (!youngest || e.age < youngest.age)) youngest = e;
      }
      if (youngest) this.follow(youngest);
    }

    let index = -1;
    if (this.bead) {
      index = entities.indexOf(this.bead);
      if (index >= 0) this._see(index);
      else if (this.bead.alive) this.release();   // not in this world
      else if (this.phase !== 'farewell') this._enter('farewell');
    }
    this._moveCamera(dt);
    this._updateRing(index);
    if (this.bead && now - this.readoutTime > READOUT_MS) this._updateReadout(config);
  }

  // ── Camera ───────────────────────────────────────────────────────────

  _enter(phase) {
    this.phase = phase;
    this.clock = 0;
  }

  _startMove(phase, distance, angle) {
    const { camera, controls } = this.view;
    this._enter(phase);
    this.fromTarget.copy(controls.target);
    this.from.setFromVector3(this.offset.copy(camera.position).sub(controls.target));
    this.to.set(distance, angle, this.from.theta);
    if (phase === 'release') this.to.radius = Math.max(distance, this.from.radius);
  }

  // Take the bead's place this frame. At the world's edge a bead comes back in
  // on the other side: the camera jumps with it, so that it stays in the picture.
  _see(index) {
    const p = this.view.spotPos.array;
    const x = p[index * 4], y = p[index * 4 + 1], z = p[index * 4 + 2];
    if (this.seen) {
      const jumpX = Math.abs(x - this.at.x) > this.W / 2 ? Math.sign(x - this.at.x) * this.W : 0;
      const jumpZ = Math.abs(z - this.at.z) > this.H / 2 ? Math.sign(z - this.at.z) * this.H : 0;
      this.offset.set(jumpX, 0, jumpZ);
      this.fromTarget.add(this.offset);
      this.view.controls.target.add(this.offset);
      this.view.camera.position.add(this.offset);
    }
    this.seen = true;
    this.at.set(x, y, z);
  }

  _moveCamera(dt) {
    const { camera, controls } = this.view;
    if (this.phase === 'approach' || this.phase === 'release') {
      const seconds = this.phase === 'approach' ? APPROACH_SECONDS : RELEASE_SECONDS;
      const t = ease(Math.min(1, this.clock / seconds));
      if (this.phase === 'approach') controls.target.lerpVectors(this.fromTarget, this.at, t);
      const s = this.spherical;
      s.radius = this.from.radius * Math.pow(this.to.radius / this.from.radius, t);
      s.phi = this.from.phi + (this.to.phi - this.from.phi) * t;
      s.theta = this.from.theta;
      camera.position.setFromSpherical(s).add(controls.target);
      if (this.clock >= seconds) this._enter(this.phase === 'approach' ? 'ride' : 'free');
    } else if (this.phase === 'ride' || this.phase === 'farewell') {
      // The camera keeps its place relative to the bead, so dragging and
      // scrolling work as usual while riding
      this.offset.copy(this.at).sub(controls.target).multiplyScalar(1 - Math.exp(-dt / SMOOTH_SECONDS));
      controls.target.add(this.offset);
      camera.position.add(this.offset);
      if (this.phase === 'farewell' && this.clock >= FAREWELL_SECONDS) this.release();
    }
  }

  _updateRing(index) {
    this.ring.visible = index >= 0;
    if (index < 0) return;
    const e = this.bead;
    const presence = e.alive ? 1 : 1 - e.fadeProgress;
    this.ring.position.copy(this.at);
    this.ring.quaternion.copy(this.view.camera.quaternion);
    // Opens up as the bead dies
    this.ring.scale.setScalar(this.view.renderer2d.eR[index] * (1.9 + 3 * (1 - presence)) + 2);
    this.ring.material.opacity = 0.5 * presence;
  }

  // ── Picking ──────────────────────────────────────────────────────────

  _listen() {
    const { canvas, controls } = this.view;
    let down = null;
    canvas.addEventListener('pointerdown', (e) => {
      down = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
      this.pointer = null;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_SLACK) down = null;
      this.pointer = e.buttons ? null : { x: e.offsetX, y: e.offsetY };
    });
    canvas.addEventListener('pointerleave', () => { this.pointer = null; });
    canvas.addEventListener('pointerup', (e) => {
      if (!down) return;
      down = null;
      const bead = this._pick(e.offsetX, e.offsetY);
      if (bead && bead !== this.bead) this.follow(bead);
    });
    // Taking hold of the camera ends any move it was making by itself
    controls.addEventListener('start', () => {
      if (this.phase === 'release') this._enter('free');
    });
  }

  _updateCursor() {
    if (!this.pointer) return;
    this.view.canvas.classList.toggle('over-bead', !!this._pick(this.pointer.x, this.pointer.y));
  }

  // The living bead at a point of the canvas: the frontmost one under it, or
  // else the nearest within a few pixels (they are small and they move)
  _pick(px, py) {
    const { camera, width, height } = this.view;
    const r2 = this.view.renderer2d;
    const p = this.view.spotPos.array;
    const scale = height / 2 / Math.tan(camera.fov * Math.PI / 360);
    const v = this.offset;
    let best = null;
    let bestDepth = Infinity;
    let bestMiss = PICK_SLACK;
    for (let i = 0; i < (this.entities || []).length; i++) {
      if (!this.entities[i].alive) continue;
      v.set(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]).applyMatrix4(camera.matrixWorldInverse);
      const depth = -v.z;
      if (depth < camera.near) continue;
      const miss = Math.max(0, Math.hypot(width / 2 + v.x / depth * scale - px, height / 2 - v.y / depth * scale - py)
        - r2.eR[i] / depth * scale);
      if (miss < bestMiss || miss === bestMiss && depth < bestDepth) {
        best = this.entities[i];
        bestMiss = miss;
        bestDepth = depth;
      }
    }
    return best;
  }

  // ── Readout ──────────────────────────────────────────────────────────

  _buildReadout() {
    const el = document.createElement('div');
    el.id = 'bead-readout';
    el.innerHTML = `
      <div class="bead-head"><span class="bead-name"></span><button type="button" title="Let go (Esc)">Let go</button></div>
      <div class="bead-body">
        <div class="bead-life"><div class="bead-lived"></div></div>
        <dl>
          <dt>Age</dt><dd data-key="age"></dd>
          <dt>Time left</dt><dd data-key="left"></dd>
          <dt>Bonds</dt><dd data-key="bonds"></dd>
          <dt>Scars</dt><dd data-key="scars"></dd>
        </dl>
      </div>
      <div class="bead-note" aria-live="polite"></div>`;
    this.view.container.appendChild(el);
    el.querySelector('button').addEventListener('click', (e) => {
      this.release();
      e.currentTarget.blur();   // or the space bar would press it again
    });
    this.readout = el;
    this.nameEl = el.querySelector('.bead-name');
    this.bodyEl = el.querySelector('.bead-body');
    this.lifeEl = el.querySelector('.bead-life');
    this.livedEl = el.querySelector('.bead-lived');
    this.noteEl = el.querySelector('.bead-note');
    this.fields = Object.fromEntries([...el.querySelectorAll('dd')].map(dd => [dd.dataset.key, dd]));

    const hint = document.createElement('div');
    hint.id = 'bead-hint';
    hint.textContent = 'Click a bead to ride along, or press F to follow the next one born';
    this.view.container.appendChild(hint);
  }

  _showReadout() {
    this.readoutTime = -Infinity;   // refresh on the next frame
    this.readout.classList.add('open');
    this.bodyEl.hidden = !this.bead;
    this.nameEl.textContent = this.bead ? `Bead ${this.bead.id.slice(0, 8)}` : 'Next newborn';
    this.nameEl.title = this.bead ? this.bead.id : '';
    this.noteEl.textContent = this.bead ? '' : 'Waiting for a birth';
    for (const mark of this.lifeEl.querySelectorAll('i')) mark.remove();
    this.marks = 0;
  }

  _updateReadout(config) {
    this.readoutTime = this.lastTime;
    const e = this.bead;
    const maxAge = config.maxAge || 20000;
    const { ticks, complete } = this.lifeLog.breaksOf(e, this.tick);

    this.fields.age.textContent = plural(e.age, 'tick');
    this.livedEl.style.width = `${Math.min(100, 100 * e.age / maxAge)}%`;
    this.fields.scars.textContent = ticks.length
      ? `${count(ticks.length)}${complete ? '' : ' or more'} broken ${ticks.length === 1 && complete ? 'bond' : 'bonds'}`
      : complete ? 'none' : 'none seen so far';
    // Each scar is a notch in the life bar, at the age it happened
    for (; this.marks < ticks.length; this.marks++) {
      const mark = document.createElement('i');
      mark.style.left = `${Math.min(100, Math.max(0, 100 * (e.age - (this.tick - ticks[this.marks])) / maxAge))}%`;
      this.lifeEl.appendChild(mark);
    }

    if (!e.alive) {
      const cause = this.lifeLog.causeOf(e);
      this.fields.left.textContent = 'none';
      this.fields.bonds.textContent = '0';
      this.noteEl.textContent = `Died${cause ? ` of ${CAUSES[cause] || cause}` : ''} at ${plural(e.age, 'tick')}`;
      return;
    }
    // An upper bound: loneliness and crowding can end a life sooner
    const left = maxAge - e.age;
    const minutes = this.rateSamples > 20 ? left / this.ticksPerSecond / 60 : 0;
    this.fields.left.textContent = `up to ${plural(left, 'tick')}`
      + (minutes >= 1 ? ` (${Math.round(minutes)} min)` : minutes > 0 ? ' (under a minute)' : '');
    const oldest = e.bonds.reduce((t, b) => Math.min(t, b.formedAt), Infinity);
    this.fields.bonds.textContent = e.bonds.length
      ? `${e.bonds.length}, oldest ${plural(this.tick - oldest, 'tick')}` : 'none';
    this.noteEl.textContent = this._danger(e, config);
  }

  // What could end this life early, if anything
  _danger(e, config) {
    const alone = e.isolationTicks;
    if (alone > LONELY_NOTICE) {
      return `Alone: ${plural((config.lonelinessThreshold || 400) - alone, 'tick')} to find company`;
    }
    let crowd = 0;
    for (const o of this.entities) {
      if (o === e || !o.alive) continue;
      let dx = Math.abs(o.x - e.x), dy = Math.abs(o.y - e.y);
      dx = Math.min(dx, this.W - dx);
      dy = Math.min(dy, this.H - dy);
      if (dx * dx + dy * dy <= CROWD_RADIUS * CROWD_RADIUS) crowd++;
    }
    const limit = config.crushThreshold || 12;
    return crowd > limit * 0.7 ? `Crowded: ${crowd} close neighbors, more than ${limit} is fatal` : '';
  }
}
