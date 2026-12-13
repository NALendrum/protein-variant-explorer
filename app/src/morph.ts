// The morph's pure core: progress in, scene state out.
//
// Mol* cannot interpolate atom coordinates for us (research, issue #2), so the
// in-between shapes are pre-computed offline (issue #5) and shipped as a
// multi-model trajectory. All this module does is decide, for a given scrubber
// position, which model to show and how to blend the two representations.
// Keeping that decision here (and free of Mol*) is what makes it testable.

/**
 * How a morph trajectory becomes a Mol* structure. `dynamicBonds` makes Mol*
 * recompute bonds for each frame: by default it keeps frame 0's bonds for the
 * whole trajectory, and in a morph the side chain's atoms are somewhere else
 * entirely by the last frame (#35). Bonds are found by distance, and Mol*
 * skips zero-length pairs, so an atom collapsed onto the root bonds only
 * along the root's own bonds and draws nothing extra.
 */
export const MORPH_STRUCTURE = { name: 'model' as const, params: { dynamicBonds: true } };

export interface MorphState {
  /** Which model of the pre-computed trajectory to display. */
  modelIndex: number;
  /** Opacity of the wild-type side chain, fading out as the swap happens. */
  wtAlpha: number;
  /** Opacity of the mutant side chain, fading in. */
  mutantAlpha: number;
  /** The water-hating patch only makes sense once valine has arrived. */
  patchOpacity: number;
}

const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);

/** Smooth 0..1 ramp between `from` and `to`, flat outside them. */
function ramp(t: number, from: number, to: number): number {
  if (t <= from) return 0;
  if (t >= to) return 1;
  const x = (t - from) / (to - from);
  return x * x * (3 - 2 * x); // smoothstep: no visible jump at either end
}

/** The patch appears only in the last stretch, once the swap reads as done. */
const PATCH_FROM = 0.6;

export function morphState(progress: number, frames: number): MorphState {
  if (!Number.isFinite(frames) || frames < 2) {
    throw new Error(`a morph needs at least 2 frames, got ${frames}`);
  }
  const t = clamp01(progress);
  return {
    modelIndex: Math.round(t * (frames - 1)),
    wtAlpha: 1 - t,
    mutantAlpha: t,
    patchOpacity: ramp(t, PATCH_FROM, 1),
  };
}

export interface Beat {
  id: 'place' | 'morph' | 'consequence';
  /** Progress at which this beat takes over. */
  from: number;
  caption: string;
}

// Beat 3's full atom-to-cell zoom is prototyped separately (issue #7); here it
// is the caption that closes the swap.
export const MORPH_BEATS: Beat[] = [
  {
    id: 'place',
    from: 0,
    caption:
      'Building block 6 sits on the outside of the protein. Glutamate carries a negative charge, which keeps haemoglobin molecules apart in water.',
  },
  {
    id: 'morph',
    from: 0.05,
    caption:
      'Drag to make the swap. The charged glutamate shrinks away and valine takes its place: smaller, and oily rather than charged.',
  },
  {
    id: 'consequence',
    from: 0.95,
    caption:
      'That oily spot is sticky. Haemoglobin molecules now catch on each other and stack into long fibres, which is what pulls the red blood cell out of shape.',
  },
];

/** `beats` defaults to the sickle cell Story's; a Morph entry passes its own. */
export function beatAt(progress: number, beats: Beat[] = MORPH_BEATS): Beat {
  const t = clamp01(progress);
  let current = beats[0];
  for (const b of beats) if (t >= b.from) current = b;
  return current;
}
