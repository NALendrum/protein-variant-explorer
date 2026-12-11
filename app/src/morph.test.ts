import { describe, expect, it } from 'vitest';
import { MORPH_BEATS, beatAt, morphState } from './morph';

const FRAMES = 9; // the trajectory built in issue #5

describe('morphState', () => {
  it('rests on the wild type at the start', () => {
    const s = morphState(0, FRAMES);
    expect(s.modelIndex).toBe(0);
    expect(s.wtAlpha).toBe(1);
    expect(s.mutantAlpha).toBe(0);
  });

  it('reaches the mutant at the end', () => {
    const s = morphState(1, FRAMES);
    expect(s.modelIndex).toBe(FRAMES - 1);
    expect(s.wtAlpha).toBe(0);
    expect(s.mutantAlpha).toBe(1);
  });

  it('never asks for a frame outside the trajectory', () => {
    for (const t of [-5, -0.1, 0, 0.5, 1, 1.1, 99]) {
      const { modelIndex } = morphState(t, FRAMES);
      expect(modelIndex).toBeGreaterThanOrEqual(0);
      expect(modelIndex).toBeLessThanOrEqual(FRAMES - 1);
      expect(Number.isInteger(modelIndex)).toBe(true);
    }
  });

  it('clamps out-of-range progress instead of throwing', () => {
    expect(morphState(-1, FRAMES).modelIndex).toBe(0);
    expect(morphState(2, FRAMES).modelIndex).toBe(FRAMES - 1);
  });

  it('advances the frame monotonically with progress', () => {
    let last = -1;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const { modelIndex } = morphState(t, FRAMES);
      expect(modelIndex).toBeGreaterThanOrEqual(last);
      last = modelIndex;
    }
  });

  it('keeps the two representations complementary', () => {
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const s = morphState(t, FRAMES);
      expect(s.wtAlpha + s.mutantAlpha).toBeCloseTo(1, 10);
    }
  });

  it('holds the sticky patch hidden until the swap is nearly done', () => {
    expect(morphState(0, FRAMES).patchOpacity).toBe(0);
    expect(morphState(0.5, FRAMES).patchOpacity).toBe(0);
    expect(morphState(1, FRAMES).patchOpacity).toBe(1);
  });

  it('fades the sticky patch in, never jumps it', () => {
    const mid = morphState(0.8, FRAMES).patchOpacity;
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });

  it('throws on a trajectory too short to morph', () => {
    expect(() => morphState(0.5, 1)).toThrow();
  });
});

describe('beatAt', () => {
  it('names three beats', () => {
    expect(MORPH_BEATS).toHaveLength(3);
    expect(MORPH_BEATS.map(b => b.id)).toEqual(['place', 'morph', 'consequence']);
  });

  it('opens on the placing beat', () => {
    expect(beatAt(0).id).toBe('place');
  });

  it('is morphing through the middle', () => {
    expect(beatAt(0.5).id).toBe('morph');
  });

  it('lands on the consequence', () => {
    expect(beatAt(1).id).toBe('consequence');
  });

  it('gives every beat a line a learner can read', () => {
    for (const b of MORPH_BEATS) {
      expect(b.caption.length).toBeGreaterThan(10);
      expect(b.caption).not.toMatch(/\b(leverage|utilise|robust)\b/i);
    }
  });
});

describe('beatAt with an entry\'s own beats (#22)', () => {
  const own = [
    { id: 'place' as const, from: 0, caption: 'a' },
    { id: 'morph' as const, from: 0.5, caption: 'b' },
  ];

  it('uses the beats it is given', () => {
    expect(beatAt(0.2, own).caption).toBe('a');
    expect(beatAt(0.7, own).caption).toBe('b');
  });

  it('defaults to the sickle cell beats', () => {
    expect(beatAt(0)).toBe(MORPH_BEATS[0]);
  });
});
