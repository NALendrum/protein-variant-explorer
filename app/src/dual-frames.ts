// The dual viewer's pure core: where the two frames sit, which one a pointer
// is in, and how the two cameras follow each other without feeding back.
// Kept free of Mol* so it can be tested (dual-viewer.ts does the drawing).

export type Slot = 'top' | 'bottom';

export interface Rect { x: number; y: number; width: number; height: number }

/** The parts of a Mol* camera snapshot that say where the camera looks from. */
export interface CameraPose {
  position: ArrayLike<number>;
  target: ArrayLike<number>;
  up: ArrayLike<number>;
  radius: number;
}

export const otherSlot = (slot: Slot): Slot => (slot === 'top' ? 'bottom' : 'top');

/**
 * Mol*'s `relative-frame` viewport params, as fractions of the canvas.
 * NB: Mol* measures this `y` from the TOP of the canvas
 * (molstar 5.13 `mol-canvas3d/canvas3d.js` `updateViewport`).
 */
export const RELATIVE_FRAMES: Record<Slot, Rect> = {
  top: { x: 0, y: 0, width: 1, height: 0.5 },
  bottom: { x: 0, y: 0.5, width: 1, height: 0.5 },
};

/** A frame in CSS px within a host of the given size, y down from the top. */
export function frameRect(slot: Slot, hostWidth: number, hostHeight: number): Rect {
  const f = RELATIVE_FRAMES[slot];
  return {
    x: f.x * hostWidth,
    y: f.y * hostHeight,
    width: f.width * hostWidth,
    height: f.height * hostHeight,
  };
}

/**
 * The frame under a pointer at (x, y) CSS px within the host, or undefined
 * when it is outside the host. Each frame is half-open (its far edges belong
 * to the next frame), so the seam belongs to exactly one frame.
 */
export function frameAt(x: number, y: number, hostWidth: number, hostHeight: number): Slot | undefined {
  for (const slot of ['top', 'bottom'] as const) {
    const r = frameRect(slot, hostWidth, hostHeight);
    if (x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height) return slot;
  }
  return undefined;
}

/** Below this, a difference is float noise from the copy, not a camera move. */
const POSE_EPSILON = 1e-6;

function vecClose(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  for (let i = 0; i < 3; i++) if (Math.abs(a[i] - b[i]) > POSE_EPSILON) return false;
  return true;
}

export function posesEqual(a: CameraPose, b: CameraPose): boolean {
  return vecClose(a.position, b.position)
    && vecClose(a.target, b.target)
    && vecClose(a.up, b.up)
    && Math.abs(a.radius - b.radius) <= POSE_EPSILON;
}

/**
 * Keeps two cameras on the same pose. Call `changed` whenever a camera
 * reports a change; `apply` is called to copy it onto the other camera.
 *
 * Two loops have to be broken:
 * - synchronous: applying a pose may report a change straight back, so
 *   changes raised while applying are ignored;
 * - asynchronous: Mol* reports a camera change on that camera's next render
 *   (`Camera.changed` fires in `update()`), long after `apply` returned. So
 *   the last known pose of each camera is remembered, and a pose is only
 *   copied when the other camera is not already on it: the echo of a copy
 *   arrives as "I moved to where you are", and stops there.
 */
export function createCameraSync(apply: (to: Slot, pose: CameraPose) => void) {
  const known: Partial<Record<Slot, CameraPose>> = {};
  let applying = false;

  return {
    changed(from: Slot, pose: CameraPose) {
      if (applying) return;
      known[from] = pose;
      const to = otherSlot(from);
      const there = known[to];
      if (there && posesEqual(there, pose)) return;

      known[to] = pose;
      applying = true;
      try {
        apply(to, pose);
      } finally {
        applying = false;
      }
    },
  };
}
