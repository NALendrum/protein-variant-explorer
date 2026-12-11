// PROTOTYPE, throwaway (issue #30). Answers "how should two changes at the
// same position look and behave side by side?" with three structurally
// different variants, switchable by ?variant=A|B|C and a bottom bar.
//
// Run: npm run prototype:compare  (opens /explore/prototype-compare.html)
// Pair: ?v=HBB E7V&vs=HBB E7K (any two gallery entries with structures).
//
// Deliberate shortcuts: facts are the gallery's recorded values, not live
// fetches; each viewer is its own Mol* plugin (two WebGL contexts), not the
// shared Canvas3DContext the research recommends; no tests.

import 'molstar/lib/mol-plugin-ui/skin/light.scss';
import './style.css';
import { Viewer } from 'molstar/lib/apps/viewer/app';
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms';
import { MolScriptBuilder as MS } from 'molstar/lib/mol-script/language/builder';
import { Structure } from 'molstar/lib/mol-model/structure';
import { findGalleryEntry, type GalleryEntry } from './gallery';
import { morphState, beatAt } from './morph';
import { beatsFor } from './gallery';
import { parseVariant, AA_NAME } from './parse';
import { CHARACTER } from './explain';

const q = new URLSearchParams(location.search);
const left = findGalleryEntry(q.get('v') ?? 'HBB E7V')!;
const right = findGalleryEntry(q.get('vs') ?? 'HBB E7K')!;
const VARIANTS = { A: 'Side by side', B: 'Stacked, with a difference table', C: 'One viewer, flip between' } as const;
type Key = keyof typeof VARIANTS;
const variant = (q.get('variant') ?? 'A') as Key;

// As fetched 2026-12-11 (issues #4, #23). A real build fetches these.
const RECORDED: Record<string, { am: string; clinvar: string }> = {
  'hbb-sickle': { am: '0.223, likely benign (prediction)', clinvar: 'pathogenic; protective' },
  'hbb-hbc': { am: '0.270, likely benign (prediction)', clinvar: 'pathogenic; likely pathogenic; protective' },
};

const charge = (aa: string) => (/positive/.test(CHARACTER[aa] ?? '') ? +1 : /negative/.test(CHARACTER[aa] ?? '') ? -1 : 0);
const chargeWord = (c: number) => (c > 0 ? 'positive' : c < 0 ? 'negative' : 'no charge');

function verdict(a: GalleryEntry, b: GalleryEntry): string {
  const va = parseVariant(a.query), vb = parseVariant(b.query);
  const ca = charge(va.alt), cb = charge(vb.alt), c0 = charge(va.ref);
  return `Both start from ${AA_NAME[va.ref]} (${chargeWord(c0)}). <b>${a.title}</b> puts in ${AA_NAME[va.alt]} ` +
    `(${chargeWord(ca)}): the charge is ${ca === 0 ? 'lost' : ca === c0 ? 'kept' : 'flipped'}. <b>${b.title}</b> puts in ` +
    `${AA_NAME[vb.alt]} (${chargeWord(cb)}): the charge is ${cb === 0 ? 'lost' : cb === c0 ? 'kept' : 'flipped'}.`;
}

function card(e: GalleryEntry): string {
  const v = parseVariant(e.query);
  const r = RECORDED[e.id] ?? { am: 'see the explorer', clinvar: 'see the explorer' };
  return `<h2>${e.title} <small>${e.displayLabel}</small></h2>
    <p>${AA_NAME[v.ref]} (${CHARACTER[v.ref]}) → ${AA_NAME[v.alt]} (${CHARACTER[v.alt]}).</p>
    <dl class="facts"><dt>AlphaMissense</dt><dd>${r.am}</dd><dt>ClinVar</dt><dd>${r.clinvar}</dd></dl>`;
}

const scrubber = `<div class="scrubber"><label for="morph">Make both swaps</label>
  <input id="morph" type="range" min="0" max="1" step="0.005" value="0" aria-describedby="beat" />
  <p id="beat" class="beat" aria-live="polite"></p></div>`;
