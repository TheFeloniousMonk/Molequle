// effects3d.js — The moving air of the 3D view (visual only): tails behind
// beads, snapping bonds, births, storm clouds and lightning, frost, embers and
// sparks, blooms and currents.
//
// Storms, lightning, particles and currents are the 2D view's own (weather-fx.js),
// lifted off the floor. Heights, tails and the way bonds pull back are drawn
// for the eye and are not simulation state. Like view3d.js, this only reads the
// world and never touches the simulation's random numbers.
//
// Everything is drawn from three instanced layers, so each is one draw call:
// soft dots, soft streaks, and cloud puffs.

import * as THREE from 'three';
import { FLASH_FRAMES, BOLT_POINTS, FROST, EMBER } from './weather-fx.js';

/** Effect quality levels, best first. `tail`: points per tail; `puffs`: per storm cloud. */
export const QUALITY = {
  full: { label: 'Full', tail: 12, puffs: 80, motes: 28, pixelRatio: 1.5 },
  light: { label: 'Light', tail: 5, puffs: 32, motes: 12, pixelRatio: 1 },
  minimal: { label: 'Minimal', tail: 0, puffs: 0, motes: 0, pixelRatio: 0.75 },
};

const TAIL_POINTS = QUALITY.full.tail;
const TAIL_SPACING = 4;        // ticks between recorded tail points
const CLOUD_HEIGHT = 140;
const BOLT_LEAN = 0.4;         // how much of a 2D bolt's sideways run is kept in space
const SNAP_SIDES = 2;          // each snapped bond pulls back as two pieces
const POP_TICKS = 36;          // a newborn's pop
const WHITE = [255, 255, 255];
const FROST_RGB = [215, 245, 255];
const EMBER_RGB = [255, 140, 45];
const SPARK_RGB = [225, 235, 255];
const MOTE_RGB = [175, 195, 220];

/** Newborns pop in: from nothing, a little past full size, then settle. Multiplies the bead's radius. */
export function birthScale(age) {
  if (age >= POP_TICKS) return 1;
  const t = age / POP_TICKS - 1;
  return 1 + 2.7 * t * t * t + 1.7 * t * t;
}

