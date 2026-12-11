// Beat 3: the atom-to-cell pull-back.
//
// One scrubber drives four orders of magnitude, from a single side chain to a
// whole red blood cell. The camera radius grows by a constant factor per step
// (a log ramp), which is what makes a "powers of ten" zoom read evenly instead
// of crawling at one end and lurching at the other.
//
// Pure maths and captions only: no Mol* here, so it stays testable.

/** Visible radius at the start: one side chain, about a nanometre. */
export const START_RADIUS_A = 10;
/** Visible radius at the end: wide enough to hold a ~7.8 um cell. */
export const END_RADIUS_A = 70_000;

const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);

export function cameraRadius(progress: number): number {
  const t = clamp01(progress);
  return START_RADIUS_A * Math.pow(END_RADIUS_A / START_RADIUS_A, t);
}

export interface ZoomStage {
  id: 'residue' | 'molecule' | 'fibre' | 'cell';
  /** Threshold in ZOOM progress (the output of `zoomProgress`), not raw slider progress. */
  from: number;
  scaleLabel: string;
  caption: string;
  /** Where the thing on screen comes from, so a prediction is never mistaken for a measurement. */
  source: string;
}

export const ZOOM_STAGES: ZoomStage[] = [
  {
    id: 'residue',
    from: 0,
    scaleLabel: '1 nm',
    caption: 'The swapped building block, close up. Valine sits where glutamate used to be.',
    source: 'AlphaFold prediction of the haemoglobin beta chain.',
  },
  {
    id: 'molecule',
    from: 0.12,
    scaleLabel: '5 nm',
    caption: 'Pulling back to the whole haemoglobin molecule. The new oily patch sits on its surface.',
    source: 'AlphaFold prediction of the haemoglobin beta chain.',
  },
  {
    id: 'fibre',
    from: 0.32,
    scaleLabel: '55 nm',
    // Careful wording: 2HBS is a crystal, and it contains the contacts the
    // fibre is built from, but it is not the 14-strand fibre itself. Saying
    // "they stack into fibres" over a crystal lattice would overstate the
    // measurement, so we describe exactly what is on screen.
    caption:
      'The sticky patch lets molecules lock onto each other. Here are those contacts as they were actually measured, repeated through the crystal.',
    source: 'Crystal packing in the measured structure 2HBS, deoxyhaemoglobin S — not a prediction.',
  },
  {
    id: 'cell',
    from: 0.72,
    scaleLabel: '8 µm',
    caption:
      'Enough of those fibres and the cell itself is pushed out of shape: the round disc is dragged into a sickle.',
    source: 'Cell shape generated from the published biconcave-disc geometry.',
  },
];

/** Takes ZOOM progress (`zoomProgress` output), not raw slider progress. */
export function stageAt(zoom: number): ZoomStage {
  const t = clamp01(zoom);
  let current = ZOOM_STAGES[0];
  for (const s of ZOOM_STAGES) if (t >= s.from) current = s;
  return current;
}

/** The zoom only begins once the swap has been made, so the two beats do not fight. */
export const ZOOM_STARTS_AT = 0.85;

export function zoomProgress(morphProgress: number): number {
  const t = clamp01(morphProgress);
  if (t <= ZOOM_STARTS_AT) return 0;
  return (t - ZOOM_STARTS_AT) / (1 - ZOOM_STARTS_AT);
}
