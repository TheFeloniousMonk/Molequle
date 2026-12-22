// graphics.js — What this browser can draw 3D with, asked before Three.js loads.

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

/** 'none' (no WebGL 2), 'software' (WebGL 2 without a graphics card) or 'ok'. */
export function checkGraphics() {
  const context = (options) => document.createElement('canvas').getContext('webgl2', options);
  const gl = context();
  if (!gl) return 'none';
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();   // browsers allow only a few at a time
  if (SOFTWARE.test(name)) return 'software';
  const fast = context({ failIfMajorPerformanceCaveat: true });
  fast?.getExtension('WEBGL_lose_context')?.loseContext();
  return fast ? 'ok' : 'software';
}

let hideTimer = 0;

/** A plain message over the view, gone after a while or on a click. */
export function showNotice(container, text) {
  let notice = document.getElementById('view-notice');
  if (!notice) {
    notice = document.createElement('div');
    notice.id = 'view-notice';
    notice.setAttribute('role', 'status');
    notice.addEventListener('click', () => notice.remove());
    container.appendChild(notice);
  }
  notice.textContent = text;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => notice.remove(), 15000);
}
