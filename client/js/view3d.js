// view3d.js — Real-time 3D view of the world (visual only).
//
// An alternative to Renderer.render() for the same frame: the 2D renderer
// still works out every bead's color, size and glow, the bond list and the
// trail layer (Renderer.renderGround), and this module places those in space.
// It reads the world and never writes to it or draws random numbers, so
// switching views cannot change a seed's history.
//
// World px map to scene units 1:1, centered: x -> x, y -> z, height -> y.
// Height is not part of the simulation. It is derived from each entity's state
// (see beadHeight) and means nothing to the physics.
//
// Loaded on demand by main.js, together with Three.js (client/lib/three).

import * as THREE from 'three';
import { OrbitControls } from '../lib/three/OrbitControls.js';
import { RAMP_STEPS } from './sprites.js';
import { seasonDeviation, vignetteAlpha } from './renderer.js';
import { Effects3D, QUALITY, birthScale } from './effects3d.js';
import { Follow3D } from './follow3d.js';
import { Labels3D } from './labels3d.js';

const WORLD_W = 1920;
const WORLD_H = 1080;
const BACKGROUND = 0x06070b;
const WARM = new THREE.Color(1.0, 0.62, 0.36);
const COOL = new THREE.Color(0.42, 0.6, 1.0);
const BOND_SIDES = 6;

/** Height of a bead's center: newborns rise as they grow, volatile beads float higher, the dying sink. */
function beadHeight(e, r, growthDuration) {
  const grown = growthDuration > 0 ? Math.min(1, e.age / growthDuration) : 1;
  const presence = e.alive ? 1 : 1 - e.fadeProgress;
  return r + (8 + 60 * e.volatility) * grown * presence;
}

export class View3D {
  /**
   * @param {HTMLElement} container - element the 3D canvas fills
   * @param {Renderer} renderer - the 2D renderer, source of colors, sizes, bonds and trails
   * @param {LifeLog} lifeLog - what is known of each bead's life, for the follow readout
   * @param {DotNames} names
   */
  constructor(container, renderer, lifeLog, names) {
    this.container = container;
    this.renderer2d = renderer;
    this.names = names;

    this.gl = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.gl.toneMapping = THREE.NeutralToneMapping;
    this.canvas = this.gl.domElement;
    this.canvas.id = 'view3d-canvas';
    this.canvas.style.display = '';   // Three.js sets it to block, which would keep 3D showing behind 2D
    container.appendChild(this.canvas);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(BACKGROUND);
    this.scene.environment = makeEnvironment(this.gl);

    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 5, 8000);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.485;   // stay above the floor
    this.controls.minDistance = 60;
    this.controls.maxDistance = 3500;

    this.sun = new THREE.DirectionalLight(0xffffff, 1.6);
    this.sky = new THREE.HemisphereLight(0xffffff, 0x202028, 0.5);
    this.scene.add(this.sun, this.sky);
    this.vignette = document.createElement('div');
    this.vignette.id = 'view3d-vignette';
    container.appendChild(this.vignette);

    this._buildFloor();
    this._buildMaterials();
    this.beadCapacity = 0;
    this.bondCapacity = 0;
    // Made up front: a world can have no bonds yet, or no beads at all
    this._growBeads(0);
    this._growBonds(0);
    this.effects = new Effects3D(this.scene, renderer, WORLD_W, WORLD_H);
    this.quality = 'full';
    this.palette = new Float32Array(RAMP_STEPS * 3);   // linear color per ramp step

