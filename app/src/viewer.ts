// Mol* viewer, driven by MolViewSpec: we describe the scene, Mol* draws it.

import { Viewer } from 'molstar/lib/apps/viewer/app';
import { createMVSBuilder } from 'molstar/lib/extensions/mvs/tree/mvs/mvs-builder';
import { MVSData } from 'molstar/lib/extensions/mvs/mvs-data';
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms';
import { MolScriptBuilder as MS } from 'molstar/lib/mol-script/language/builder';
import { setSubtreeVisibility } from 'molstar/lib/mol-plugin/behavior/static/state';
import { Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { Structure } from 'molstar/lib/mol-model/structure';
import type { Feature } from './api';
import { buildRbcMesh, toPly } from './cell';
import { type LayerId, layerOpacity } from './layers';
import { MORPH_STRUCTURE, morphState } from './morph';
import { END_RADIUS_A, cameraRadius, zoomProgress } from './zoom';

/** The measured sickle-haemoglobin crystal; see CONTEXT decision 26. */
const FIBRE_URL = 'https://models.rcsb.org/2hbs.bcif';

/** Resources belonging to the current scene, released before the next one. */
let sceneCleanup: Array<() => void> = [];

/** Called when the 2HBS fetch fails and the fibre stage will be skipped. */
let fibreSkippedHandler: (() => void) | undefined;
export function onFibreSkipped(fn: () => void) {
  fibreSkippedHandler = fn;
}

function releaseScene() {
  for (const fn of sceneCleanup.splice(0)) {
    try { fn(); } catch { /* a failed release must not block the next scene */ }
  }
}

let viewerPromise: Promise<Viewer> | undefined;

function getViewer(el: HTMLElement): Promise<Viewer> {
  viewerPromise ??= Viewer.create(el, {
    layoutIsExpanded: false,
    layoutShowControls: false,
    layoutShowLeftPanel: false,
    layoutShowSequence: true,
    layoutShowLog: false,
    viewportShowExpand: true,
    viewportShowSelectionMode: false,
    viewportShowAnimation: false,
    viewportShowTrajectoryControls: false,
    layoutShowRemoteState: false,
  });
  return viewerPromise;
}

export async function showVariant(el: HTMLElement, opts: {
  cifUrl: string; pos: number; label: string; region?: Feature;
}) {
  const viewer = await getViewer(el);
  const b = createMVSBuilder();
  b.canvas({ background_color: 'white' });
  const isBinary = opts.cifUrl.endsWith('.bcif');
  const struct = b.download({ url: opts.cifUrl })
    .parse({ format: isBinary ? 'bcif' : 'mmcif' })
    .modelStructure();

  const cartoon = struct.component({ selector: 'polymer' }).representation({ type: 'cartoon' });
  cartoon.color({ color: '#d4d4d8' });
  if (opts.region) {
    cartoon.color({ selector: { beg_label_seq_id: opts.region.start, end_label_seq_id: opts.region.end }, color: '#60a5fa' });
  }
  cartoon.color({ selector: { label_seq_id: opts.pos }, color: '#e11d48' });

  struct.component({ selector: { label_seq_id: opts.pos } })
    .representation({ type: 'ball_and_stick' })
    .color({ color: '#e11d48' });

  struct.component({ selector: { label_seq_id: opts.pos } })
    .tooltip({ text: `The changed spot: ${opts.label}` })
    .focus({ radius: 24 });

  await viewer.loadMvsData(MVSData.toMVSJ(b.getState()), 'mvsj');
}

/**
 * Loads the pre-computed morph trajectory and returns a setter that moves it.
 *
 * The trajectory's in-between shapes were built offline (issue #5) because
 * Mol* will not interpolate coordinates itself (issue #2); here we only step
 * `modelIndex`, which is cheap enough to drive straight from a slider.
 */
export async function showMorph(el: HTMLElement, opts: {
  morphUrl: string; frames: number; pos: number;
  /** Beat 3, the atom-to-cell zoom: a Story only. A Morph entry stops at the molecule. */
  zoom: boolean;
}): Promise<(progress: number) => Promise<void>> {
  const viewer = await getViewer(el);
  const plugin = viewer.plugin;
  releaseScene();
  await plugin.clear();

  // Own the camera. Mol* otherwise rewrites `radiusMax` to the scene's
  // bounding sphere on every commit and auto-resets the camera when a
  // structure loads late (the 2HBS fetch) — and `setState` silently clamps
  // any requested radius to `radiusMax`, which is what froze the zoom's wide
  // end. One scene with this flag beats a scene per scale: no second WebGL
  // context, no crossfade seam in the one continuous motion.
  // See docs/research/2026-12-11-multiscale-camera-in-molstar.md.
  // Both paths own the camera: the Story drives it through the zoom, and a
  // Morph entry focuses the site itself below. Left to Mol*, a large model
  // (BRAF) auto-resets to the whole protein after that focus lands.
  plugin.canvas3d?.setProps({
    camera: { manualReset: true },
    cameraClipping: { far: true, minNear: 1 },
    sceneRadiusFactor: 2,
  });

  const data = await plugin.builders.data.download({ url: opts.morphUrl }, { state: { isGhost: true } });
  const trajectory = await plugin.builders.structure.parseTrajectory(data, 'pdb');
  const model = await plugin.builders.structure.createModel(trajectory, { modelIndex: 0 });
  const structure = await plugin.builders.structure.createStructure(model, MORPH_STRUCTURE);

  await plugin.builders.structure.representation.applyPreset(structure, 'polymer-cartoon');

  // The changed building block, drawn as atoms so the swap is visible.
  const site = await plugin.builders.structure.tryCreateComponentFromExpression(
    structure,
    MS.struct.generator.atomGroups({
      'residue-test': MS.core.rel.eq([MS.struct.atomProperty.macromolecular.label_seq_id(), opts.pos]),
    }),
    'morph-site',
    { label: `Building block ${opts.pos}` },
  );
  if (site) {
    await plugin.builders.structure.representation.addRepresentation(site, {
      type: 'ball-and-stick',
      color: 'uniform',
      colorParams: { value: 0xe11d48 },
    });
  }

  // A Morph entry has no beat 3: the morph alone, on Mol*'s own camera.
  if (!opts.zoom) {
    // manualReset also stops Mol* updating the radius ceiling, so set it from
    // this scene, or the focus below is clamped by whatever came before.
    // The canvas has not measured the scene yet (its bounding sphere is still
    // zero here), so take the size from the structure itself.
    const sceneRadius = structure.data?.boundary.sphere.radius ?? 100;
    plugin.canvas3d!.camera.setState({ radiusMax: sceneRadius * 2 }, 0);
    const siteData = site?.cell?.obj?.data;
    if (siteData) plugin.managers.camera.focusLoci(Structure.toStructureElementLoci(siteData), { extraRadius: 18, durationMs: 0 });
    let shown = -1;
    return async (progress: number) => {
      const { modelIndex } = morphState(progress, opts.frames);
      if (modelIndex === shown) return;
      shown = modelIndex;
      await plugin.build().to(model.ref)
        .update(StateTransforms.Model.ModelFromTrajectory, old => ({ ...old, modelIndex }))
        .commit();
    };
  }

  // Beat 3's cell: generated here, handed to Mol* as a PLY blob so no binary
  // asset has to live in the repo (CONTEXT decision 25).
  const cellUrl = URL.createObjectURL(
    new Blob([toPly(buildRbcMesh({ sickle: 1 }))], { type: 'text/plain' }),
  );
  sceneCleanup.push(() => URL.revokeObjectURL(cellUrl));

  const cell = await plugin.build()
    .toRoot()
    .apply(StateTransforms.Data.Download, { url: cellUrl, isBinary: false }, { state: { isGhost: true } })
    .apply(StateTransforms.Data.ParsePly)
    .apply(StateTransforms.Shape.ShapeFromPly)
    // No params: ShapeRepresentation3D accepts none in molstar 5.13, so the
    // cell's red is baked into the PLY as vertex colours instead.
    .apply(StateTransforms.Representation.ShapeRepresentation3D)
    .commit();
  // NB: the third argument is `isHidden`, not `isVisible`.
  if (cell) setSubtreeVisibility(plugin.state.data, cell.ref, true);

  // Clone: `camera.state.target` is the camera's own vector, and anything that
  // moves the camera later (a pan, a new representation's auto-reset) would
  // otherwise silently rewrite the anchor we zoom out from.
  const target = Vec3.clone(plugin.canvas3d!.camera.state.target);

  // The direction we start looking from, and the one we end on. The cell is a
  // flat disc in the xy-plane: approach it from anywhere near that plane and
  // it is edge-on, i.e. invisible. So the camera swings onto the disc's axis
  // as it pulls back, and the cell is met face-on.
  const startDir = Vec3.normalize(
    Vec3(),
    Vec3.sub(Vec3(), plugin.canvas3d!.camera.state.position, target),
  );
  const endDir = Vec3.create(0, 0, 1);

  // With manualReset on, nothing else will set the ceiling: do it ourselves,
  // or setState clamps the wide end of the ramp back down.
  const END_HEADROOM = 1.05;
  plugin.canvas3d!.camera.setState(
    { radiusMax: Math.max(plugin.canvas3d!.boundingSphere.radius, END_RADIUS_A) * END_HEADROOM },
    0,
  );

  // The fibre is fetched in the background: it must never delay or break the
  // morph, which is why it is not awaited here and carries its own catch.
  let fibreRef: string | undefined;
  const fibreReady = (async () => {
    const data = await plugin.builders.data.download(
      { url: FIBRE_URL, isBinary: true }, { state: { isGhost: true } },
    );
    const traj = await plugin.builders.structure.parseTrajectory(data, 'mmcif');
    const m = await plugin.builders.structure.createModel(traj);
    // 27 unit cells of real crystal packing (~550 A). The `symmetry-mates`
    // option is capped at a 50 A radius, far too small for this scale.
    const s = await plugin.builders.structure.createStructure(m, {
      name: 'symmetry',
      params: { ijkMin: Vec3.create(-1, -1, -1), ijkMax: Vec3.create(1, 1, 1) },
    });
    // The crystal lives in its own coordinate frame, nowhere near the
    // AlphaFold model: translate its centre onto the zoom target so the
    // pull-back passes through it instead of missing it off-screen.
    const centre = s.data?.boundary.sphere.center ?? Vec3();
    const shifted = await plugin.build().to(s.ref).apply(
      StateTransforms.Model.TransformStructureConformation,
      {
        transform: {
          name: 'matrix' as const,
          params: {
            data: Mat4.fromTranslation(Mat4(), Vec3.sub(Vec3(), target, centre)),
            transpose: false,
          },
        },
      },
    ).commit();
    const repr = await plugin.builders.structure.representation.addRepresentation(shifted, {
      // Cheap enough for an integrated GPU: 27 copies of 8,760 atoms.
      type: 'gaussian-surface',
      typeParams: { alpha: 1, quality: 'lowest', ignoreHydrogens: true },
      color: 'uniform',
      colorParams: { value: 0x3f8f7a },
    });
    fibreRef = repr.ref;
    setSubtreeVisibility(plugin.state.data, repr.ref, true); // start hidden
  })().catch(() => {
    // Offline, blocked, or RCSB down: the other two layers still tell the
    // story, and the skip is surfaced to the user, not just the console.
    fibreSkippedHandler?.();
  });

  const modelRef = model.ref;
  let shownFrame = -1;
  let lastProgress = 0;
  const shownAlpha: Partial<Record<LayerId, number>> = {};
  const shownVisible: Partial<Record<LayerId, boolean>> = {};

  // The fibre arrives whenever the network delivers it; if the scrubber is
  // already inside its window by then, show it now rather than on the next
  // slider twitch.
  void fibreReady.then(() => { if (fibreRef) void setProgress(lastProgress); });

  /**
   * Visibility is cell state, never a transformer param. Note that
   * `setSubtreeVisibility`'s third argument is `isHidden`, so it takes the
   * opposite of what we mean here.
   */
  function setVisible(id: LayerId, ref: string, visible: boolean) {
    if (shownVisible[id] === visible) return;
    shownVisible[id] = visible;
    setSubtreeVisibility(plugin.state.data, ref, !visible);
  }

  /**
   * A structure representation really does take `alpha`, so the fibre can
   * genuinely crossfade. (The cell cannot: see the PLY note above. It is shown
   * and hidden instead, while the fibre fades across the same stretch, which
   * is what keeps the handover from reading as a pop.)
   */
  async function setFibreAlpha(ref: string, alpha: number) {
    if (Math.abs((shownAlpha.fibre ?? -1) - alpha) < 0.05) return; // skip imperceptible steps
    shownAlpha.fibre = alpha;
    await plugin.build().to(ref).update(
      StateTransforms.Representation.StructureRepresentation3D,
      (old: any) => ({ ...old, type: { ...old.type, params: { ...old.type.params, alpha } } }),
    ).commit();
  }

  async function setProgress(progress: number) {
    lastProgress = progress;
    const { modelIndex } = morphState(progress, opts.frames);
    if (modelIndex !== shownFrame) {
      // The slider moves far more often than the frame changes.
      shownFrame = modelIndex;
      const update = plugin.build();
      update.to(modelRef).update(StateTransforms.Model.ModelFromTrajectory, old => ({ ...old, modelIndex }));
      await update.commit();
    }

    // Beat 3: pull back across four orders of magnitude.
    const z = zoomProgress(progress);
    const camera = plugin.canvas3d?.camera;
    if (camera) {
      const radius = cameraRadius(z);
      // Smoothstep the swing so it reads as one continuous move, not a cut.
      const s = z <= 0.25 ? 0 : z >= 0.85 ? 1 : (() => { const x = (z - 0.25) / 0.6; return x * x * (3 - 2 * x); })();
      const dir = Vec3.normalize(Vec3(), Vec3.lerp(Vec3(), startDir, endDir, s));
      const focus = camera.getFocus(target, radius);
      // Keep Mol*'s own camera distance (it sets the near/far planes from it)
      // and only rotate where we view from.
      const dist = Vec3.distance(focus.position as Vec3, focus.target as Vec3);
      camera.setState({
        ...focus,
        position: Vec3.scaleAndAdd(Vec3(), target, dir, dist),
      }, 0);
    }

    const o = layerOpacity(z);
    if (cell) setVisible('cell', cell.ref, o.cell > 0.02);
    if (fibreRef) {
      setVisible('fibre', fibreRef, o.fibre > 0.02);
      if (o.fibre > 0.02) await setFibreAlpha(fibreRef, o.fibre);
    }
  }

  return setProgress;
}

export { releaseScene };
