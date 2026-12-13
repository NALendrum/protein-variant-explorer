import 'molstar/lib/mol-plugin-ui/skin/light.scss';
import './style.css';
import { compareCaption, compareCardHtml, compareHeaderHtml, compareHref, comparePartners, readComparePair, type ComparePair } from './compare';
import { createDualViewer, type DualViewer } from './dual-viewer';
import type { Slot } from './dual-frames';
import { explain } from './explain';
import { GALLERY, beatsFor, findGalleryEntry, morphOnlyNote, numberingNote, siteConfidenceNote, zoomsToCell, type GalleryEntry } from './gallery';
import type { Beat } from './morph';
import { beatAt } from './morph';
import { stageAt, zoomProgress } from './zoom';
import { parseVariant, AA_NAME } from './parse';
import { fetchNarration, narrationHtml } from './narration-view';
import { emptyStateHtml, friendlyError, loadingHtml } from './states';
import { NotMissenseError, fetchVariantFacts, fetchVariantFactsPair } from './variant-facts';
import { onFibreSkipped, showMorph, showVariant } from './viewer';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/**
 * Once the pull-back starts, the caption switches to the zoom stage and names
 * where what you are looking at came from, so a prediction is never mistaken
 * for a measurement.
 */
/** The loaded morph's captions, and whether it zooms past the molecule. */
let morphBeats: Beat[] | undefined;
let morphZooms = true;

function singleCaption(t: number): string {
  const z = morphZooms ? zoomProgress(t) : 0;
  if (z <= 0) return beatAt(t, morphBeats).caption;
  const s = stageAt(z);
  return `<span class="scale">${s.scaleLabel}</span> ${s.caption} <span class="source">${s.source}</span>`;
}

/** What the caption under the slider says: one morph, or both in a comparison. */
let captionFor: (t: number) => string = singleCaption;

function renderCaption(t: number) {
  beatEl.innerHTML = captionFor(t);
}

const form = $<HTMLFormElement>('search');
const input = $<HTMLInputElement>('variant');
const status = $('status');
const panel = $('panel');
const viewerEl = $('viewer');
const scrubberEl = $('scrubber');
const morphInput = $<HTMLInputElement>('morph');
const beatEl = $('beat');
const compareEl = $('compare-viewer');
const morphLabel = $('morph-label');

/** The comparison's two-frame viewer (#33), alive only while comparing. */
let dual: DualViewer | undefined;

/**
 * Back to the one-variant tool: the dual viewer and its WebGL context go, so
 * the page never holds two contexts, and the link stops saying "compare".
 */
function leaveCompare() {
  if (!dual && compareEl.hidden) return;
  dual?.dispose();
  dual = undefined;
  compareEl.hidden = true;
  viewerEl.hidden = false;
  morphLabel.textContent = 'Make the swap';
  captionFor = singleCaption;
  const params = new URLSearchParams(location.search);
  if (params.has('vs')) {
    params.delete('vs');
    params.delete('v');
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
  }
}

/**
 * Wires the slider to the loaded morph. The slider fires far faster than the
 * viewer can commit, so updates are coalesced onto animation frames and the
 * newest value always wins.
 */
let detachScrubber: (() => void) | undefined;

function wireScrubber(setProgress: (t: number) => Promise<void>) {
  // Every run builds a new scene, so the previous run's listener must go:
  // otherwise its closure keeps firing against refs that plugin.clear()
  // has already destroyed.
  detachScrubber?.();

  let queued = false;
  let busy = false;
  let live = true;

  const render = async () => {
    queued = false;
    if (!live) return;
    const t = morphInput.valueAsNumber;
    renderCaption(t);
    if (busy) { schedule(); return; }
    busy = true;
    try { await setProgress(t); } catch { /* a dropped frame must not break the drag */ }
    finally { busy = false; }
  };
  const schedule = () => { if (!queued && live) { queued = true; requestAnimationFrame(render); } };

  morphInput.addEventListener('input', schedule);
  detachScrubber = () => { live = false; morphInput.removeEventListener('input', schedule); };
  renderCaption(morphInput.valueAsNumber);
  // A `t` in the link reopens the morph where it was left: the same variant can
  // be shared mid-swap, not just at the start.
  const shared = Number(new URLSearchParams(location.search).get('t'));
  morphInput.valueAsNumber = Number.isFinite(shared) ? Math.min(1, Math.max(0, shared)) : 0;
  renderCaption(morphInput.valueAsNumber);
  scrubberEl.hidden = false;
  void render();
}

function setStatus(msg: string, isError = false) {
  status.textContent = msg;
  status.className = isError ? 'status error' : 'status';
}

function setLoading(step: string) {
  status.className = 'status';
  status.innerHTML = loadingHtml(step);
}

/** Bumped per run, so a slow narration never lands on the next variant's page. */
let runId = 0;

