// Two morphs, one above the other, on ONE WebGL context.
//
// Each frame is its own Mol* PluginContext (own scene, own camera, own state
// tree), but both draw into one canvas through one shared Canvas3DContext,
// each confined to half of it by a `relative-frame` viewport. One context, not
// two: browsers cap live WebGL contexts per page, and two canvases would mean
// two copies of every shader and buffer. The frame geometry and the camera
// sync live in dual-frames.ts, where they are tested.
//
// Pointer input, as molstar 5.13 handles it (read from the installed lib):
// the shared context has ONE InputObserver on the canvas, and both plugins
// subscribe to it, so both see every pointer event. Mol* already scopes each
// plugin's response to its own viewport, so no extra routing is needed here:
// - picking (hover highlight, click): `PickHelper.identifyInternal`
//   (mol-canvas3d/helper/pick-helper.js) returns nothing for a point outside
//   the plugin's viewport, so the frame not under the pointer gets an empty
//   hover and drops its highlight; `Canvas3dInteractionHelper` also ignores
//   clicks outside its viewport (`outsideViewport`, interaction-events.js).
// - camera: `TrackballControls` (controls/trackball.js) ignores a drag that
//   *starts*, a wheel, a pinch or a key outside its viewport. The frame under
//   the pointer moves, and the sync below copies the move to the other one.
// The InputObserver's own `mask` cannot do this split: it belongs to the
// shared observer, so it would gate both plugins alike.
// Checked in headless Chrome (explore/dual-viewer-check.html?probe=1): a
// pointer over either protein highlights in that frame only, the other frame
// reports an empty hover, and a drag in the top frame moves both cameras to
// the same pose. The very first hover after load came back empty there (a
// software-GL warm-up, seen whichever frame went first); later ones resolved.

import { Canvas3DContext } from 'molstar/lib/mol-canvas3d/canvas3d';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { Structure } from 'molstar/lib/mol-model/structure';
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms';
import { PluginContext } from 'molstar/lib/mol-plugin/context';
import { DefaultPluginSpec } from 'molstar/lib/mol-plugin/spec';
import { MolScriptBuilder as MS } from 'molstar/lib/mol-script/language/builder';
import { AssetManager } from 'molstar/lib/mol-util/assets';
import { Color } from 'molstar/lib/mol-util/color';
import { type CameraPose, RELATIVE_FRAMES, type Slot, createCameraSync, frameAt } from './dual-frames';
import { MORPH_STRUCTURE, morphState } from './morph';

export type { Slot } from './dual-frames';

export interface MorphSource {
  morphUrl: string;
  frames: number;
  /** label_seq_id of the changed building block. */
  pos: number;
}

export interface DualViewer {
  /** Load a morph trajectory into one frame, replacing what was there. */
  load(slot: Slot, source: MorphSource): Promise<void>;
  /** Move both morphs to the same point of the swap, 0..1. */
  setProgress(progress: number): Promise<void>;
  /** Point the (shared) camera at the changed site. */
  focusSites(): void;
  /** Which frame a point (CSS px within the host) is in. */
  frameAt(x: number, y: number): Slot | undefined;
  /** The two plugins, for callers that need Mol* directly (e.g. a forced commit). */
  readonly plugins: Readonly<Record<Slot, PluginContext>>;
  dispose(): void;
}

const SLOTS: readonly Slot[] = ['top', 'bottom'];
const toVec3 = (v: ArrayLike<number>) => Vec3.create(v[0], v[1], v[2]);
const SITE_COLOUR = 0xe11d48; // as viewer.ts: the morph site
const SITE_EXTRA_RADIUS = 18; // as viewer.ts: room around the site

interface Scene {
  modelRef: string;
  frames: number;
  /** Which trajectory model is on screen; -1 before the first step. */
  shown: number;
  /** Bounding radius of the loaded structure, in Å. */
  radius: number;
  siteStructure(): Structure | undefined;
}