// Fixed pseudo-random value in [0, 1) for item i
function hash(i, salt = 0) {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

const wrap = (v, size) => ((v % size) + size) % size;

export class Effects3D {
  constructor(scene, renderer2d, width, height) {
    this.renderer2d = renderer2d;
    this.W = width;
    this.H = height;
    this.level = QUALITY.full;
    this.frame = 0;
    this.lastTick = -1;

    this.dots = new DotLayer(scene, 1);
    this.streaks = new StreakLayer(scene, 1);
    this.clouds = new CloudLayer(scene, 2);

    // Strikes light the beads. Always present (at zero), since changing the
    // number of lights would recompile every material
    this.lights = [0, 1].map(() => {
      const light = new THREE.PointLight(0xffffff, 0, 0, 1);
      scene.add(light);
      return light;
    });

    this.tails = new WeakMap();   // entity -> { points, head, count, tick }
    this.snaps = new WeakMap();   // bond-break flash -> its two entities
  }

  /**
   * @param {object} view - this frame: { entities, heights, colors, element, showWeather, tick, viewHeight, fov }
   */
  update(view) {
    this.frame++;
    this.dots.begin();
    this.streaks.begin(view);
    this.clouds.begin(view.element);
    for (const light of this.lights) light.intensity = 0;

    this._tails(view);
    this._births(view);
    this._snaps(view);
    if (view.showWeather) {
      this._currents();
      this._blooms(view.element);
      this._lightning(view.element);
      this._clouds();
      this._particles();
    }

    this.dots.end();
    this.streaks.end();
    this.clouds.end();
    this.lastTick = view.tick;
  }

  // World px -> scene
  _x(x) { return x - this.W / 2; }
  _z(y) { return y - this.H / 2; }

  // ── Beads ────────────────────────────────────────────────────────────

  // Tails follow each bead's real past positions, at the height it had there
  _tails({ entities, heights, colors, element, tick }) {
    const points = this.level.tail;
    if (!points) return;
    const r2 = this.renderer2d;
    const strength = element.view3d.tail;
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      const y = heights[i];
      let t = this.tails.get(e);
      if (!t) {
        t = { points: new Float32Array(TAIL_POINTS * 3), head: 0, count: 0, tick: -Infinity };
        this.tails.set(e, t);
      }
      if (tick < t.tick) t.count = 0;   // the world was rewound
      if (t.count && this._jumped(e.x, e.y, t.points[t.head * 3], t.points[t.head * 3 + 2])) t.count = 0;
      if (!t.count || tick - t.tick >= TAIL_SPACING) {
        t.head = (t.head + 1) % TAIL_POINTS;
        t.points[t.head * 3] = e.x;
        t.points[t.head * 3 + 1] = y;
        t.points[t.head * 3 + 2] = e.y;
        t.count = Math.min(TAIL_POINTS, t.count + 1);
        t.tick = tick;
      }

      const n = Math.min(points, t.count);
      const presence = e.alive ? 1 : 1 - e.fadeProgress;
      const alpha = strength * presence * Math.min(1.3, 0.6 + r2.eGlowA[i]);
      const width = r2.eR[i] * 0.55;
      const rgb = colors[r2.eStep[i]];
      let px = e.x, py = y, pz = e.y;
      // Direction of the tail at p, shared by the two pieces that meet there
      let tx = 0, ty = 0, tz = 0;
      for (let k = 0; k < n; k++) {
        const o = ((t.head - k + TAIL_POINTS) % TAIL_POINTS) * 3;
        const qx = t.points[o], qy = t.points[o + 1], qz = t.points[o + 2];
        const f0 = 1 - k / n;
        const f1 = 1 - (k + 1) / n;
        const next = ((t.head - Math.min(k + 1, n - 1) + TAIL_POINTS) % TAIL_POINTS) * 3;
        const ux = t.points[next] - px, uy = t.points[next + 1] - py, uz = t.points[next + 2] - pz;
        if (Math.abs(px - qx) + Math.abs(pz - qz) + Math.abs(py - qy) > 0.2) {
          this.streaks.add(this._x(px), py, this._z(pz), width * f0, this._x(qx), qy, this._z(qz), width * f1,
            rgb, alpha * f0 * f0, alpha * f1 * f1);
          this.streaks.bend(tx, ty, tz, ux, uy, uz);
        }
        px = qx; py = qy; pz = qz;
        tx = ux; ty = uy; tz = uz;
      }
    }
  }

  _jumped(x, y, x0, y0) {
    return Math.abs(x - x0) > this.W / 4 || Math.abs(y - y0) > this.H / 4;
  }

  // A brief flash where a newborn pops in
  _births({ entities, heights, colors, element }) {
    const r2 = this.renderer2d;
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (e.age >= POP_TICKS || !e.alive) continue;
      const t = e.age / POP_TICKS;
      this.dots.add(this._x(e.x), heights[i], this._z(e.y), r2.eR[i] * (2 + 5 * t), colors[r2.eStep[i]], 0.9 * (1 - t));
      this.dots.add(this._x(e.x), heights[i], this._z(e.y), r2.eR[i] * 2.2, element.rimTint, 0.8 * (1 - t) * (1 - t));
    }
  }

  // A broken bond flashes and its two halves pull back to their beads
  _snaps({ entities, heights, element }) {
    const flashes = this.renderer2d.bondBreakFlashes;
    if (!flashes.length) return;
    let byPlace = null;
    let byEntity = null;
    for (const flash of flashes) {
      let ends = this.snaps.get(flash);
      if (!ends) {
        // The flash carries only positions; its beads are still exactly there
        if (!byPlace) {
          byPlace = new Map();
          for (const e of entities) byPlace.set(e.x * 4096 + e.y, e);
        }
        ends = [byPlace.get(flash.x1 * 4096 + flash.y1), byPlace.get(flash.x2 * 4096 + flash.y2)];
        this.snaps.set(flash, ends);
      }
      if (!byEntity) byEntity = new Map(entities.map((e, i) => [e, i]));
      const place = (e, x, y) => {
        const i = byEntity.get(e);
        return i === undefined ? [x, 30, y] : [e.x, heights[i], e.y];
      };
      const a = place(ends[0], flash.x1, flash.y1);
      const b = place(ends[1], flash.x2, flash.y2);
      let dx = b[0] - a[0];
      let dz = b[2] - a[2];
      if (Math.abs(dx) > this.W / 2) dx -= Math.sign(dx) * this.W;
      if (Math.abs(dz) > this.H / 2) dz -= Math.sign(dz) * this.H;
      const dy = b[1] - a[1];
      const left = 1 - flash.progress;
      const reach = 0.5 * left * left;
      for (let side = 0; side < SNAP_SIDES; side++) {
        const [x, y, z] = side ? b : a;
        const s = side ? -reach : reach;
        this.streaks.add(this._x(x), y, this._z(z), 1.6, this._x(x + dx * s), y + dy * s, this._z(z + dz * s), 2.6,
          element.bond, 0.5 * left, left);
        this.streaks.add(this._x(x), y, this._z(z), 0.5, this._x(x + dx * s), y + dy * s, this._z(z + dz * s), 1.1,
          WHITE, 0.4 * left, left);
      }
      if (flash.progress < 0.4) {
        const f = 1 - flash.progress / 0.4;
        this.dots.add(this._x(a[0] + dx / 2), a[1] + dy / 2, this._z(a[2] + dz / 2), 8 + 22 * (1 - f), WHITE, 0.9 * f);
      }
    }
  }

  // ── Weather ──────────────────────────────────────────────────────────

  // The 2D view's current streaks, drifting at different heights
  _currents() {
    const fx = this.renderer2d.weatherFx;
    for (let i = 0; i < fx.streakCount; i++) {
      const o = i * 5;
      const x = this._x(fx.streaks[o]);
      const z = this._z(fx.streaks[o + 1]);
      const y = 18 + 90 * hash(i);
      const alpha = Math.min(1, fx.streaks[o + 4] * 3);
      this.streaks.add(x, y, z, 0.9, x - fx.streaks[o + 2] * 2.5, y, z - fx.streaks[o + 3] * 2.5, 0.2, MOTE_RGB, alpha, 0);
    }
  }

  // Blooms well up: motes of warm light rising inside each one
  _blooms(element) {
    const fx = this.renderer2d.weatherFx;
    for (let b = 0; b < fx.bloomCount; b++) {
      const o = b * 4;
      const [bx, by, r, k] = [fx.blooms[o], fx.blooms[o + 1], fx.blooms[o + 2], fx.blooms[o + 3]];
      for (let m = 0; m < this.level.motes; m++) {
        const t = (this.frame * (0.002 + 0.002 * hash(m, 1)) + hash(m, 2)) % 1;
        const a = hash(m, 3) * Math.PI * 2 + this.frame * 0.001;
        const d = Math.sqrt(hash(m, 4)) * r * 0.9;
        const x = wrap(bx + Math.cos(a) * d, this.W);
        const z = wrap(by + Math.sin(a) * d, this.H);
        this.dots.add(this._x(x), 4 + 130 * t, this._z(z), 4 + 5 * hash(m, 5), element.bloomTint, 0.75 * k * Math.sin(Math.PI * t));
      }
      fx.eachCopy(bx, by, r * 0.5, (x, y) => {
        this.dots.add(this._x(x), 25, this._z(y), r * 1.1, element.bloomTint, 0.16 * k);
      });
    }
  }

  // The 2D view's strikes: the same bolt, coming down from the cloud
  _lightning(element) {
    const fx = this.renderer2d.weatherFx;
    let lit = 0;
    for (let f = 0; f < fx.fLife.length; f++) {
      if (fx.fLife[f] <= 0) continue;
      const a = fx.fLife[f] / FLASH_FRAMES;
      // Bring the strike's end onto the floor if the storm reaches past the edge
      const sx = wrap(fx.fX[f], this.W) - fx.fX[f];
      const sy = wrap(fx.fY[f], this.H) - fx.fY[f];
      const base = f * BOLT_POINTS * 2;
      let px, py, pz;
      for (let p = 0; p < BOLT_POINTS; p++) {
        const down = p / (BOLT_POINTS - 1);
        const x = this._x(fx.fX[f] + (fx.fBolt[base + p * 2] - fx.fX[f]) * BOLT_LEAN + sx);
        const z = this._z(fx.fY[f] + (fx.fBolt[base + p * 2 + 1] - fx.fY[f]) * BOLT_LEAN + sy);
        const y = CLOUD_HEIGHT * 1.3 * (1 - down);
        if (p) {
          this.streaks.add(px, py, pz, 1.1, x, y, z, 1.1, WHITE, a, a);
          this.dots.add((px + x) / 2, (py + y) / 2, (pz + z) / 2, 26, element.rimTint, 0.5 * a);
        }
        this.dots.add(x, y, z, 26, element.rimTint, 0.5 * a);
        px = x; py = y; pz = z;
      }
      this.dots.add(px, 4, pz, 60, element.rimTint, 0.6 * a);
      this.dots.add(px, 4, pz, 16, WHITE, a);
      if (lit < this.lights.length) {
        const light = this.lights[lit++];
        light.position.set(px, 95, pz);
        light.color.setRGB(element.rimTint[0] / 255, element.rimTint[1] / 255, element.rimTint[2] / 255, THREE.SRGBColorSpace);
        light.intensity = 900 * a;
      }
    }
  }

  // Slowly turning puffs over each storm, open toward the middle, brightened by strikes
  _clouds() {
    const count = this.level.puffs;
    if (!count) return;
    const fx = this.renderer2d.weatherFx;
    for (let s = 0; s < fx.stormCount; s++) {
      const o = s * 4;
      const [cx, cy, r, k] = [fx.storms[o], fx.storms[o + 1], fx.storms[o + 2], fx.storms[o + 3]];
      fx.eachCopy(cx, cy, r * 1.2, (x0, y0) => {
        for (let p = 0; p < count; p++) {
          const d = r * (0.2 + 0.85 * Math.sqrt(hash(p, 1)));
          const a = hash(p, 2) * Math.PI * 2 + this.frame * 0.0022 * (1.4 - d / r);
          const x = x0 + Math.cos(a) * d;
          const y = y0 + Math.sin(a) * d;
          // Fade out past the world's edge
          const out = Math.max(-x, x - this.W, -y, y - this.H, 0);
          const inside = 1 - out / (r * 0.45);
          if (inside <= 0) continue;
          let flash = 0;
          for (let f = 0; f < fx.fLife.length; f++) {
            if (fx.fLife[f] <= 0) continue;
            const q = Math.hypot(x - x0 - fx.fX[f] + cx, y - y0 - fx.fY[f] + cy) / r;
            flash += fx.fLife[f] / FLASH_FRAMES * Math.max(0, 1 - q);
          }
          const lift = hash(p, 3);
          this.clouds.add(this._x(x), CLOUD_HEIGHT + 50 * lift, this._z(y), r * (0.28 + 0.24 * hash(p, 4)),
            0.55 * k * inside * (0.45 + 0.55 * d / r), lift, a + p, flash);
        }
      });
    }
  }

  // The 2D view's storm particles: frost drifts down, embers rise, sparks jump
  _particles() {
    const fx = this.renderer2d.weatherFx;
    for (let i = 0; i < fx.pLife.length; i++) {
      if (fx.pLife[i] <= 0) continue;
      const t = fx.pLife[i] / fx.pMax[i];   // 1 -> 0 over life
      const x = this._x(wrap(fx.pX[i], this.W));
      const z = this._z(wrap(fx.pY[i], this.H));
      const kind = fx.pKind[i];
      if (kind === FROST) {
        const y = 10 + 110 * hash(i) + 30 * t;
        const a = Math.sin(Math.PI * t);
        this.dots.add(x, y, z, 5, FROST_RGB, a);
        this.streaks.add(x - 4, y, z, 0.5, x + 4, y, z, 0.5, FROST_RGB, a, a);
        this.streaks.add(x, y - 4, z, 0.5, x, y + 4, z, 0.5, FROST_RGB, a, a);
      } else if (kind === EMBER) {
        const y = 6 + (1 - t) * (70 + 90 * hash(i));
        this.dots.add(x, y, z, 6, EMBER_RGB, t);
        this.dots.add(x, y, z, 2.4, WHITE, 0.8 * t);
      } else {
        const y = 12 + 110 * hash(i + this.frame % 7);
        const len = fx.pB[i] * 2.2;
        this.streaks.add(x, y, z, 1, x + Math.cos(fx.pA[i]) * len, y + Math.sin(fx.pA[i] * 3) * len, z + Math.sin(fx.pA[i]) * len, 0.6,
          SPARK_RGB, t, t);
        this.dots.add(x, y, z, 6, SPARK_RGB, 0.7 * t);
      }
    }
  }
}

