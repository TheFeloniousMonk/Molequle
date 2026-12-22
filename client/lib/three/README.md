Three.js r188 (npm `three@0.188.0`, MIT), used only by the 3D view (`client/js/view3d.js`).

Unmodified files from the npm package: `build/three.module.js`, `build/three.core.js`,
`examples/jsm/controls/OrbitControls.js` and `LICENSE`. The import map in
`client/index.html` points `three` here. Nothing is downloaded by the browser until
the 3D view is first opened. To upgrade, replace all four from the same release.
