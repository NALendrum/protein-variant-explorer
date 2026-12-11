// Which scale layer is visible, and how strongly, during the pull-back.
//
// The zoom crosses four orders of magnitude, and no single representation
// survives that. Three layers hand over to each other instead:
//
//   molecule  one haemoglobin, from the AlphaFold prediction      ~5 nm
//   fibre     27 unit cells of the measured 2HBS crystal          ~55 nm
//   cell      the generated red blood cell surface                ~7.8 um
//
// Opacity is a smooth window per layer, so nothing pops in, and the windows
// overlap so the view is never empty. Pure maths: no Mol* here.

export const LAYER_IDS = ['molecule', 'fibre', 'cell'] as const;
export type LayerId = (typeof LAYER_IDS)[number];
export type LayerOpacity = Record<LayerId, number>;

const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);

/** Smoothstep ramp from `a` to `b`; flat outside. */
function ramp(t: number, a: number, b: number): number {
  if (a === b) return t >= b ? 1 : 0;
  const x = clamp01((t - a) / (b - a));
  return x * x * (3 - 2 * x);
}

/**
 * Each layer is on, then fades out as the next fades in. The windows overlap
 * deliberately: at any zoom position at least one layer is clearly visible,
 * which is what stops the mid-zoom reading as empty fog.
 */
export function layerOpacity(zoom: number): LayerOpacity {
  const z = clamp01(zoom);
  return {
    molecule: 1 - ramp(z, 0.18, 0.42),
    fibre: ramp(z, 0.2, 0.44) * (1 - ramp(z, 0.62, 0.86)),
    cell: ramp(z, 0.6, 0.84),
  };
}