export async function createDualViewer(host: HTMLElement): Promise<DualViewer> {
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  host.appendChild(canvas);

  // preserveDrawingBuffer (Mol*'s default, stated here because it matters):
  // each plugin redraws only its own half and only when it changes, so the
  // other half must survive between frames.
  const context = Canvas3DContext.fromCanvas(canvas, new AssetManager(), { preserveDrawingBuffer: true });

  const plugins = {} as Record<Slot, PluginContext>;
  try {
    for (const slot of SLOTS) plugins[slot] = await createPlugin(slot, canvas, host, context);
  } catch (e) {
    for (const slot of SLOTS) plugins[slot]?.dispose({ doNotDisposeCanvas3DContext: true });
    context.dispose();
    canvas.remove();
    throw e;
  }
  const canvas3d = (slot: Slot) => plugins[slot].canvas3d!;

  const subs: Array<{ unsubscribe(): void }> = [];

  // Cameras: a change in either frame is copied to the other. Only the pose
  // is copied; each camera keeps its own clip planes and radius ceiling.
  const sync = createCameraSync((to, pose) => {
    canvas3d(to).camera.setState({
      position: toVec3(pose.position),
      target: toVec3(pose.target),
      up: toVec3(pose.up),
      radius: pose.radius,
    }, 0);
  });
  for (const slot of SLOTS) {
    const camera = canvas3d(slot).camera;
    subs.push(camera.changed.subscribe(() => {
      const s = camera.getSnapshot(); // a copy: the live vectors keep moving
      const pose: CameraPose = { position: s.position, target: s.target, up: s.up, radius: s.radius };
      sync.changed(slot, pose);
    }));
  }

  // Resize: both plugins already follow the host (each subscribes to the
  // shared input's resize and calls resizeCanvas), and relative frames are
  // fractions of the canvas. But setting canvas.width clears the WHOLE canvas,
  // so when one plugin resizes, the other must redraw its half too.
  for (const slot of SLOTS) {
    const other = slot === 'top' ? 'bottom' : 'top';
    subs.push(canvas3d(slot).resized.subscribe(() => canvas3d(other).requestDraw()));
  }

  const scenes: Partial<Record<Slot, Scene>> = {};
  let progress = 0;

  /**
   * manualReset stops Mol* setting the radius ceiling, so the app sets it.
   * One ceiling for both, from the larger structure: the cameras share a
   * pose, and a smaller ceiling in one would clamp the radius it is copied.
   */
  function applyRadiusMax() {
    const radii = SLOTS.map(s => scenes[s]?.radius ?? 0);
    const radiusMax = Math.max(...radii) * 2;
    if (radiusMax <= 0) return;
    for (const slot of SLOTS) canvas3d(slot).camera.setState({ radiusMax }, 0);
  }

  async function stepSlot(slot: Slot) {
    const scene = scenes[slot];
    if (!scene) return;
    const { modelIndex } = morphState(progress, scene.frames);
    if (modelIndex === scene.shown) return; // the slider moves far more often than the frame
    scene.shown = modelIndex;
    await plugins[slot].build().to(scene.modelRef)
      .update(StateTransforms.Model.ModelFromTrajectory, old => ({ ...old, modelIndex }))
      .commit();
  }

  /**
   * Both frames show the same residue of the same protein, so one focus pose
   * serves both: taken from the top site (or the bottom one if the top frame
   * is empty) and set on both cameras at once.
   *
   * Set directly rather than through `managers.camera.focusLoci`: that goes
   * via `requestCameraReset`, whose resolution on the next draw rewrites
   * `radiusMax` to each scene's own radius, undoing the shared ceiling.
   */
  function focusSites() {
    const lead = SLOTS.map(s => scenes[s]?.siteStructure()).find(site => site !== undefined);
    if (!lead) return;
    const { center, radius } = lead.boundary.sphere;
    const focus = canvas3d('top').camera.getFocus(center, radius + SITE_EXTRA_RADIUS);
    for (const slot of SLOTS) {
      const camera = canvas3d(slot).camera;
      camera.setState({ ...focus, radiusMax: camera.state.radiusMax }, 0);
    }
  }

  async function load(slot: Slot, source: MorphSource) {
    const plugin = plugins[slot];
    scenes[slot] = undefined;
    await plugin.clear();

    const data = await plugin.builders.data.download({ url: source.morphUrl }, { state: { isGhost: true } });
    const trajectory = await plugin.builders.structure.parseTrajectory(data, 'pdb');
    const model = await plugin.builders.structure.createModel(trajectory, { modelIndex: 0 });
    const structure = await plugin.builders.structure.createStructure(model, MORPH_STRUCTURE);
    await plugin.builders.structure.representation.applyPreset(structure, 'polymer-cartoon');

    // The changed building block, drawn as atoms so the swap is visible.
    const site = await plugin.builders.structure.tryCreateComponentFromExpression(
      structure,
      MS.struct.generator.atomGroups({
        'residue-test': MS.core.rel.eq([MS.struct.atomProperty.macromolecular.label_seq_id(), source.pos]),
      }),
      'morph-site',
      { label: `Building block ${source.pos}` },
    );
    if (site) {
      await plugin.builders.structure.representation.addRepresentation(site, {
        type: 'ball-and-stick',
        color: 'uniform',
        colorParams: { value: SITE_COLOUR },
      });
    }

    // The canvas has not measured the scene yet, so size it from the structure.
    scenes[slot] = {
      modelRef: model.ref,
      frames: source.frames,
      shown: 0,
      radius: structure.data?.boundary.sphere.radius ?? 100,
      siteStructure: () => site?.cell?.obj?.data,
    };
    applyRadiusMax();
    focusSites();
    await stepSlot(slot); // join the other frame at the current progress
  }

  async function setProgress(t: number) {
    progress = t;
    await Promise.all(SLOTS.map(stepSlot));
  }

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const s of subs.splice(0)) s.unsubscribe();
    // The plugins share the context: neither may take it down with it.
    for (const slot of SLOTS) plugins[slot].dispose({ doNotDisposeCanvas3DContext: true });
    context.dispose();
    canvas.remove();
  }

  return {
    load,
    setProgress,
    focusSites,
    frameAt: (x, y) => frameAt(x, y, host.clientWidth, host.clientHeight),
    plugins,
    dispose,
  };
}

async function createPlugin(
  slot: Slot, canvas: HTMLCanvasElement, host: HTMLElement, context: Canvas3DContext,
): Promise<PluginContext> {
  const plugin = new PluginContext(DefaultPluginSpec());
  await plugin.init();
  // Mol*'s typing asks for a div; it only uses the element as the layout root.
  const ok = await plugin.initViewerAsync(canvas, host as HTMLDivElement, context);
  if (!ok || !plugin.canvas3d) {
    plugin.dispose({ doNotDisposeCanvas3DContext: true });
    throw new Error(`Mol* could not start the ${slot} frame`);
  }
  // Own the camera, as viewer.ts does (see its showMorph and
  // docs/research/2026-12-11-multiscale-camera-in-molstar.md): without
  // manualReset, Mol* re-fits each camera to its own scene on commit and the
  // two frames would fight the sync.
  plugin.canvas3d.setProps({
    viewport: { name: 'relative-frame', params: RELATIVE_FRAMES[slot] },
    camera: { manualReset: true },
    cameraClipping: { far: true, minNear: 1 },
    sceneRadiusFactor: 2,
    renderer: { backgroundColor: Color(0xffffff) },
  });
  return plugin;
}
