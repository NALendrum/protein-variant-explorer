// The fact input for AI narration (ADR 0002): everything the model may say,
// and nothing else. The Worker builds it from the same fetched data the page
// shows, and the guardrail checks the narration against exactly this object.

import type { VepResult } from './api';
import { CHARACTER, type Placement } from './explain';
import type { GalleryEntry } from './gallery';
import { AA_NAME, type ProteinChange } from './parse';

export interface NarrationFacts {
  variant: string;
  gene: string;
  protein: string;
  /** In the numbering the page shows (historical for haemoglobin). */
  position: number;
  from: { residue: string; character: string };
  to: { residue: string; character: string };
  region: { name: string; start: number; end: number } | null;
  nearbySites: string[];
  alphaMissense: { score: number; class: string; standing: 'prediction' } | null;
  clinvar: string[];
  structure: 'AlphaFold prediction';
}

const words = (s: string) => s.replace(/_/g, ' ');

export function narrationFacts(
  entry: GalleryEntry, v: ProteinChange, vep: VepResult, protein: string, place: Placement,
): NarrationFacts {
  const residue = (aa: string) => ({ residue: AA_NAME[aa], character: CHARACTER[aa] ?? 'unusual' });
  return {
    variant: entry.displayLabel,
    gene: v.gene,
    protein,
    position: entry.historicalPos ?? v.pos,
    from: residue(v.ref),
    to: residue(v.alt),
    region: place.region
      ? { name: place.region.description || place.region.type, start: place.region.start, end: place.region.end }
      : null,
    nearbySites: place.nearbySites.map(s => `${s.type.toLowerCase()}${s.description ? `: ${s.description}` : ''}`),
    alphaMissense: vep.alphaMissense
      ? { score: Math.round(vep.alphaMissense.score * 1000) / 1000, class: words(vep.alphaMissense.cls), standing: 'prediction' }
      : null,
    clinvar: [...new Set(vep.clinvar.filter(c => c !== 'other' && c !== 'not_provided').map(words))],
    structure: 'AlphaFold prediction',
  };
}
