// The curated gallery: famous, well-studied variants a learner can click into.
//
// Each entry separates two things that are easy to confuse:
//   `query`        what we send to Ensembl, in the numbering Ensembl accepts
//   `displayLabel` what we show a human, in the numbering the literature uses
// For sickle cell those differ by one (see `numberingNote`), so both are shown.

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
  /** Pre-computed structures for the morph (issue #5); hero only, for now. */
  structures?: { wt: string; mutant: string; morph: string; frames: number };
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
