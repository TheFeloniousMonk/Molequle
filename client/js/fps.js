// fps.js — Frame-rate readout: frames per second, and the time each frame
// spends stepping the simulation and drawing (CPU side; GPU work isn't included).

const REFRESH_MS = 500;

export class FpsMeter {
  constructor(parent) {
    this.el = document.createElement('div');
    this.el.id = 'fps-meter';
    this.el.hidden = true;
    parent.appendChild(this.el);
    this._restart(performance.now());
  }

  set visible(on) {
    this.el.hidden = !on;
    this._restart(performance.now());
  }

  _restart(now) {
    this.since = now;
    this.frames = 0;
    this.simMs = 0;
    this.drawMs = 0;
  }

  /** Record one frame. Times are performance.now() values around each part. */
  frame(start, simulated, drawn) {
    if (this.el.hidden) return;
    this.frames++;
    this.simMs += simulated - start;
    this.drawMs += drawn - simulated;
    const elapsed = drawn - this.since;
    if (elapsed < REFRESH_MS) return;
    const per = ms => (ms / this.frames).toFixed(1);
    this.el.textContent = `${Math.round(this.frames * 1000 / elapsed)} fps · sim ${per(this.simMs)} ms · draw ${per(this.drawMs)} ms`;
    this._restart(drawn);
  }
}