    this.width = 0;
    this.height = 0;
    this._resize();
    this.resetCamera();
    this.follow = new Follow3D(this, lifeLog, names, WORLD_W, WORLD_H);
    this.labels = new Labels3D(this, names);
  }

  /** Whole floor in frame, seen from above the lower edge. */
  resetCamera() {
    const halfTan = Math.tan(this.camera.fov * Math.PI / 360);
    const distance = Math.max(WORLD_W / 2 / (halfTan * this.camera.aspect), WORLD_H / 2 / halfTan) * 1.02;
    const elevation = 50 * Math.PI / 180;
    this.controls.target.set(0, 0, 30);
    this.camera.position.set(0, Math.sin(elevation) * distance, 30 + Math.cos(elevation) * distance);
    this.controls.update();
  }

  /** @param {string} name - a key of QUALITY (effects3d.js) */
  setQuality(name) {
    this.quality = name in QUALITY ? name : 'full';
    this.effects.level = QUALITY[this.quality];
  }

  // Same arguments as Renderer.render()
  render(entities, contextMap, config, weatherSystem) {
    this._resize();
    const frame = this.renderer2d.renderGround(this.floorCtx, 1, entities, contextMap, config, weatherSystem);
    this.floorTexture.needsUpdate = true;
    this._applyLook(frame, config);
    this._applySeason(frame.showWeather ? seasonDeviation(weatherSystem, config) : 0);
    this._updateBeads(entities, frame.element, config);
    this.follow.update(entities, config);
    this.controls.update();
    this.labels.update(entities);
    this._updateBonds(entities);
    this.effects.update({
      entities, heights: this.heights, colors: frame.atlas.colors, element: frame.element, showWeather: frame.showWeather,
      tick: config.currentTick || 0, viewHeight: this.height * this.ratio, fov: this.camera.fov,
    });
    this.gl.render(this.scene, this.camera);
  }

  // ── Scene ────────────────────────────────────────────────────────────

  _buildFloor() {
    const canvas = document.createElement('canvas');
    canvas.width = WORLD_W;
    canvas.height = WORLD_H;
    this.floorCtx = canvas.getContext('2d', { alpha: false });
    // Copied to the GPU every frame, so keep it a plain copy: no color space
    // (sRGB textures take a much slower path), no flip, no mipmaps
    this.floorTexture = new THREE.CanvasTexture(canvas);
    this.floorTexture.colorSpace = THREE.NoColorSpace;
    this.floorTexture.flipY = false;
    this.floorTexture.generateMipmaps = false;
    this.floorTexture.minFilter = THREE.LinearFilter;

    // No depth writes: glows that dip below the floor fade out instead of
    // being cut off in a hard line (the camera never goes below it)
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_W, WORLD_H).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: { uMap: { value: this.floorTexture } },
        vertexShader: FLOOR_VERTEX, fragmentShader: FLOOR_FRAGMENT, depthWrite: false, toneMapped: false,
      })
    );
    floor.renderOrder = -3;
    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(floor.geometry),
      new THREE.LineBasicMaterial({ color: 0x2a3644, toneMapped: false, depthWrite: false })
    );
    edge.renderOrder = -2;
    this.scene.add(floor, edge);
  }

  _buildMaterials() {
    this.look = {
      uGray: { value: new THREE.Color() },
      uRimColor: { value: new THREE.Color() },
      uRim: { value: 0 },
      uSelf: { value: 0 },
      uCore: { value: 0 },
      uCoreWhite: { value: 0 },
      uCoreTint: { value: new THREE.Color() },
      uCoreGain: { value: 1 },
      uAlpha: { value: 1 },
      uLit: { value: 1 },
    };
    this.beadMaterial = new THREE.MeshStandardMaterial();
    this.beadMaterial.onBeforeCompile = shader => patchBeadShader(shader, this.look);
    this.bondMaterial = new THREE.MeshStandardMaterial({ roughness: 0.4 });
    this.haloMaterial = new THREE.ShaderMaterial({
      vertexShader: SPOT_VERTEX, fragmentShader: HALO_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    // One quad on the floor per bead: adds the bead's light and takes away its
    // shadow in one pass (premultiplied blending)
    this.poolMaterial = new THREE.ShaderMaterial({
      defines: { ON_FLOOR: 1 },
      vertexShader: SPOT_VERTEX, fragmentShader: POOL_FRAGMENT,
      transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.beadGeometry = new THREE.SphereGeometry(1, 24, 16);
    this.bondGeometry = new THREE.CylinderGeometry(1, 1, 1, BOND_SIDES, 1, true);
  }

  // Material settings and palette for the current element; only when they change
  _applyLook({ element, atlas, lit }, config) {
    if (atlas === this.lookAtlas) return;
    this.lookAtlas = atlas;
    const look = element.view3d;
    const u = this.look;
    setSrgb(u.uGray.value, element.stormGray);
    setSrgb(u.uRimColor.value, element.rimTint);
    u.uRim.value = look.rim;
    u.uSelf.value = look.selfLight;
    u.uCore.value = look.core;
    u.uCoreWhite.value = look.coreWhite;
    setSrgb(u.uCoreTint.value, look.coreTint || [255, 255, 255]);
    u.uCoreGain.value = look.coreGain ?? 1.3;
    u.uAlpha.value = look.alpha;
    u.uLit.value = lit ? 1 : 0;

    const m = this.beadMaterial;
    m.metalness = look.metalness;
    m.roughness = look.roughness;
    m.envMapIntensity = look.reflection;
    if (m.transparent !== look.alpha < 1) {
      m.transparent = look.alpha < 1;
      m.needsUpdate = true;   // opaque materials compile without alpha
    }

    setSrgb(this.bondMaterial.color, element.bond);
    setSrgb(this.bondMaterial.emissive, element.bond).multiplyScalar(look.bondLight);
    this.bondMaterial.metalness = look.metalness;

    const c = new THREE.Color();
    for (let s = 0; s < RAMP_STEPS; s++) setSrgb(c, atlas.colors[s]).toArray(this.palette, s * 3);

    // The 2D light angle is clockwise from +x on screen, i.e. from +x toward +z
    const a = (config.lightAngle ?? 225) * Math.PI / 180;
    this.sun.position.set(Math.cos(a), 1.3, Math.sin(a));
    this.scene.environmentRotation.y = -a;
  }

  // Warm summers and cool winters: the light's color, and a deeper vignette in the cold
  _applySeason(deviation) {
    const tint = deviation > 0 ? WARM : COOL;
    const amount = Math.min(1, Math.abs(deviation) * 1.4);
    this.sun.color.setRGB(1, 1, 1).lerp(tint, amount * 0.6);
    this.sky.color.setRGB(0.75, 0.82, 1).lerp(tint, amount);
    const alpha = vignetteAlpha(deviation).toFixed(2);
    if (alpha !== this.vignetteShown) this.vignette.style.opacity = this.vignetteShown = alpha;
  }

  // ── Beads ────────────────────────────────────────────────────────────

  _updateBeads(entities, element, config) {
    const n = entities.length;
    if (n > this.beadCapacity) this._growBeads(n);
    const r2 = this.renderer2d;
    const look = element.view3d;
    const growthDuration = config.sizeGrowthDuration ?? 600;
    const matrix = this.beads.instanceMatrix.array;
    const color = this.beads.instanceColor.array;
    const fx = this.beadFx.array;
    const spotPos = this.spotPos.array;
    const spotColor = this.spotColor.array;
    const colors = this.lookAtlas.colors;

    for (let i = 0; i < n; i++) {
      const e = entities[i];
      const r = r2.eR[i] * birthScale(e.age);
      const x = r2.eX[i] - WORLD_W / 2;
      const z = r2.eY[i] - WORLD_H / 2;
      const y = beadHeight(e, r, growthDuration);
      this.heights[i] = y;

      const s = i * 4;
      const step = r2.eStep[i];
      const opacity = e.alive ? 1 : 1 - e.fadeProgress;
      // Halo and floor pool share position and color; w is the glow radius
      const rgb = colors[step];
      spotPos[s] = x;
      spotPos[s + 1] = y;
      spotPos[s + 2] = z;
      spotPos[s + 3] = opacity > 0 ? r2.eGlowR[i] : 0;
      spotColor[s] = rgb[0] / 255;
      spotColor[s + 1] = rgb[1] / 255;
      spotColor[s + 2] = rgb[2] / 255;
      spotColor[s + 3] = opacity > 0 ? r2.eGlowA[i] * look.halo : 0;
    }

    const order = this._drawOrder(n, look.alpha < 1);
    for (let k = 0; k < n; k++) {
      const i = order[k];
      const e = entities[i];
      const m = k * 16;
      matrix[m] = matrix[m + 5] = matrix[m + 10] = r2.eR[i] * birthScale(e.age);
      matrix[m + 12] = spotPos[i * 4];
      matrix[m + 13] = spotPos[i * 4 + 1];
      matrix[m + 14] = spotPos[i * 4 + 2];

      const step = r2.eStep[i];
      color[k * 3] = this.palette[step * 3];
      color[k * 3 + 1] = this.palette[step * 3 + 1];
      color[k * 3 + 2] = this.palette[step * 3 + 2];

      const opacity = e.alive ? 1 : 1 - e.fadeProgress;
      fx[k * 3] = opacity;
      fx[k * 3 + 1] = opacity > 0 ? r2.eGrayA[i] / opacity : 0;
      fx[k * 3 + 2] = opacity > 0 ? r2.eBodyA[i] / (opacity * element.bodyAlpha) : 0;
    }
    this.beads.count = n;
    this.spotGeometry.instanceCount = n;
    this.beads.instanceMatrix.needsUpdate = true;
    this.beads.instanceColor.needsUpdate = true;
    this.beadFx.needsUpdate = true;
    this.spotPos.needsUpdate = true;
    this.spotColor.needsUpdate = true;
  }

  // Entity indices in drawing order. See-through beads go farthest first, so
  // that each is drawn over the ones behind it; solid ones need no order.
  _drawOrder(n, seeThrough) {
    const order = this.order;
    for (let i = 0; i < n; i++) order[i] = i;
    if (!seeThrough) return order;
    const v = this.camera.matrixWorldInverse.elements;   // third row: depth along the view
    const depths = this.depths;
    const p = this.spotPos.array;
    for (let i = 0; i < n; i++) depths[i] = p[i * 4] * v[2] + p[i * 4 + 1] * v[6] + p[i * 4 + 2] * v[10];
    return order.subarray(0, n).sort((a, b) => depths[a] - depths[b]);
  }

  _growBeads(n) {
    const cap = Math.max(n, this.beadCapacity * 2, 512);
    this.beadCapacity = cap;
    this.heights = new Float32Array(cap);
    this.depths = new Float32Array(cap);
    this.order = new Uint32Array(cap);   // bead drawing order (see _drawOrder)
    if (this.beads) {
      this.scene.remove(this.beads, this.halos, this.pools);
      this.beads.dispose();
      this.spotGeometry.dispose();
    }
    this.beadFx = dynamicAttribute(cap, 3);
    this.beadGeometry.setAttribute('aFx', this.beadFx);
    this.beads = instancedMesh(this.beadGeometry, this.beadMaterial, cap);

    const quad = new THREE.PlaneGeometry(2, 2);
    this.spotGeometry = new THREE.InstancedBufferGeometry();
    this.spotGeometry.index = quad.index;
    this.spotGeometry.setAttribute('position', quad.attributes.position);
    this.spotPos = dynamicAttribute(cap, 4);
    this.spotColor = dynamicAttribute(cap, 4);
    this.spotGeometry.setAttribute('aSpot', this.spotPos);
    this.spotGeometry.setAttribute('aColor', this.spotColor);
    this.halos = new THREE.Mesh(this.spotGeometry, this.haloMaterial);
    this.pools = new THREE.Mesh(this.spotGeometry, this.poolMaterial);
    this.halos.frustumCulled = this.pools.frustumCulled = false;
    this.pools.renderOrder = -1;
    this.halos.renderOrder = 1;
    this.scene.add(this.beads, this.halos, this.pools);
  }

  // ── Bonds ────────────────────────────────────────────────────────────

  _updateBonds(entities) {
    const r2 = this.renderer2d;
    // A bond across the world's edge is drawn as two pieces
    if (r2.bondCount * 2 > this.bondCapacity) this._growBonds(r2.bondCount * 2);
    this.bondsDrawn = 0;
    for (let k = 0; k < r2.bondCount; k++) {
      const i = r2.bondI[k];
      const j = r2.bondJ[k];
      const a = entities[i];
      const b = entities[j];
      const strength = r2.bondStrength[k];
      const ya = this.heights[i];
      const yb = this.heights[j];
      let dx = b.x - a.x;
      let dz = b.y - a.y;
      const wrapX = Math.abs(dx) > WORLD_W / 2;
      const wrapZ = Math.abs(dz) > WORLD_H / 2;
      if (!wrapX && !wrapZ) {
        this._pushBond(a.x, ya, a.y, dx, yb - ya, dz, strength);
        continue;
      }
      if (wrapX) dx -= Math.sign(dx) * WORLD_W;
      if (wrapZ) dz -= Math.sign(dz) * WORLD_H;
      // Each piece stops where it reaches the edge (the corner case leaves a
      // small gap rather than sticking out past the floor)
      const fromA = Math.min(edgeFraction(a.x, dx, WORLD_W), edgeFraction(a.y, dz, WORLD_H));
      const fromB = Math.min(edgeFraction(b.x, -dx, WORLD_W), edgeFraction(b.y, -dz, WORLD_H));
      const dy = yb - ya;
      this._pushBond(a.x, ya, a.y, dx * fromA, dy * fromA, dz * fromA, strength);
      this._pushBond(b.x, yb, b.y, -dx * fromB, -dy * fromB, -dz * fromB, strength);
    }
    this.bonds.count = this.bondsDrawn;
    this.bonds.instanceMatrix.needsUpdate = true;
    this.bonds.instanceColor.needsUpdate = true;
  }

  // A strut from (x, y, z) along (dx, dy, dz): the unit cylinder's y axis is
  // stretched to the bond vector, its x and z axes to the strut's radius
  _pushBond(x, y, z, dx, dy, dz, strength) {
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (length < 1e-3) return;
    const radius = 0.4 + 0.7 * strength;
    const flat = Math.sqrt(dx * dx + dz * dz);
    // Unit vector perpendicular to the strut, in the floor plane
    const px = flat > 1e-6 ? -dz / flat : 1;
    const pz = flat > 1e-6 ? dx / flat : 0;
    const m = this.bonds.instanceMatrix.array;
    const o = this.bondsDrawn * 16;
    m[o] = px * radius;
    m[o + 1] = 0;
    m[o + 2] = pz * radius;
    m[o + 4] = dx;
    m[o + 5] = dy;
    m[o + 6] = dz;
    // Third axis: p x d, normalized
    m[o + 8] = -pz * dy / length * radius;
    m[o + 9] = (pz * dx - px * dz) / length * radius;
    m[o + 10] = px * dy / length * radius;
    m[o + 12] = x + dx / 2 - WORLD_W / 2;
    m[o + 13] = y + dy / 2;
    m[o + 14] = z + dz / 2 - WORLD_H / 2;
    // Weak bonds fade toward the background, like their alpha in 2D
    const c = this.bonds.instanceColor.array;
    c.fill(0.08 + 0.92 * Math.min(1, strength), this.bondsDrawn * 3, this.bondsDrawn * 3 + 3);
    this.bondsDrawn++;
  }

  _growBonds(n) {
    const cap = Math.max(n, this.bondCapacity * 2, 1024);
    this.bondCapacity = cap;
    if (this.bonds) {
      this.scene.remove(this.bonds);
      this.bonds.dispose();
    }
    this.bonds = instancedMesh(this.bondGeometry, this.bondMaterial, cap);
    this.scene.add(this.bonds);
  }

  // ── Setup helpers ────────────────────────────────────────────────────

  _resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, QUALITY[this.quality].pixelRatio);
    if ((w === this.width && h === this.height && ratio === this.ratio) || !w || !h) return;
    this.width = w;
    this.height = h;
    this.ratio = ratio;
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}

/** Fraction of a step `d` from `p` that stays inside [0, size]. */
function edgeFraction(p, d, size) {
  if (d === 0) return 1;
  const room = d > 0 ? size - p : p;
  return Math.max(0, Math.min(1, room / Math.abs(d)));
}

function setSrgb(color, [r, g, b]) {
  return color.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
}

function dynamicAttribute(count, size) {
  return new THREE.InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage);
}

function instancedMesh(geometry, material, capacity) {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = dynamicAttribute(capacity, 3);
  for (let i = 0; i < capacity; i++) mesh.instanceMatrix.array[i * 16 + 15] = 1;
  mesh.frustumCulled = false;   // instances are spread over the whole floor
  return mesh;
}

// A small studio for reflections: a dark room with a large soft panel above, a
// bright one on the light's side (+x, turned to the light angle) and a cool strip opposite
function makeEnvironment(gl) {
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 16),
    new THREE.MeshBasicMaterial({ color: 0x2c2f36, side: THREE.BackSide })
  ));
  const panel = (w, h, x, y, z, r, g, b) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide })
    );
    mesh.position.set(x, y, z);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel(34, 34, 0, 30, 0, 2.6, 2.6, 2.7);
  panel(16, 22, 28, 20, 0, 9, 8.8, 8.4);
  panel(8, 30, -30, 10, 10, 1.6, 1.9, 2.6);
  const pmrem = new THREE.PMREMGenerator(gl);
  const target = pmrem.fromScene(room, 0.02);
  pmrem.dispose();
  room.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  return target.texture;
}