// ── Layers ─────────────────────────────────────────────────────────────

// Instanced quads refilled every frame. `layout` names the float attributes.
class Layer {
  constructor(scene, order, layout, material) {
    this.layout = layout;
    this.material = material;
    this.count = 0;
    this.capacity = 0;
    this.mesh = new THREE.Mesh(undefined, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    scene.add(this.mesh);
    this._grow(512);
  }

  begin() {
    this.count = 0;
  }

  end() {
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const [name, size] of Object.entries(this.layout)) {
      const attribute = this[name];
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * size);
      attribute.needsUpdate = true;
    }
  }

  // Index of the next free instance
  _next() {
    if (this.count === this.capacity) this._grow(this.capacity * 2);
    return this.count++;
  }

  _grow(capacity) {
    const old = this.mesh.geometry;
    const quad = new THREE.PlaneGeometry(2, 2);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    for (const [name, size] of Object.entries(this.layout)) {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
      attribute.setUsage(THREE.DynamicDrawUsage);
      if (this[name]) attribute.array.set(this[name].array);
      this[name] = attribute;
      geometry.setAttribute(name, attribute);
    }
    this.mesh.geometry = geometry;
    this.capacity = capacity;
    old.dispose();
  }
}

const glowing = { transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending };

class DotLayer extends Layer {
  constructor(scene, order) {
    super(scene, order, { aPlace: 4, aColor: 4 },
      new THREE.ShaderMaterial({ ...glowing, vertexShader: DOT_VERTEX, fragmentShader: DOT_FRAGMENT }));
  }

