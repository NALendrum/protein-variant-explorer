# Multi-scale camera in Mol* (molstar 5.13.1)

Research note, 2026-12-11. Primary source unless stated otherwise: the pinned package at
`app/node_modules/molstar/lib` (`app/node_modules/molstar/package.json:3` → `"version": "5.13.1"`).
Line numbers refer to the shipped ESM `.js` files in that tree.
Claims not read from source are marked `[assumed]`.

This note has no ADR status. It supports CONTEXT decisions 14, 24, 25, 26 (beat 3,
the atom-to-cell zoom) and decision 20 (arbitrary genes eventually).

---

## 1. Does Mol* reset/re-fit the camera when state objects are added?

Yes, on every scene commit, unless you turn it off.

- `mol-canvas3d/canvas3d.js:799-826` — `commitScene()` runs whenever `scene.needsCommit`.
  Two separate things happen there:
  - `:813-815` — `if (!p.camera.manualReset && (reprCount.value === 0 || shouldResetCamera())) { cameraResetRequested = true; }`
  - `:818-819` — `if (!p.camera.manualReset && scene.boundingSphere.radius > 0) { camera.setState({ radiusMax: getSceneRadius() }, 0); }`
- `:774-797` — `shouldResetCamera()` returns true when any **visible** renderable sits outside the
  camera sphere or when `b.radius > camera.state.radiusMax`, and it was not inside the previous
  visible bounding sphere. It returns false while `camera.transition.inTransition`.
- `:741-771` — `resolveCameraReset()` applies the pending reset: it focuses
  `scene.boundingSphereVisible` (`:748-760`) and calls
  `camera.setState({ ...snapshot, radiusMax: getSceneRadius() }, duration, ...)` (`:763`).
- Default reset duration is 250 ms (`:92`). `getSceneRadius()` = `scene.boundingSphere.radius * p.sceneRadiusFactor`, factor default `1` (`:331-333`, `:95`).

### Supported off-switch

`camera.manualReset`, a hidden boolean Canvas3D prop:

- defined `canvas3d.js:66` — `manualReset: PD.Boolean(false, { isHidden: true })`
- honoured at `:813` and `:818`
- settable at runtime `:1169-1170` — `plugin.canvas3d.setProps({ camera: { manualReset: true } })`
- Mol* uses it itself exactly this way: `mol-plugin/behavior/dynamic/volume-streaming/behavior.js:303-312`.

There is **no** `PluginConfig` entry for camera reset. `manualReset` is the only switch.
`resolveCameraReset()` itself does **not** check `manualReset`, so explicit
`requestCameraReset` / `plugin.managers.camera.*` still work with the flag on — only the
*automatic* path and the automatic `radiusMax` rewrite are disabled.

---

## 2. How the scene bounding sphere controls the camera

### 2a. `setState` clamps `radius` — this is the bug

`mol-canvas3d/camera/transition.js:14-31` (`CameraTransitionManager.apply`, called by
`Camera.setState`):

```js
Camera.copySnapshot(this._target, to);
if (this._target.radius > this._target.radiusMax) {
    this._target.radius = this._target.radiusMax;   // line 22-24
}
if (this._target.radius < 0.01) this._target.radius = 0.01;
```

**Any `radius` above `radiusMax` is silently truncated**, for `durationMs = 0` too.
`position` is *not* clamped. This matches the runtime probe: scene sphere 64390, camera
`radius` 64390 (clamped), `position` (0, 0, 182919) ≈ 70000 / sin(22.5°) — the *unclamped*
distance for the requested 70,000 Å.

### 2b. Hiding objects does not shrink `radiusMax`

`mol-gl/scene.js:373-386`: `boundingSphere` is computed over **all objects, visible or not**;
only `boundingSphereVisible` respects visibility, and `radiusMax` comes from the former.
`setSubtreeVisibility` therefore leaves `radiusMax` at the cell-mesh scale; only removing
the subtree (or `plugin.clear()`) shrinks it.

### 2c. near / far / fog