async function run(query: string) {
  const thisRun = ++runId;
  leaveCompare();
  panel.innerHTML = '';
  try {
    // A curated entry wins: it knows the numbering Ensembl accepts, so someone
    // typing the historical "HBB E6V" lands on the hero instead of a 400.
    const entry: GalleryEntry | undefined = findGalleryEntry(query);
    const v = parseVariant(entry ? entry.query : query);
    const heading = entry ? `${entry.title} — ${entry.displayLabel}` : `${v.gene} ${v.label}`;
    setLoading(`Asking Ensembl about ${v.gene} ${v.label}…`);
    // One loader for the page, the Worker and the comparison (#32). A
    // gallery entry goes in as itself; a free search as its parsed change.
    const facts = await fetchVariantFacts(entry ?? v, {
      onProteinLookup: () =>
        setLoading('Fetching the 3D shape from AlphaFold and known important regions from UniProt…'),
    }).catch((e: Error) => {
      if (e instanceof NotMissenseError) return e;
      if (/does not match input sequence/.test(e.message)) {
        throw new Error(`Position ${v.pos} in ${v.gene}'s main protein isn't ${AA_NAME[v.ref]}. Check the numbering: some older ` +
          'papers count differently (sickle cell is E6V in old numbering but E7V today, because the first building block is now counted).');
      }
      throw e;
    });

    if (facts instanceof NotMissenseError) {
      const { vep } = facts;
      // Truncating card and lost-section view come in the next slice (decision 3).
      panel.innerHTML = `<h2>${heading}</h2>
        <p>Ensembl classifies this as <b>${vep.consequence.replace(/_/g, ' ')}</b>. This first prototype only
        highlights single-letter swaps (missense changes). A card for changes that cut the protein short is coming next.</p>`;
      setStatus('');
      return;
    }

    const { vep, placement: place } = facts;
    const af = facts.alphaFold!; // asked for: the page never passes alphaFold: false
    const seqRes = af.sequence[v.pos - af.sequenceStart];
    if (seqRes !== v.ref) {
      throw new Error(`Position ${v.pos} in ${v.gene}'s main protein is ${AA_NAME[seqRes] ?? seqRes}, not ${AA_NAME[v.ref]}. ` +
        'Check the numbering (some older papers count differently, e.g. sickle cell is E6V in old numbering but E7V today).');
    }

    const sentences = explain(v, facts.proteinName, vep, place, entry?.historicalPos ?? v.pos);
    const lowConfidence = af.globalPlddt < 70;

    const note = entry ? numberingNote(entry) : '';
    const partners = entry ? comparePartners(entry) : [];
    const morphNote = entry ? morphOnlyNote(entry) : '';
    const siteNote = entry ? siteConfidenceNote(entry) : '';
    panel.innerHTML = `
      <h2>${heading}</h2>
      ${note ? `<p class="note">${note}</p>` : ''}
      ${morphNote ? `<p class="note">${morphNote}</p>` : ''}
      ${siteNote ? `<p class="note">${siteNote}</p>` : ''}
      ${partners.map(p => `<p class="compare-link"><a href="${compareHref(entry!, p)}">Compare ${entry!.title} with ${p.title}</a>, the other change at this building block.</p>`).join('')}
      ${sentences.map(s => `<p>${s}</p>`).join('')}
      ${lowConfidence ? '<p class="note">AlphaFold is only moderately confident about this protein\'s overall shape, so treat the 3D picture as a sketch.</p>' : ''}
      <dl class="facts">
        <dt>AlphaMissense</dt><dd>${vep.alphaMissense ? `${vep.alphaMissense.score.toFixed(3)} (${vep.alphaMissense.cls.replace(/_/g, ' ')})` : 'no score'}</dd>
        <dt>ClinVar</dt><dd>${vep.clinvar.length ? vep.clinvar.join(', ').replace(/_/g, ' ') : 'no reports'}</dd>
        <dt>Protein</dt><dd><a href="https://www.uniprot.org/uniprotkb/${vep.uniprot}" target="_blank" rel="noopener">${vep.uniprot}</a>
          · <a href="https://alphafold.ebi.ac.uk/entry/${vep.uniprot}" target="_blank" rel="noopener">AlphaFold model</a></dd>
        ${vep.rsid ? `<dt>Variant ID</dt><dd><a href="https://www.ncbi.nlm.nih.gov/snp/${vep.rsid}" target="_blank" rel="noopener">${vep.rsid}</a></dd>` : ''}
      </dl>
      ${entry ? '<div id="narration" aria-live="polite"><p class="narration-loading">Fetching an AI-worded summary of these facts…</p></div>' : ''}
      <p class="disclaimer">For learning only. This is not medical advice and can't tell you about your own health.</p>`;

    // AI narration sits beside the facts, never instead of them (ADR 0002),
    // and never holds up the morph.
    if (entry) {
      void fetchNarration(entry.id, location.href).then(n => {
        const slot = document.getElementById('narration');
        if (thisRun === runId && slot) slot.innerHTML = narrationHtml(n);
      });
    }

    // A curated entry with pre-computed frames gets the scrubbable morph;
    // everything else gets the static highlight.
    if (entry?.structures) {
      setLoading('Loading the morph…');
      morphBeats = beatsFor(entry);
      morphZooms = zoomsToCell(entry);
      const setProgress = await showMorph(viewerEl, {
        morphUrl: entry.structures.morph,
        frames: entry.structures.frames,
        pos: v.pos,
        zoom: morphZooms,
      });
      wireScrubber(setProgress);
    } else {
      detachScrubber?.();
      scrubberEl.hidden = true;
      setLoading('Drawing the structure…');
      await showVariant(viewerEl, { cifUrl: af.cifUrl, pos: v.pos, label: v.label, region: place.region });
    }
    setStatus('');
  } catch (e) {
    const fe = friendlyError(e as Error);
    status.className = 'status error';
    status.innerHTML = `<b>${fe.title}.</b> ${fe.hint}`;
  }
}

