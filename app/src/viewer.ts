// Mol* viewer, driven by MolViewSpec: we describe the scene, Mol* draws it.

import { Viewer } from 'molstar/lib/apps/viewer/app';
import { createMVSBuilder } from 'molstar/lib/extensions/mvs/tree/mvs/mvs-builder';
import { MVSData } from 'molstar/lib/extensions/mvs/mvs-data';
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms';
import { MolScriptBuilder as MS } from 'molstar/lib/mol-script/language/builder';
import type { Feature } from './api';
import { buildRbcMesh, toPly } from './cell';
import { morphState } from './morph';
import { cameraRadius, zoomProgress } from './zoom';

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
}): Promise<(progress: number) => Promise<void>> {
  const viewer = await getViewer(el);
  const plugin = viewer.plugin;
  await plugin.clear();

  const data = await plugin.builders.data.download({ url: opts.morphUrl }, { state: { isGhost: true } });
  const trajectory = await plugin.builders.structure.parseTrajectory(data, 'pdb');
  const model = await plugin.builders.structure.createModel(trajectory, { modelIndex: 0 });
  const structure = await plugin.builders.structure.createStructure(model);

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

  // Beat 3's cell: generated here, handed to Mol* as a PLY blob so no binary
  // asset has to live in the repo (CONTEXT decision 25).
  const cellUrl = URL.createObjectURL(
    new Blob([toPly(buildRbcMesh({ sickle: 1 }))], { type: 'text/plain' }),
  );
  const cell = await plugin.build()
    .toRoot()
    .apply(StateTransforms.Data.Download, { url: cellUrl, isBinary: false }, { state: { isGhost: true } })
    .apply(StateTransforms.Data.ParsePly)
    .apply(StateTransforms.Shape.ShapeFromPly)
    .apply(StateTransforms.Representation.ShapeRepresentation3D)
    .commit();

  // The camera starts focused on the swapped residue; everything zooms out from there.
  const target = plugin.canvas3d?.camera.state.target;

  const modelRef = model.ref;
  let shownFrame = -1;
  let shownStage = '';

  return async function setProgress(progress: number) {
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
    if (camera && target) {
      const radius = cameraRadius(z);
      camera.setState({ ...camera.getFocus(target, radius) }, 0);
    }
    // The cell is only worth drawing once we are far enough out to see it.
    const stage = z > 0.5 ? 'cell' : 'molecule';
    if (stage !== shownStage && cell) {
      shownStage = stage;
      await plugin.build().to(cell.ref).update(old => ({ ...old, isHidden: stage !== 'cell' })).commit();
    }
  };
}
