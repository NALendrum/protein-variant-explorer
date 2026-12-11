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
    from: 0.25,
    scaleLabel: '5 nm',
    caption: 'Pulling back to the whole haemoglobin molecule. The new oily patch sits on its surface.',
    source: 'AlphaFold prediction of the haemoglobin beta chain.',
  },
  {
    id: 'fibre',
    from: 0.5,
    scaleLabel: '100 nm',
    caption:
      'The sticky patch lets molecules lock onto each other. They stack into long, stiff fibres.',
    source: 'Measured crystal structure 2HBS, deoxyhaemoglobin S — not a prediction.',
  },
  {
    id: 'cell',
    from: 0.78,
    scaleLabel: '8 µm',
    caption:
      'Enough fibres and the cell itself is pushed out of shape: the round disc is dragged into a sickle.',
    source: 'Cell shape generated from the published biconcave-disc geometry.',
  },
];

export function stageAt(progress: number): ZoomStage {
  const t = clamp01(progress);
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