  add(x, y, z, radius, rgb, alpha) {
    const o = this._next() * 4;
    const p = this.aPlace.array;
    p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = radius;
    const c = this.aColor.array;
    c[o] = rgb[0] / 255; c[o + 1] = rgb[1] / 255; c[o + 2] = rgb[2] / 255; c[o + 3] = alpha;
  }
}

class StreakLayer extends Layer {
  constructor(scene, order) {
    super(scene, order, { aFrom: 4, aTo: 4, aColor: 4, aEnd: 1, aFromDir: 3, aToDir: 3 },
      new THREE.ShaderMaterial({ ...glowing, uniforms: { uPixel: { value: 0 } }, vertexShader: STREAK_VERTEX, fragmentShader: STREAK_FRAGMENT }));
  }

  begin({ viewHeight, fov }) {
    super.begin();
    // Size of a pixel at distance 1: thin streaks fade instead of flickering
    this.material.uniforms.uPixel.value = 2 * Math.tan(fov * Math.PI / 360) / viewHeight;
  }

  // From (x, y, z) with half-width w and opacity a, to (x1, y1, z1) with w1 and a1
  add(x, y, z, w, x1, y1, z1, w1, rgb, a, a1) {
    const i = this._next();
    const o = i * 4;
    const from = this.aFrom.array;
    const to = this.aTo.array;
    const c = this.aColor.array;
    from[o] = x; from[o + 1] = y; from[o + 2] = z; from[o + 3] = w;
    to[o] = x1; to[o + 1] = y1; to[o + 2] = z1; to[o + 3] = w1;
    c[o] = rgb[0] / 255; c[o + 1] = rgb[1] / 255; c[o + 2] = rgb[2] / 255; c[o + 3] = a;
    this.aEnd.array[i] = a1;
    this.aFromDir.array.fill(0, i * 3, i * 3 + 3);   // straight: ends square to the streak
    this.aToDir.array.fill(0, i * 3, i * 3 + 3);
  }

