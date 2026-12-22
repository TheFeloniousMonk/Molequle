// labels3d.js — Names floating above their beads in the 3D view (visual only).

import * as THREE from 'three';

const NEAR = 500;    // px from the camera at which names start to fade
const FAR = 2600;    // and are faintest

export class Labels3D {
  /**
   * @param {object} view - the View3D
   * @param {DotNames} names
   */
  constructor(view, names) {
    this.view = view;
    this.names = names;
    this.el = document.createElement('div');
    this.el.id = 'bead-labels';
    view.container.appendChild(this.el);
    this.labels = new Map();   // entity id -> element
    this.at = new THREE.Vector3();
  }

  /** Every frame, once the camera and the beads are in place. */
  update(entities) {
    if (!this.names.size && !this.labels.size) return;
    const { camera, width, height } = this.view;
    const p = this.view.spotPos.array;
    const r2 = this.view.renderer2d;
    camera.updateMatrixWorld();
    const seen = new Set();
    for (let i = 0; i < entities.length; i++) {
      const name = this.names.get(entities[i].id);
      if (!name) continue;
      const e = entities[i];
      seen.add(e.id);
      let label = this.labels.get(e.id);
      if (!label) {
        label = document.createElement('span');
        this.labels.set(e.id, label);
        this.el.appendChild(label);
      }
      if (label.textContent !== name) label.textContent = name;   // text, never markup

      const at = this.at.set(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]).applyMatrix4(camera.matrixWorldInverse);
      const depth = -at.z;
      at.y += r2.eR[i] * 1.5;
      at.applyMatrix4(camera.projectionMatrix);
      const shown = depth > camera.near && Math.abs(at.x) < 1.1 && Math.abs(at.y) < 1.1;
      label.hidden = !shown;
      if (!shown) continue;
      const far = Math.min(1, Math.max(0, (depth - NEAR) / (FAR - NEAR)));
      label.style.opacity = ((1 - 0.5 * far) * (e.alive ? 1 : 1 - e.fadeProgress)).toFixed(2);
      label.style.transform = `translate(${((at.x + 1) / 2 * width).toFixed(1)}px, ${((1 - at.y) / 2 * height).toFixed(1)}px) translate(-50%, -100%)`;
    }
    for (const [id, label] of this.labels) {
      if (seen.has(id)) continue;
      label.remove();
      this.labels.delete(id);
    }
  }
}
