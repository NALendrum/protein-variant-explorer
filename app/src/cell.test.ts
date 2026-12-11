import { describe, expect, it } from 'vitest';
import { ANGSTROM_PER_UM, RBC, buildRbcMesh, halfThickness, toPly } from './cell';

/**
 * The healthy red blood cell is a biconcave disc: thin in the middle, thick at
 * the rim. Its shape comes from Evans & Fung's published parameterisation, so
 * these tests assert the real cell's dimensions, not an artist's impression.
 */
describe('biconcave disc geometry', () => {
  const R = RBC.radiusUm;

  it('is a disc about 7.8 um across', () => {
    expect(2 * R).toBeCloseTo(7.82, 1);
  });

  it('is pinched in the middle', () => {
    expect(halfThickness(0, R)).toBeLessThan(halfThickness(R * 0.7, R));
  });

  it('is thickest around the rim, not at the edge or the centre', () => {
    const samples = Array.from({ length: 50 }, (_, i) => (i / 49) * R);
    const thickest = samples.reduce((a, r) => (halfThickness(r, R) > halfThickness(a, R) ? r : a), 0);
    expect(thickest / R).toBeGreaterThan(0.5);
    expect(thickest / R).toBeLessThan(0.95);
  });

  it('closes to zero thickness at the rim', () => {
    expect(halfThickness(R, R)).toBeCloseTo(0, 6);
  });

  it('reaches roughly the measured 2.4 um maximum thickness', () => {
    const samples = Array.from({ length: 200 }, (_, i) => (i / 199) * R);
    const max = 2 * Math.max(...samples.map(r => halfThickness(r, R)));
    expect(max).toBeGreaterThan(1.8);
    expect(max).toBeLessThan(3.0);
  });

  it('never returns a thickness outside the cell', () => {
    for (const r of [R * 1.01, R * 2, 99]) expect(halfThickness(r, R)).toBe(0);
  });
});

describe('buildRbcMesh', () => {
  const healthy = buildRbcMesh({ rings: 12, sectors: 24, sickle: 0 });

  it('builds vertices for both faces plus the centres', () => {
    expect(healthy.positions.length % 3).toBe(0);
    expect(healthy.positions.length / 3).toBeGreaterThan(100);
  });

  it('builds triangles, every index inside the vertex list', () => {
    const n = healthy.positions.length / 3;
    expect(healthy.indices.length % 3).toBe(0);
    for (const i of healthy.indices) {
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(n);
    }
  });

  it('works in angstroms, the unit Mol* uses', () => {
    const xs = [];
    for (let i = 0; i < healthy.positions.length; i += 3) xs.push(Math.abs(healthy.positions[i]));
    // ~3.91 um radius == ~39100 A
    expect(Math.max(...xs)).toBeGreaterThan(30000);
    expect(Math.max(...xs)).toBeLessThan(50000);
  });

  it('is symmetric top to bottom when healthy', () => {
    const zs = [];
    for (let i = 2; i < healthy.positions.length; i += 3) zs.push(healthy.positions[i]);
    expect(Math.max(...zs)).toBeCloseTo(-Math.min(...zs), 3);
  });

  it('sickling makes the cell longer and narrower', () => {
    const sick = buildRbcMesh({ rings: 12, sectors: 24, sickle: 1 });
    const span = (m: typeof sick, axis: 0 | 1) => {
      const v = [];
      for (let i = axis; i < m.positions.length; i += 3) v.push(m.positions[i]);
      return Math.max(...v) - Math.min(...v);
    };
    expect(span(sick, 0)).toBeGreaterThan(span(healthy, 0));
    expect(span(sick, 1)).toBeLessThan(span(healthy, 1));
  });

  it('sickle 0 leaves the healthy cell untouched', () => {
    const again = buildRbcMesh({ rings: 12, sectors: 24, sickle: 0 });
    expect(again.positions).toEqual(healthy.positions);
  });
});

describe('toPly', () => {
  const mesh = buildRbcMesh({ rings: 6, sectors: 12, sickle: 0.5 });
  const ply = toPly(mesh);

  it('writes a header Mol* can parse', () => {
    expect(ply.startsWith('ply\nformat ascii 1.0')).toBe(true);
    expect(ply).toContain('end_header');
  });

  it('declares vertex colours, the only way to colour a PLY shape in Mol*', () => {
    // ShapeRepresentation3D takes no params, so colour cannot be set on the
    // representation; it has to be baked into the geometry.
    for (const c of ['red', 'green', 'blue']) expect(ply).toContain(`property uchar ${c}`);
  });

  it('colours the cell red, as a red blood cell should be', () => {
    const first = ply.split('end_header\n')[1].split('\n')[0].split(' ');
    expect(first).toHaveLength(6);
    const [r, g, b] = first.slice(3).map(Number);
    expect(r).toBeGreaterThan(g);
    expect(r).toBeGreaterThan(b);
    for (const v of [r, g, b]) {
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(255);
    }
  });

  it('declares the counts it actually writes', () => {
    expect(ply).toContain(`element vertex ${mesh.positions.length / 3}`);
    expect(ply).toContain(`element face ${mesh.indices.length / 3}`);
  });

  it('writes every face as a triangle', () => {
    const faces = ply.split('end_header\n')[1].trim().split('\n').slice(mesh.positions.length / 3);
    expect(faces.length).toBeGreaterThan(0);
    expect(faces).toHaveLength(mesh.indices.length / 3);
    for (const f of faces) expect(f.split(' ')[0]).toBe('3');
  });
});

describe('units', () => {
  it('converts micrometres to angstroms', () => {
    expect(ANGSTROM_PER_UM).toBe(10_000);
  });
});