  // Directions at the two ends of the streak just added, so that pieces of a
  // curve meet without a gap. A zero direction leaves that end square.
  bend(tx, ty, tz, ux, uy, uz) {
    const o = (this.count - 1) * 3;
    const from = this.aFromDir.array;
    const to = this.aToDir.array;
    from[o] = tx; from[o + 1] = ty; from[o + 2] = tz;
    to[o] = ux; to[o + 1] = uy; to[o + 2] = uz;
  }
}

class CloudLayer extends Layer {
  constructor(scene, order) {
    super(scene, order, { aPlace: 4, aLook: 4 }, new THREE.ShaderMaterial({
      uniforms: {
        uPuff: { value: puffTexture() },
        uDark: { value: new THREE.Color() },
        uTop: { value: new THREE.Color() },
        uFlash: { value: new THREE.Color() },
      },
      vertexShader: CLOUD_VERTEX, fragmentShader: CLOUD_FRAGMENT,
      transparent: true, depthWrite: false, toneMapped: false,
    }));
  }

  // Cloud colors come from the element's storm gray and rim tint (display colors)
  begin(element) {
    super.begin();
    if (element === this.element) return;
    this.element = element;
    const u = this.material.uniforms;
    const gray = element.stormGray;
    const rim = element.rimTint;
    u.uDark.value.fromArray(gray.map((v, i) => (v * 0.18 + rim[i] * 0.02) / 255));
    u.uTop.value.fromArray(gray.map((v, i) => (v * 0.8 + rim[i] * 0.2) / 255));
    u.uFlash.value.fromArray(rim.map(v => (v * 0.6 + 255 * 0.4) / 255));
  }