`mol-canvas3d/camera.js:401-444` (`updateClip`): with the default `clipFar: true`,
`far = cameraDistance + radius`, so the depth range tracks the *requested* radius, not
`radiusMax`. Viewing a 10 Å object in a 64,390 Å scene gives near ≈ 16 Å, far ≈ 36 Å —
depth precision is fine *if* `radius` survives the clamp. The only radius floor is 0.01 Å.

### 2d. Depth precision

With `clipFar: false` (Mesoscale Explorer's setting) the ratio becomes ≈ 4000:1;
`[assumed]` that is where 24-bit depth banding starts. Not measured here.

---

## 3. Options for multi-scale rendering

### (a) One canvas, add/remove state subtrees per scale
Removing objects genuinely shrinks the sphere, but re-running representation tasks mid-scrub
is not 60 fps-safe. Right effect, wrong granularity.

### (b) Scale the geometry instead of the camera
**Unsupported.** `SymmetryOperator.create` warns unless the matrix is rotation+translation
(`mol-math/geometry/symmetry-operator.js:29-31`); MVS `transform` is rigid by spec; and
representation sizes (vdW radii, cartoon thickness) come from size themes, not instance
matrices, so a scaled structure would render with unscaled atoms `[assumed]`.

### (c) Multiple plugin instances, one per scale, crossfaded
Viable (`createPluginUI`, `PluginContext.dispose()`, shareable `Canvas3DContext`), but costs
N WebGL contexts and N renderers, and puts a crossfade seam in the middle of the project's
signature continuous motion (CONTEXT decision 14). Buys nothing `manualReset` does not.

### (d) What Mol*'s own Mesoscale Explorer does
**One plugin, one canvas, one scene.** It tunes clipping instead of splitting scenes
(`apps/mesoscale-explorer/ui/states.js:33-36`): `cameraClipping: { far: false, minNear: 50 }`,
`sceneRadiusFactor: 2` — the same clamp problem solved by widening the ceiling. Scale is
handled by LOD, not camera tricks.

---

## 4. Which generalises to an arbitrary protein (50–5000 residues)?

Every needed radius is measurable from loaded data — no per-gene constants in any option:
site → `Loci.getBoundingSphere`; molecule → `structure.boundary.sphere`; crystal → same on
the expanded structure; cell → our own parametric generator. `zoom.ts`'s hard-coded
`START_RADIUS_A`/`END_RADIUS_A` should become arguments; the log ramp itself is scale-free.

---

## RECOMMENDATION

**One canvas, one scene, `camera.manualReset: true`, `radiusMax` owned by the app.**
Do **not** give each scale its own scene: the observed failure is the `radius > radiusMax`
clamp plus the automatic `radiusMax` rewrite, both switched off by one hidden prop. Separate
scenes would cost N contexts and a visible seam to solve a problem one `setProps` call solves.
Mol*'s own four-orders-of-magnitude app keeps one scene.

1. Once, after plugin creation:
   `plugin.canvas3d.setProps({ camera: { manualReset: true }, cameraClipping: { far: true, minNear: 1 }, sceneRadiusFactor: 2 })`
2. Per scene, own the ceiling: `camera.setState({ radiusMax: max(sceneRadius, endRadius) * 1.05 }, 0)`
   — re-apply after any explicit focus (focus re-sets `radiusMax`).
3. Per tick, the existing `setState({ ...getFocus(target, radius), position }, 0)` is correct
   once the ceiling is raised.
4. Disposal: keep one plugin for the page lifetime; `plugin.clear()` between variants
   (drops the sphere — re-apply step 2); `plugin.dispose()` only on teardown.
5. A future two-viewport comparison shares one `Canvas3DContext` and disposes with
   `{ doNotDisposeCanvas3DContext: true }`.

## Uncertainties

- The pixel-identical 0.96/1.0 frames are not *fully* explained by the clamp alone (`position`
  is unclamped); log `camera.state.{radius,radiusMax,position}` per tick before treating the
  clamp as the whole cause.
- `clipFar` trade-off is reasoned arithmetic, not measured.
- Browser WebGL-context limits are `[assumed]`.