// ── Shaders ────────────────────────────────────────────────────────────

// Adds to the standard lit material: dissolve while dying, storm graying, and
// the element's own light (self light, a hot core facing the viewer, a rim)
function patchBeadShader(shader, uniforms) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 aFx;\nvarying vec3 vFx;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFx = aFx;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec3 vFx;   // opacity, storm gray, brightness
uniform vec3 uGray;
uniform vec3 uRimColor;
uniform vec3 uCoreTint;
uniform float uCoreGain, uRim, uSelf, uCore, uCoreWhite, uAlpha, uLit;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
// Dying beads dissolve in a fixed screen pattern, so they need no sorting
if (vFx.x < 1.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= vFx.x) discard;
diffuseColor.rgb = mix(diffuseColor.rgb * vFx.z, uGray, vFx.y);`)
    .replace('#include <opaque_fragment>', `
float facing = saturate(dot(normal, normalize(vViewPosition)));
float edge = pow(1.0 - facing, 2.5);
vec3 own = diffuseColor.rgb;
float glowing = 1.0 - vFx.y;
outgoingLight += own * uSelf * glowing;
// The core: own color, then coreTint, then white with rising heat. Brighter beads run hotter
float heat = pow(facing, 3.0) * uCoreWhite * min(1.0, 0.35 + own.r * 0.4 + own.g * 0.8);
vec3 hot = mix(mix(own, uCoreTint, smoothstep(0.0, 0.6, heat)), vec3(1.0), smoothstep(0.45, 0.85, heat));
outgoingLight = mix(outgoingLight, uCoreGain * hot, uCore * smoothstep(0.0, 0.3, heat) * glowing);
outgoingLight += uRimColor * uRim * edge;
outgoingLight = mix(own, outgoingLight, uLit);
diffuseColor.a = mix(uAlpha, 1.0, edge);
#include <opaque_fragment>`);
}

