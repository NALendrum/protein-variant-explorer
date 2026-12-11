// A red blood cell, generated rather than modelled.
//
// Beat 3 of the hero zoom ends on a whole cell (CONTEXT decision 25). No
// ready-made mesh of a sickled erythrocyte exists, so we build one from the
// published geometry instead of commissioning an artist's impression: the
// healthy cell is Evans & Fung's biconcave disc, and sickling deforms it.
//
// Everything is produced in angstroms, the unit Mol* works in.

export const ANGSTROM_PER_UM = 10_000;

/**
 * Evans & Fung (1972) parameterisation of the human red blood cell.
 * `c` are the coefficients of their thickness polynomial, in the form that
 * takes r/R0 (not r/D): using the diameter-form coefficients here yields a
 * cell four times too thick.
 *
 * These values give a 2.57 um maximum thickness at 0.70 of the radius and
 * 0.81 um across the dimple, which is the measured shape.
 */
export const RBC = {
  radiusUm: 3.91,
  c: [0.207161, 2.002558, -1.122762] as const,
};

/**
 * Half the cell's thickness at distance `r` from its axis (both in the same
 * unit). Zero outside the rim, and pinched in the middle, which is what makes
 * the shape biconcave rather than a lens.
 */
export function halfThickness(r: number, radius: number = RBC.radiusUm): number {
  if (r >= radius || r < 0) return 0;
  const x = r / radius;
  const x2 = x * x;
  const [c0, c1, c2] = RBC.c;
  return 0.5 * radius * Math.sqrt(1 - x2) * (c0 + c1 * x2 + c2 * x2 * x2);
}

export interface Mesh {
  positions: Float32Array;
  indices: Uint32Array;
}

export interface RbcOptions {
  rings?: number;
  sectors?: number;
  /** 0 = healthy disc, 1 = fully sickled. */
  sickle?: number;
  radiusUm?: number;
}

/**
 * Builds a closed surface of revolution: both faces of the disc, stitched at
 * the rim. `sickle` stretches the cell along x and pinches it along y, which
 * is the elongated, pointed form a polymerised cell takes.
 */
export function buildRbcMesh(opts: RbcOptions = {}): Mesh {
  const rings = opts.rings ?? 24;
  const sectors = opts.sectors ?? 48;
  const sickle = Math.min(1, Math.max(0, opts.sickle ?? 0));
  const radiusUm = opts.radiusUm ?? RBC.radiusUm;

  const positions: number[] = [];
  const push = (x: number, y: number, z: number) => {
    // Sickling: longer along x, narrower along y, and bowed into a crescent.
    const sx = 1 + 0.55 * sickle;
    const sy = 1 - 0.55 * sickle;
    const bow = sickle * 0.35 * radiusUm * Math.pow(x / radiusUm, 2);
    positions.push(
      x * sx * ANGSTROM_PER_UM,
      (y * sy + bow) * ANGSTROM_PER_UM,
      z * (1 - 0.25 * sickle) * ANGSTROM_PER_UM,
    );
  };

  // Vertex 0 and 1 are the two face centres; then `rings` rings per face.
  push(0, 0, halfThickness(0, radiusUm));
  push(0, 0, -halfThickness(0, radiusUm));
  for (const sign of [1, -1]) {
    for (let i = 1; i <= rings; i++) {
      const r = (i / rings) * radiusUm;
      const z = sign * halfThickness(r, radiusUm);
      for (let j = 0; j < sectors; j++) {
        const a = (j / sectors) * Math.PI * 2;
        push(r * Math.cos(a), r * Math.sin(a), z);
      }
    }
  }

  const indices: number[] = [];
  const faceStart = (face: 0 | 1) => 2 + face * rings * sectors;
  const at = (face: 0 | 1, ring: number, j: number) =>
    faceStart(face) + (ring - 1) * sectors + (j % sectors);

  for (const face of [0, 1] as const) {
    const centre = face;
    // Cap: centre fan out to the first ring.
    for (let j = 0; j < sectors; j++) {
      const a = at(face, 1, j);
      const b = at(face, 1, j + 1);
      indices.push(centre, ...(face === 0 ? [a, b] : [b, a]));
    }
    // Quads between successive rings, split into triangles.
    for (let i = 1; i < rings; i++) {
      for (let j = 0; j < sectors; j++) {
        const a = at(face, i, j);
        const b = at(face, i, j + 1);
        const c = at(face, i + 1, j + 1);
        const d = at(face, i + 1, j);
        if (face === 0) indices.push(a, b, c, a, c, d);
        else indices.push(a, c, b, a, d, c);
      }
    }
  }
  // Stitch the two faces together at the rim so the surface is closed.
  for (let j = 0; j < sectors; j++) {
    const a = at(0, rings, j);
    const b = at(0, rings, j + 1);
    const c = at(1, rings, j + 1);
    const d = at(1, rings, j);
    indices.push(a, b, c, a, c, d);
  }

  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

/** The colour of the cell, baked per vertex (see `toPly`). */
export const CELL_COLOUR: readonly [number, number, number] = [192, 49, 75];

/**
 * Serialises a mesh as ASCII PLY, which Mol* loads via `ShapeFromPly`.
 *
 * Colour is written per vertex because `ShapeRepresentation3D` accepts no
 * parameters at all in molstar 5.13 -- there is nowhere else to put it.
 */
export function toPly(mesh: Mesh, colour: readonly [number, number, number] = CELL_COLOUR): string {
  const nv = mesh.positions.length / 3;
  const nf = mesh.indices.length / 3;
  const out: string[] = [
    'ply',
    'format ascii 1.0',
    `element vertex ${nv}`,
    'property float x',
    'property float y',
    'property float z',
    'property uchar red',
    'property uchar green',
    'property uchar blue',
    `element face ${nf}`,
    'property list uchar uint vertex_index',
    'end_header',
  ];
  const [r, g, b] = colour;
  for (let i = 0; i < nv; i++) {
    out.push(
      `${mesh.positions[i * 3].toFixed(2)} ${mesh.positions[i * 3 + 1].toFixed(2)} ` +
        `${mesh.positions[i * 3 + 2].toFixed(2)} ${r} ${g} ${b}`,
    );
  }
  for (let i = 0; i < nf; i++) {
    out.push(`3 ${mesh.indices[i * 3]} ${mesh.indices[i * 3 + 1]} ${mesh.indices[i * 3 + 2]}`);
  }
  return out.join('\n') + '\n';
}
