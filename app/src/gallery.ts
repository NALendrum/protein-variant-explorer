// The curated gallery: famous, well-studied variants a learner can click into.
//
// Each entry separates two things that are easy to confuse:
//   `query`        what we send to Ensembl, in the numbering Ensembl accepts
//   `displayLabel` what we show a human, in the numbering the literature uses
// For sickle cell those differ by one (see `numberingNote`), so both are shown.

import { MORPH_BEATS, type Beat } from './morph';
import { parseVariant } from './parse';

export interface GalleryEntry {
  id: string;
  /** Sent to Ensembl VEP. Must be numbering the API accepts. */
  query: string;
  /** Short human name, e.g. "Sickle cell". */
  title: string;
  /** How the change is written in the literature, e.g. "HBB p.Glu6Val". */
  displayLabel: string;
  /** One line for the gallery button. */
  blurb: string;
  rsid?: string;
  /** Set when the display numbering differs from the query numbering. */
  historicalPos?: number;
  /** Extra spellings a learner might type that should land on this entry. */
  aliases?: string[];
  /**
   * `story` carries every beat out to the cell (sickle cell only); `morph`
   * carries beats 1-2 and stops at the molecule (CONTEXT glossary). Entries
   * without `structures` get the static highlight and need neither.
   */
  kind?: 'story' | 'morph';
  /** Pre-computed structures for the morph, built by tools/precompute/place.py. */
  structures?: { wt: string; mutant: string; morph: string; frames: number };
  /** Scrubber captions for a Morph entry; a Story uses MORPH_BEATS. */
  beats?: Beat[];
}

export const GALLERY: GalleryEntry[] = [
  {
    id: 'hbb-sickle',
    // Research #4: HBB:p.Glu6Val returns HTTP 400 (residue 6 is Pro); Glu7Val works.
    query: 'HBB E7V',
    title: 'Sickle cell',
    displayLabel: 'HBB p.Glu6Val',
    blurb: 'One letter changes and red blood cells turn sickle-shaped.',
    rsid: 'rs334',
    historicalPos: 6,
    kind: 'story',
    aliases: ['HBB E6V', 'HBB p.Glu6Val', 'HBB Glu6Val', 'sickle', 'sickle cell'],
    // Relative to the tool's page at /explore/, so the whole site stays
    // portable under any base path (CONTEXT decision 22 moved it here).
    structures: {
      wt: '../structures/AF-P68871-F1-wt.pdb',
      mutant: '../structures/AF-P68871-F1-E6V.pdb',
      morph: '../structures/AF-P68871-F1-E6V-morph.pdb',
      frames: 9,
    },
  },
  {
    id: 'kras-g12v',
    // Research for #22: VEP accepts KRAS:p.Gly12Val (canonical transcript,
    // P01116 residue 12 is Gly); the literature uses the same numbering.
    query: 'KRAS G12V',
    title: 'A cancer hotspot in KRAS',
    displayLabel: 'KRAS p.Gly12Val',
    blurb: 'Glycine 12, the smallest building block, swapped for valine.',
    rsid: 'rs121913529',
    kind: 'morph',
    aliases: ['KRAS p.Gly12Val', 'KRAS Gly12Val'],
    structures: {
      wt: '../structures/AF-P01116-F1-wt.pdb',
      mutant: '../structures/AF-P01116-F1-G12V.pdb',
      morph: '../structures/AF-P01116-F1-G12V-morph.pdb',
      frames: 9,
    },
    // Only what the structures themselves show: no biology beyond the swap.
    beats: [
      {
        id: 'place',
        from: 0,
        caption: 'Building block 12 is glycine, the smallest building block: it has no side chain at all.',
      },
      {
        id: 'morph',
        from: 0.05,
        caption: 'Drag to make the swap. Valine grows a side chain where glycine had none, filling space that used to be empty.',
      },
      {
        id: 'consequence',
        from: 0.95,
        caption: 'Valine now sits at building block 12, on the predicted shape of the KRAS protein.',
      },
    ],
  },
  {
    id: 'tp53-r175h',
    query: 'TP53 R175H',
    title: 'A hotspot in the guardian of the genome',
    displayLabel: 'TP53 p.Arg175His',
    blurb: 'One of the most common cancer mutations.',
    aliases: ['TP53 p.Arg175His'],
  },
];

export function heroEntry(): GalleryEntry {
  return GALLERY[0];
}

/** Only a Story pulls back past the molecule to the fibre and the cell. */
export function zoomsToCell(entry: GalleryEntry): boolean {
  return entry.kind === 'story';
}

/** The scrubber captions for an entry's morph. */
export function beatsFor(entry: GalleryEntry): Beat[] {
  return entry.beats ?? MORPH_BEATS;
}

/**
 * Said on screen for a Morph entry, so nobody waits for a zoom that will not
 * come or reads the molecule as a cell-scale story (CONSTRAINTS.md section 4).
 */
export function morphOnlyNote(entry: GalleryEntry): string {
  if (entry.kind !== 'morph') return '';
  return 'The zoom out past the molecule belongs to the sickle cell story only. This change is shown on the ' +
    'molecule, and no cell is drawn for it.';
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export function findGalleryEntry(input: string): GalleryEntry | undefined {
  const q = norm(input);
  return GALLERY.find(
    e => norm(e.query) === q || norm(e.displayLabel) === q || (e.aliases ?? []).some(a => norm(a) === q),
  );
}

/**
 * Explains the off-by-one when an entry's display numbering differs from the
 * numbering we query with. Haemoglobin's first building block (a methionine)
 * is cut off the finished protein, so the literature counts from the one after
 * it, while the databases count from the first.
 */
export function numberingNote(entry: GalleryEntry): string {
  if (entry.historicalPos === undefined) return '';
  const change = parseVariant(entry.query);
  return (
    `Written as <b>${entry.displayLabel}</b> in the textbooks, which count from the second building block ` +
    `(the first, a methionine, is trimmed off the finished protein). Databases count from the first, ` +
    `so the same change is <b>p.${change.ref}${change.pos}${change.alt}</b> there — we ask Ensembl for ` +
    `<b>${change.hgvs.split(':')[1]}</b>.`
  );
}