const box = (id: string, label: string, h = '360px') =>
  `<div id="${id}" role="region" aria-label="${label}" style="position:relative;height:${h};border:1px solid var(--line);border-radius:8px;overflow:hidden"></div>`;

const root = document.getElementById('proto')!;
root.style.cssText = 'display:block;padding:16px;max-width:1200px;margin:0 auto 80px';
if (variant === 'A') {
  root.innerHTML = `<p class="note">${verdict(left, right)}</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px">
      <section>${box('va', left.title)}<div>${card(left)}</div></section>
      <section>${box('vb', right.title)}<div>${card(right)}</div></section>
    </div>${scrubber}`;
} else if (variant === 'B') {
  const rows = (['AlphaMissense', 'ClinVar'] as const).map(k => {
    const f = (e: GalleryEntry) => (RECORDED[e.id] ?? { am: '?', clinvar: '?' })[k === 'AlphaMissense' ? 'am' : 'clinvar'];
    return `<tr><th scope="row">${k}</th><td>${f(left)}</td><td>${f(right)}</td></tr>`;
  }).join('');
  const sw = (e: GalleryEntry) => { const v = parseVariant(e.query); return `${AA_NAME[v.ref]} → ${AA_NAME[v.alt]} (${CHARACTER[v.alt]})`; };
  root.innerHTML = `${box('va', left.title, '300px')}<div style="height:8px"></div>${box('vb', right.title, '300px')}
    <div style="position:sticky;bottom:56px;background:var(--paper)">${scrubber}</div>
    <table class="facts" style="width:100%;margin-top:16px"><thead><tr><th></th><th>${left.title}</th><th>${right.title}</th></tr></thead>
      <tbody><tr><th scope="row">Swap</th><td>${sw(left)}</td><td>${sw(right)}</td></tr>${rows}</tbody></table>
    <p class="note">${verdict(left, right)}</p>`;
} else {
  root.innerHTML = `<div role="group" aria-label="Which change to show" style="display:flex;gap:8px;margin-bottom:8px">
      <button id="show-a" aria-pressed="true">${left.title}</button><button id="show-b" aria-pressed="false">${right.title}</button></div>
    ${box('va', 'The selected change', '460px')}${scrubber}
    <div id="c-card">${card(left)}</div><p class="note">${verdict(left, right)}</p>`;
}

async function loadMorph(el: HTMLElement, e: GalleryEntry) {
  const viewer = await Viewer.create(el, {
    layoutIsExpanded: false, layoutShowControls: false, layoutShowLeftPanel: false, layoutShowSequence: false,
    layoutShowLog: false, viewportShowExpand: false, viewportShowSelectionMode: false, viewportShowAnimation: false,
    viewportShowTrajectoryControls: false, layoutShowRemoteState: false,
  });
  return { viewer, ...(await showIn(viewer, e)) };
}

async function showIn(viewer: Viewer, e: GalleryEntry) {
  const plugin = viewer.plugin;
  await plugin.clear();
  const pos = parseVariant(e.query).pos;
  const data = await plugin.builders.data.download({ url: e.structures!.morph }, { state: { isGhost: true } });
  const traj = await plugin.builders.structure.parseTrajectory(data, 'pdb');
  const model = await plugin.builders.structure.createModel(traj, { modelIndex: 0 });
  const structure = await plugin.builders.structure.createStructure(model);
  await plugin.builders.structure.representation.applyPreset(structure, 'polymer-cartoon');
  const site = await plugin.builders.structure.tryCreateComponentFromExpression(structure,
    MS.struct.generator.atomGroups({ 'residue-test': MS.core.rel.eq([MS.struct.atomProperty.macromolecular.label_seq_id(), pos]) }),
    'site', { label: 'site' });
  if (site) {
    await plugin.builders.structure.representation.addRepresentation(site, { type: 'ball-and-stick', color: 'uniform', colorParams: { value: 0xe11d48 } });
    const d = site.cell?.obj?.data;
    if (d) plugin.managers.camera.focusLoci(Structure.toStructureElementLoci(d), { extraRadius: 14, durationMs: 0 });
  }
  let shown = 0;
  const set = async (t: number) => {
    const { modelIndex } = morphState(t, e.structures!.frames);
    if (modelIndex === shown) return;
    shown = modelIndex;
    await plugin.build().to(model.ref).update(StateTransforms.Model.ModelFromTrajectory, o => ({ ...o, modelIndex })).commit();
  };
  return { set };
}