  add(x, y, z, radius, alpha, lift, turn, flash) {
    const o = this._next() * 4;
    const p = this.aPlace.array;
    const l = this.aLook.array;
    p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = radius;
    l[o] = alpha; l[o + 1] = lift; l[o + 2] = turn; l[o + 3] = flash;
  }
}

// A soft, lumpy puff: overlapping blobs inside a round falloff
function puffTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  for (let i = 0; i < 70; i++) {
    const a = hash(i, 6) * Math.PI * 2;
    const d = Math.sqrt(hash(i, 7)) * size * 0.3;
    const r = size * (0.07 + 0.13 * hash(i, 8));
    const x = size / 2 + Math.cos(a) * d;
    const y = size / 2 + Math.sin(a) * d;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return new THREE.CanvasTexture(canvas);
}

// ── Shaders (colors are display colors, blended as in the 2D canvas) ────

const DOT_VERTEX = /* glsl */`
attribute vec4 aPlace;
attribute vec4 aColor;
varying vec2 vAt;
varying vec4 vColor;
void main() {
  vAt = position.xy;
  vColor = aColor;
  vec4 center = viewMatrix * vec4(aPlace.xyz, 1.0);
  center.xy += position.xy * aPlace.w;
  gl_Position = projectionMatrix * center;
}`;

const DOT_FRAGMENT = /* glsl */`
varying vec2 vAt;
varying vec4 vColor;
void main() {
  float f = max(0.0, 1.0 - length(vAt));
  gl_FragColor = vec4(vColor.rgb * (vColor.a * f * f), 1.0);
}`;

const STREAK_VERTEX = /* glsl */`
attribute vec4 aFrom;
attribute vec4 aTo;
attribute vec4 aColor;
attribute float aEnd;
attribute vec3 aFromDir;
attribute vec3 aToDir;
uniform float uPixel;
varying float vAcross;
varying vec4 vColor;
void main() {
  float along = position.x * 0.5 + 0.5;
  vec3 a = (viewMatrix * vec4(aFrom.xyz, 1.0)).xyz;
  vec3 b = (viewMatrix * vec4(aTo.xyz, 1.0)).xyz;
  vec3 p = mix(a, b, along);
  // Turn the ribbon toward the camera
  vec3 bend = position.x < 0.0 ? aFromDir : aToDir;
  vec3 dir = dot(bend, bend) > 1e-4 ? (viewMatrix * vec4(bend, 0.0)).xyz : b - a;
  vec3 side = cross(dir, p);
  side /= max(length(side), 1e-4);
  float width = mix(aFrom.w, aTo.w, along);
  float shown = max(width, uPixel * max(-p.z, 0.0));
  p += side * position.y * shown;
  vAcross = position.y;
  vColor = vec4(aColor.rgb, mix(aColor.a, aEnd, along) * width / max(shown, 1e-4));
  gl_Position = projectionMatrix * vec4(p, 1.0);
}`;

const STREAK_FRAGMENT = /* glsl */`
varying float vAcross;
varying vec4 vColor;
void main() {
  gl_FragColor = vec4(vColor.rgb * (vColor.a * (1.0 - vAcross * vAcross)), 1.0);
}`;

const CLOUD_VERTEX = /* glsl */`
attribute vec4 aPlace;
attribute vec4 aLook;   // opacity, height in the cloud, rotation, flash
varying vec2 vUv;
varying vec4 vLook;
varying float vUp;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  vLook = aLook;
  float c = cos(aLook.z), s = sin(aLook.z);
  vec2 corner = mat2(c, s, -s, c) * position.xy;
  vUp = corner.y;
  vec4 center = viewMatrix * vec4(aPlace.xyz, 1.0);
  center.xy += corner * aPlace.w * vec2(1.0, 0.7);
  gl_Position = projectionMatrix * center;
}`;

const CLOUD_FRAGMENT = /* glsl */`
uniform sampler2D uPuff;
uniform vec3 uDark, uTop, uFlash;
varying vec2 vUv;
varying vec4 vLook;
varying float vUp;
void main() {
  float puff = texture2D(uPuff, vUv).a;
  float light = clamp(0.1 + 0.5 * vLook.y + 0.55 * vUp + 0.4 * (puff - 0.4), 0.0, 1.0);
  vec3 color = mix(uDark, uTop, light) + uFlash * vLook.w * (0.35 + 0.5 * puff);
  gl_FragColor = vec4(color, puff * vLook.x);
}`;
