// The comparison view's pure core (#34): two gallery changes at the same
// position, stacked in one dual viewer (#33) with a card each, as Nick chose
// from the #30 prototype (B's stacked layout, C's per-change information).
//
// Everything here is derived from the gallery and the live facts; nothing is
// recorded by hand, and nothing says more than the residues and the fetched
// facts do (CONSTRAINTS.md section 4).

import { CHARACTER } from './explain';
import { beatsFor, findGalleryEntry, siteConfidenceNote, GALLERY, type GalleryEntry } from './gallery';
import { beatAt } from './morph';
import { AA_NAME, parseVariant } from './parse';
import { friendlyError } from './states';
import type { VariantFactsOutcome } from './variant-facts';
import type { Slot } from './dual-frames';

export interface ComparePair { top: GalleryEntry; bottom: GalleryEntry }

export type ComparePairResult = { ok: true; pair: ComparePair } | { ok: false; message: string };

const site = (e: GalleryEntry) => { const v = parseVariant(e.query); return { gene: v.gene, pos: v.pos }; };
const named = (e: GalleryEntry) => `${e.title} (${e.displayLabel})`;

/** Reads `?v=` and `?vs=` into a pair the dual viewer can show, or says why it cannot. */
export function readComparePair(v: string, vs: string): ComparePairResult {
  const entries: GalleryEntry[] = [];
  for (const q of [v, vs]) {
    const e = findGalleryEntry(q);
    if (!e?.structures) {
      return {
        ok: false,
        message: `${q} isn't a gallery change with a pre-computed morph, so it can't be compared yet. ` +
          'The comparison works for two gallery changes at the same building block.',
      };
    }
    entries.push(e);
  }
  const [top, bottom] = entries;
  if (top.id === bottom.id) {
    return { ok: false, message: `Both of those are the same change, ${named(top)}. Pick a different change at the same building block.` };
  }
  const a = site(top), b = site(bottom);
  if (a.gene !== b.gene || a.pos !== b.pos) {
    return {
      ok: false,
      message: `${named(top)} and ${named(bottom)} change different building blocks. ` +
        'For now the comparison shows two changes at the same position.',
    };
  }
  return { ok: true, pair: { top, bottom } };
}

/** Gallery changes with a morph at the same building block as `entry`. */
export function comparePartners(entry: GalleryEntry): GalleryEntry[] {
  if (!entry.structures) return [];
  const s = site(entry);
  return GALLERY.filter(e => e.id !== entry.id && e.structures && site(e).gene === s.gene && site(e).pos === s.pos);
}

/** A link to the comparison, relative to the tool page. */
export function compareHref(top: GalleryEntry, bottom: GalleryEntry): string {
  return `?v=${encodeURIComponent(top.query)}&vs=${encodeURIComponent(bottom.query)}`;
}

/** The charge a residue carries, in the page's own words (CHARACTER in explain.ts). */
function chargeOf(aa: string): -1 | 0 | 1 {
  const c = CHARACTER[aa] ?? '';
  if (/negatively/.test(c)) return -1;
  if (/positive/.test(c)) return 1;
  return 0;
}

export type ChargeChange = 'kept' | 'lost' | 'flipped' | 'gained' | 'none';

export function chargeChange(ref: string, alt: string): ChargeChange {
  const a = chargeOf(ref), b = chargeOf(alt);
  if (a === 0 && b === 0) return 'none';
  if (a === 0) return 'gained';
  if (b === 0) return 'lost';
  return a === b ? 'kept' : 'flipped';
}

const CHARGE_WORDS: Record<ChargeChange, string> = {
  kept: 'the charge is kept',
  lost: 'the charge is lost',
  flipped: 'the charge is flipped',
  gained: 'a charge appears',
  none: 'neither carries a charge',
};

const residue = (aa: string) => `${AA_NAME[aa]} (${CHARACTER[aa] ?? 'unusual'})`;

