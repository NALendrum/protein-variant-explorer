import { describe, expect, it } from 'vitest';
import { ZOOM_STAGES, cameraRadius, stageAt, zoomProgress } from './zoom';

describe('cameraRadius', () => {
  it('starts at the side chain, about a nanometre across', () => {
    expect(cameraRadius(0)).toBeCloseTo(10, 6);
  });

  it('ends wide enough to hold a whole red blood cell', () => {
    // A cell is ~7.8 um == 78,000 A across, so the view must exceed that.
    expect(cameraRadius(1)).toBeGreaterThan(40_000);
  });

  it('grows by a constant factor per step, so the pull-back reads evenly', () => {
    const r = [0, 0.25, 0.5, 0.75, 1].map(cameraRadius);
    const ratios = r.slice(1).map((v, i) => v / r[i]);
    for (const x of ratios) expect(x).toBeCloseTo(ratios[0], 6);
  });

  it('never goes backwards', () => {
    let last = 0;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const r = cameraRadius(t);
      expect(r).toBeGreaterThanOrEqual(last);
      last = r;
    }
  });

  it('clamps progress outside 0..1', () => {
    expect(cameraRadius(-3)).toBe(cameraRadius(0));
    expect(cameraRadius(7)).toBe(cameraRadius(1));
  });
});

describe('zoom stages', () => {
  it('runs residue, molecule, fibre, cell', () => {
    expect(ZOOM_STAGES.map(s => s.id)).toEqual(['residue', 'molecule', 'fibre', 'cell']);
  });

  it('opens on the residue and lands on the cell', () => {
    expect(stageAt(0).id).toBe('residue');
    expect(stageAt(1).id).toBe('cell');
  });

  it('passes through every stage as the scrubber moves', () => {
    const seen = new Set<string>();
    for (let t = 0; t <= 1.0001; t += 0.01) seen.add(stageAt(t).id);
    expect(seen.size).toBe(4);
  });

  it('never goes backwards through the stages', () => {
    let last = -1;
    for (let t = 0; t <= 1.0001; t += 0.01) {
      const i = ZOOM_STAGES.indexOf(stageAt(t));
      expect(i).toBeGreaterThanOrEqual(last);
      last = i;
    }
  });

  it('tells the reader the scale it is showing', () => {
    for (const s of ZOOM_STAGES) {
      expect(s.scaleLabel).toMatch(/nm|um|µm/);
      expect(s.caption.length).toBeGreaterThan(10);
    }
  });

  it('says plainly that the fibre is a measured structure, not a prediction', () => {
    const fibre = ZOOM_STAGES.find(s => s.id === 'fibre')!;
    expect(fibre.caption + fibre.source).toMatch(/2HBS|crystal|measured/i);
  });
});

describe('zoomProgress', () => {
  it('stays at zero while the swap is still being made', () => {
    expect(zoomProgress(0)).toBe(0);
    expect(zoomProgress(0.5)).toBe(0);
  });

  it('only pulls back once the swap is done', () => {
    expect(zoomProgress(1)).toBe(1);
    expect(zoomProgress(0.9)).toBeGreaterThan(0);
    expect(zoomProgress(0.9)).toBeLessThan(1);
  });
});