// The floor canvas as it is: its colors are already display colors
const FLOOR_VERTEX = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = vec2(uv.x, 1.0 - uv.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FLOOR_FRAGMENT = /* glsl */`
uniform sampler2D uMap;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(uMap, vUv).rgb, 1.0);
}`;

// Instanced quads: camera-facing halos, or pools lying on the floor. Colors
// stay in sRGB and are added as in the 2D canvas.
const SPOT_VERTEX = /* glsl */`
attribute vec4 aSpot;    // position, glow radius
attribute vec4 aColor;   // color, glow strength
varying vec2 vUv;
varying vec4 vColor;
varying float vHeight;
void main() {
  vUv = position.xy;
  vColor = aColor;
  vHeight = aSpot.y;
#ifdef ON_FLOOR
  float size = aSpot.w * 1.5 + aSpot.y * 0.5;
  gl_Position = projectionMatrix * viewMatrix * vec4(aSpot.x + position.x * size, 0.0, aSpot.z + position.y * size, 1.0);
#else
  vec4 center = viewMatrix * vec4(aSpot.xyz, 1.0);
  center.xy += position.xy * aSpot.w * 1.25;
  gl_Position = projectionMatrix * center;
#endif
}`;

const HALO_FRAGMENT = /* glsl */`
varying vec2 vUv;
varying vec4 vColor;
void main() {
  float f = max(0.0, 1.0 - length(vUv));
  gl_FragColor = vec4(vColor.rgb * (vColor.a * f * f * f), 1.0);
}`;

const POOL_FRAGMENT = /* glsl */`
varying vec2 vUv;
varying vec4 vColor;
varying float vHeight;
void main() {
  float d = length(vUv);
  float f = max(0.0, 1.0 - d);
  float near = 1.0 / (1.0 + vHeight * 0.03);
  float shadow = 0.6 * near * smoothstep(0.55, 0.0, d);
  gl_FragColor = vec4(vColor.rgb * (vColor.a * 0.45 * near * f * f), shadow);
}`;