/** What each swap does to the charge, said from the residues alone. */
export function chargeVerdict({ top, bottom }: ComparePair): string {
  const a = parseVariant(top.query), b = parseVariant(bottom.query);
  const line = (e: GalleryEntry, ref: string, alt: string) =>
    `In <b>${e.title}</b>, ${residue(alt)} takes its place: ${CHARGE_WORDS[chargeChange(ref, alt)]}.`;
  return `Both start from ${residue(a.ref)}. ${line(top, a.ref, a.alt)} ${line(bottom, b.ref, b.alt)}`;
}

/** The scrubber caption: each frame's own beat, named by where it sits on screen. */
export function compareCaption(t: number, { top, bottom }: ComparePair): string {
  return `<span class="cmp-cap">Top, ${top.title}: ${beatAt(t, beatsFor(top)).caption}</span> ` +
    `<span class="cmp-cap">Bottom, ${bottom.title}: ${beatAt(t, beatsFor(bottom)).caption}</span>`;
}

/** The comparison's heading, the shared position, and what it does not show. */
export function compareHeaderHtml(pair: ComparePair): string {
  const { top, bottom } = pair;
  const v = parseVariant(top.query);
  const shown = top.historicalPos ?? v.pos;
  const where = shown === v.pos ? `building block ${v.pos}` : `building block ${shown} (${v.pos} in the databases)`;
  const story = [top, bottom].find(e => e.kind === 'story');
  const zoom = story
    ? `Both stop at the molecule here: the zoom out to the cell is part of the ${story.title.toLowerCase()} story, on its own page.`
    : 'Both are shown at the molecule.';
  return `<h2>${top.title} and ${bottom.title}</h2>
    <p>Two different swaps at the same spot: ${where} of ${v.gene}. Drag the slider to make both at once.</p>
    <p class="note">${zoom}</p>
    <p class="verdict">${chargeVerdict(pair)}</p>`;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const words = (s: string) => esc(s.replace(/_/g, ' '));

/** One change's card: as prototype C, but every value live. */
export function compareCardHtml(entry: GalleryEntry, slot: Slot, outcome: VariantFactsOutcome | undefined): string {
  const v = parseVariant(entry.query);
  const head = `<p class="eyebrow">${slot === 'top' ? 'Top view' : 'Bottom view'}</p>
      <h3 id="card-${slot}-h">${entry.title} <span class="card-label">${entry.displayLabel}</span></h3>
      <p class="swap">${cap(residue(v.ref))} → ${residue(v.alt)}.</p>`;
  let body: string;
  if (!outcome) {
    body = '<p class="narration-loading">Fetching the facts for this change…</p>';
  } else if (!outcome.ok) {
    const fe = friendlyError(outcome.error);
    body = `<p class="note">Couldn’t fetch the facts for this change: ${fe.title.toLowerCase()}. ${fe.hint}</p>`;
  } else {
    const { vep } = outcome.facts;
    const am = vep.alphaMissense;
    const siteNote = siteConfidenceNote(entry);
    body = `<dl class="facts">
        <dt>AlphaMissense (prediction)</dt><dd>${am ? `${am.score.toFixed(3)} (${words(am.cls)})` : 'no score'}</dd>
        <dt>ClinVar</dt><dd>${vep.clinvar.length ? words(vep.clinvar.join(', ')) : 'no reports'}</dd>
        ${vep.rsid ? `<dt>Variant ID</dt><dd><a href="https://www.ncbi.nlm.nih.gov/snp/${esc(vep.rsid)}" target="_blank" rel="noopener">${esc(vep.rsid)}</a></dd>` : ''}
      </dl>
      ${siteNote ? `<p class="note">${siteNote}</p>` : ''}
      <div id="narration-${slot}" class="compare-narration" aria-live="polite"><p class="narration-loading">Fetching an AI-worded summary…</p></div>`;
  }
  return `<article class="compare-card" aria-labelledby="card-${slot}-h">${head}${body}</article>`;
}