/** One camera drives the other: both models share the AlphaFold frame, so a straight copy lines them up. */
function syncCameras(a: Viewer, b: Viewer) {
  let busy = false;
  const link = (from: Viewer, to: Viewer) => from.plugin.canvas3d!.didDraw.subscribe(() => {
    if (busy) return;
    busy = true;
    to.plugin.canvas3d!.camera.setState(from.plugin.canvas3d!.camera.getSnapshot(), 0);
    to.plugin.canvas3d!.requestDraw();
    busy = false;
  });
  link(a, b); link(b, a);
}

(async () => {
  const input = document.getElementById('morph') as HTMLInputElement;
  const beat = document.getElementById('beat')!;
  if (variant === 'C') {
    const va = await loadMorph(document.getElementById('va')!, left);
    let current = left;
    let set = va.set;
    const pick = async (e: GalleryEntry) => {
      current = e;
      const cam = va.viewer.plugin.canvas3d!.camera.getSnapshot();
      set = (await showIn(va.viewer, e)).set;
      va.viewer.plugin.canvas3d!.camera.setState(cam, 0); // same view after the flip
      await set(input.valueAsNumber);
      document.getElementById('c-card')!.innerHTML = card(e);
      document.getElementById('show-a')!.setAttribute('aria-pressed', String(e === left));
      document.getElementById('show-b')!.setAttribute('aria-pressed', String(e === right));
    };
    document.getElementById('show-a')!.onclick = () => pick(left);
    document.getElementById('show-b')!.onclick = () => pick(right);
    input.oninput = () => { beat.textContent = beatAt(input.valueAsNumber, beatsFor(current)).caption; void set(input.valueAsNumber); };
  } else {
    const [a, b] = await Promise.all([loadMorph(document.getElementById('va')!, left), loadMorph(document.getElementById('vb')!, right)]);
    syncCameras(a.viewer, b.viewer);
    input.oninput = () => {
      beat.textContent = `${left.title}: ${beatAt(input.valueAsNumber, beatsFor(left)).caption} · ${right.title}: ${beatAt(input.valueAsNumber, beatsFor(right)).caption}`;
      void a.set(input.valueAsNumber); void b.set(input.valueAsNumber);
    };
  }
  const t = Number(q.get('t'));
  if (Number.isFinite(t) && t > 0) { input.value = String(t); input.dispatchEvent(new Event('input')); }
})();

// The floating switcher: obviously not part of the design under review.
const keys = Object.keys(VARIANTS) as Key[];
const go = (d: number) => { const p = new URLSearchParams(location.search); p.set('variant', keys[(keys.indexOf(variant) + d + keys.length) % keys.length]); location.search = p.toString(); };
const bar = document.createElement('div');
bar.style.cssText = 'position:fixed;bottom:12px;left:50%;transform:translateX(-50%);background:#111;color:#fff;border-radius:999px;padding:6px 10px;display:flex;gap:10px;align-items:center;font:13px system-ui;z-index:9999;box-shadow:0 4px 16px rgb(0 0 0/.3)';
bar.innerHTML = `<button aria-label="Previous variant" style="all:unset;cursor:pointer;padding:4px 8px">←</button><span>PROTOTYPE ${variant} (${VARIANTS[variant]})</span><button aria-label="Next variant" style="all:unset;cursor:pointer;padding:4px 8px">→</button>`;
const [prev, next] = bar.querySelectorAll('button');
prev.onclick = () => go(-1); next.onclick = () => go(1);
document.body.append(bar);
addEventListener('keydown', ev => {
  if ((ev.target as HTMLElement).closest('input,textarea,[contenteditable]')) return;
  if (ev.key === 'ArrowLeft') go(-1);
  if (ev.key === 'ArrowRight') go(1);
});