/**
 * The comparison (#34): two gallery changes at the same building block,
 * stacked in one dual viewer with one slider, and a card each with live facts.
 */
async function runCompare(v: string, vs: string) {
  const thisRun = ++runId;
  const read = readComparePair(v, vs);
  if (!read.ok) {
    // Said, not rendered: a mismatched pair has no honest side-by-side.
    leaveCompare();
    detachScrubber?.();
    scrubberEl.hidden = true;
    panel.innerHTML = `<h2>These two can't be compared yet</h2><p>${read.message}</p>${emptyStateHtml()}`;
    setStatus('');
    return;
  }
  const pair: ComparePair = read.pair;
  input.value = pair.top.query;
  panel.innerHTML = `${compareHeaderHtml(pair)}
    <div id="cmp-top">${compareCardHtml(pair.top, 'top', undefined)}</div>
    <div id="cmp-bottom">${compareCardHtml(pair.bottom, 'bottom', undefined)}</div>
    <p class="disclaimer">For learning only. This is not medical advice and can't tell you about your own health.</p>`;

  // Facts load beside the morphs, and one failing card never blanks the other.
  void fetchVariantFactsPair(pair.top, pair.bottom).then(outcomes => {
    if (thisRun !== runId) return;
    (['top', 'bottom'] as const).forEach((slot: Slot, i) => {
      const entry = pair[slot];
      const box = document.getElementById(`cmp-${slot}`);
      if (!box) return;
      box.innerHTML = compareCardHtml(entry, slot, outcomes[i]);
      if (!outcomes[i].ok) return;
      void fetchNarration(entry.id, location.href).then(n => {
        const slotEl = document.getElementById(`narration-${slot}`);
        if (thisRun === runId && slotEl) slotEl.innerHTML = narrationHtml(n, `-${slot}`);
      });
    });
  });

  try {
    detachScrubber?.();
    scrubberEl.hidden = true;
    viewerEl.hidden = true;
    compareEl.hidden = false;
    $('frame-top-label').textContent = `Top: ${pair.top.title}, ${pair.top.displayLabel}`;
    $('frame-bottom-label').textContent = `Bottom: ${pair.bottom.title}, ${pair.bottom.displayLabel}`;
    setLoading('Loading both morphs…');
    dual ??= await createDualViewer(compareEl);
    const viewer = dual;
    const pos = (e: typeof pair.top) => parseVariant(e.query).pos;
    await Promise.all((['top', 'bottom'] as const).map(slot => viewer.load(slot, {
      morphUrl: pair[slot].structures!.morph, frames: pair[slot].structures!.frames, pos: pos(pair[slot]),
    })));
    if (thisRun !== runId) return;
    viewer.focusSites();
    captionFor = t => compareCaption(t, pair);
    morphLabel.textContent = 'Make both swaps';
    wireScrubber(t => viewer.setProgress(t));
    setStatus('');
  } catch (e) {
    const fe = friendlyError(e as Error);
    status.className = 'status error';
    status.innerHTML = `<b>${fe.title}.</b> ${fe.hint}`;
  }
}

// Build the gallery from the curated list, so there is one source of truth.
const galleryEl = $('gallery');
galleryEl.innerHTML = GALLERY.map(
  e => `<button data-variant="${e.query}" title="${e.blurb}">
          <span class="g-title">${e.title}</span><span class="g-label">${e.displayLabel}</span>
        </button>`,
).join('');

form.addEventListener('submit', ev => { ev.preventDefault(); run(input.value); });
galleryEl.querySelectorAll<HTMLButtonElement>('[data-variant]').forEach(btn =>
  btn.addEventListener('click', () => { input.value = btn.dataset.variant!; run(btn.dataset.variant!); }));

// A skipped fibre stage is visible, not a silent console line
// (CONSTRAINTS.md: no silent degradation).
onFibreSkipped(() => {
  if (!scrubberEl.hidden) {
    beatEl.insertAdjacentHTML(
      'beforebegin',
      '<p class="skip-note">The crystal-structure stage couldn’t be fetched, so the zoom will skip from the molecule to the cell.</p>',
    );
  }
});

const params = new URLSearchParams(location.search);
const fromUrl = params.get('v');
const versus = params.get('vs');
if (fromUrl && versus) void runCompare(fromUrl, versus);
else if (fromUrl) { input.value = fromUrl; run(fromUrl); }
else panel.innerHTML = emptyStateHtml();

