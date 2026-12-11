import { describe, expect, it } from 'vitest';
import { LAYER_IDS, layerOpacity } from './layers';

const SAMPLES = Array.from({ length: 201 }, (_, i) => i / 200);

describe('layerOpacity', () => {
  it('names the three scale layers', () => {
    expect(LAYER_IDS).toEqual(['molecule', 'fibre', 'cell']);
  });

  it('shows only the molecule at the start of the pull-back', () => {
    const o = layerOpacity(0);
    expect(o.molecule).toBe(1);
    expect(o.fibre).toBe(0);
    expect(o.cell).toBe(0);
  });

  it('shows only the cell at the end', () => {
    const o = layerOpacity(1);
    expect(o.cell).toBe(1);
    expect(o.molecule).toBe(0);
  });

  it('brings the fibre up in the middle, where the scale gap was', () => {
    const o = layerOpacity(0.5);
    expect(o.fibre).toBeGreaterThan(0.5);
  });

  it('keeps every opacity inside 0..1', () => {
    for (const t of SAMPLES) {
      for (const id of LAYER_IDS) {
        const v = layerOpacity(t)[id];
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('never leaves the view empty: something is always visible', () => {
    for (const t of SAMPLES) {
      const o = layerOpacity(t);
      expect(Math.max(o.molecule, o.fibre, o.cell)).toBeGreaterThan(0.25);
    }
  });

  it('fades continuously, so nothing pops', () => {
    for (const id of LAYER_IDS) {
      for (let i = 1; i < SAMPLES.length; i++) {
        const d = Math.abs(layerOpacity(SAMPLES[i])[id] - layerOpacity(SAMPLES[i - 1])[id]);
        expect(d).toBeLessThan(0.1);
      }
    }
  });

  it('clamps outside 0..1 instead of throwing', () => {
    expect(layerOpacity(-2)).toEqual(layerOpacity(0));
    expect(layerOpacity(9)).toEqual(layerOpacity(1));
  });

  it('hands over from molecule to fibre before the fibre hands over to the cell', () => {
    const peak = (id: 'molecule' | 'fibre' | 'cell') =>
      SAMPLES.reduce((a, t) => (layerOpacity(t)[id] > layerOpacity(a)[id] ? t : a), 0);
    expect(peak('molecule')).toBeLessThan(peak('fibre'));
    expect(peak('fibre')).toBeLessThan(peak('cell'));
  });
});
