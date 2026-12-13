import { describe, expect, it } from 'vitest';
import {
  type CameraPose,
  RELATIVE_FRAMES,
  createCameraSync,
  frameAt,
  frameRect,
  posesEqual,
} from './dual-frames';

describe('RELATIVE_FRAMES', () => {
  // Mol*'s relative-frame y is measured from the top of the canvas.
  it('stacks top over bottom, each half the canvas, full width', () => {
    expect(RELATIVE_FRAMES.top).toEqual({ x: 0, y: 0, width: 1, height: 0.5 });
    expect(RELATIVE_FRAMES.bottom).toEqual({ x: 0, y: 0.5, width: 1, height: 0.5 });
  });
});

describe('frameRect', () => {
  it('scales the frames to the host size in CSS px', () => {
    expect(frameRect('top', 800, 600)).toEqual({ x: 0, y: 0, width: 800, height: 300 });
    expect(frameRect('bottom', 800, 600)).toEqual({ x: 0, y: 300, width: 800, height: 300 });
  });

  it('follows the host when it resizes', () => {
    expect(frameRect('bottom', 400, 1000)).toEqual({ x: 0, y: 500, width: 400, height: 500 });
  });
});

describe('frameAt', () => {
  const W = 800;
  const H = 600;

  it('puts a pointer in the upper half in the top frame', () => {
    expect(frameAt(10, 10, W, H)).toBe('top');
    expect(frameAt(799, 299, W, H)).toBe('top');
  });

  it('puts a pointer in the lower half in the bottom frame', () => {
    expect(frameAt(10, 450, W, H)).toBe('bottom');
    expect(frameAt(0, 599, W, H)).toBe('bottom');
  });

  it('gives the seam line to the bottom frame, so no pixel belongs to both', () => {
    expect(frameAt(400, 300, W, H)).toBe('bottom');
  });

  it('is in no frame outside the host', () => {
    expect(frameAt(-1, 10, W, H)).toBeUndefined();
    expect(frameAt(10, -1, W, H)).toBeUndefined();
    expect(frameAt(W, 10, W, H)).toBeUndefined();
    expect(frameAt(10, H, W, H)).toBeUndefined();
  });

  it('is in no frame while the host has no size', () => {
    expect(frameAt(0, 0, 0, 0)).toBeUndefined();
  });
});

const pose = (z: number, radius = 20): CameraPose => ({
  position: [0, 0, z],
  target: [0, 0, 0],
  up: [0, 1, 0],
  radius,
});

describe('posesEqual', () => {
  it('treats float noise as the same pose', () => {
    expect(posesEqual(pose(50), pose(50 + 1e-9))).toBe(true);
  });

  it('tells a moved camera apart', () => {
    expect(posesEqual(pose(50), pose(51))).toBe(false);
    expect(posesEqual(pose(50, 20), pose(50, 30))).toBe(false);
  });
});

describe('createCameraSync', () => {
  it('copies a change in one frame to the other', () => {
    const applied: Array<[string, CameraPose]> = [];
    const sync = createCameraSync((to, p) => applied.push([to, p]));
    sync.changed('top', pose(50));
    expect(applied).toEqual([['bottom', pose(50)]]);
  });

  it('copies both ways', () => {
    const applied: string[] = [];
    const sync = createCameraSync(to => applied.push(to));
    sync.changed('bottom', pose(50));
    sync.changed('top', pose(60));
    expect(applied).toEqual(['top', 'bottom']);
  });

  it('ignores a change raised synchronously while it is applying one', () => {
    const applied: string[] = [];
    const sync = createCameraSync((to, p) => {
      applied.push(to);
      sync.changed(to, p); // the target camera reports the change straight back
    });
    sync.changed('top', pose(50));
    expect(applied).toEqual(['bottom']);
  });

  it('does not ping-pong when the copied pose comes back later as an echo', () => {
    // Mol* reports camera changes on the next render, not inside setState.
    const applied: string[] = [];
    const sync = createCameraSync(to => applied.push(to));
    sync.changed('top', pose(50));
    sync.changed('bottom', pose(50)); // bottom rendering the pose it was given
    sync.changed('top', pose(50)); // and nothing more ever bounces
    expect(applied).toEqual(['bottom']);
  });

  it('still forwards a real move in the frame that just received a copy', () => {
    const applied: Array<[string, number]> = [];
    const sync = createCameraSync((to, p) => applied.push([to, p.position[2]]));
    sync.changed('top', pose(50));
    sync.changed('bottom', pose(70)); // the user drags the bottom frame
    expect(applied).toEqual([['bottom', 50], ['top', 70]]);
  });

  it('forwards a later return to the same pose once the echo is consumed', () => {
    const applied: number[] = [];
    const sync = createCameraSync((_to, p) => applied.push(p.position[2]));
    sync.changed('top', pose(50));
    sync.changed('bottom', pose(50)); // echo, swallowed
    sync.changed('bottom', pose(60)); // user moves bottom
    sync.changed('top', pose(60)); // echo, swallowed
    sync.changed('bottom', pose(50)); // user moves bottom back
    expect(applied).toEqual([50, 60, 50]);
  });
});
