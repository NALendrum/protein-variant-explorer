// Mol* viewer, driven by MolViewSpec: we describe the scene, Mol* draws it.

import { Viewer } from 'molstar/lib/apps/viewer/app';
import { createMVSBuilder } from 'molstar/lib/extensions/mvs/tree/mvs/mvs-builder';
import { MVSData } from 'molstar/lib/extensions/mvs/mvs-data';
import type { Feature } from './api';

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
