// Builds the plain-language explanation from fetched facts (decision 4: templates, no AI text).

import type { Feature, VepResult } from './api';
import { AA_NAME, type ProteinChange } from './parse';

export const CHARACTER: Record<string, string> = {
  R: 'positively charged', K: 'positively charged', H: 'mildly positive',
  D: 'negatively charged', E: 'negatively charged',
  S: 'water-loving', T: 'water-loving', N: 'water-loving', Q: 'water-loving', Y: 'bulky, water-loving', C: 'sulfur-containing',
  A: 'small, oily', V: 'oily', L: 'oily', I: 'oily', M: 'oily', F: 'bulky, oily', W: 'very bulky, oily',
  G: 'tiny and flexible', P: 'rigid, kink-forming',
};

const REGION_TYPES = ['DNA binding', 'Domain', 'Zinc finger', 'Motif'];
const POINT_TYPES = ['Active site', 'Binding site', 'Site'];

export interface Placement {
  region?: Feature; // the main known region the change sits in (shaded on the structure)
  nearbySites: Feature[]; // point features within 3 residues
}

export function placeOnProtein(pos: number, features: Feature[]): Placement {
  const containing = features.filter(f => f.start <= pos && pos <= f.end);
  const region =
    REGION_TYPES.map(t => containing.find(f => f.type === t)).find(Boolean) ??
    containing.find(f => f.type === 'Region' && !/disordered|interaction with/i.test(f.description));
  const near = features.filter(f => POINT_TYPES.includes(f.type) && Math.abs(f.start - pos) <= 3
    && !/microbial infection/i.test(f.description));
  // UniProt often lists one site per residue (KRAS has three undescribed
  // binding sites at 13-15): say each kind once, spanning its positions, so
  // neither the page nor the narration facts repeat themselves (#31).
  const merged = new Map<string, Feature>();
  for (const f of near) {
    const key = `${f.type}\u0000${f.description}`;
    const m = merged.get(key);
    merged.set(key, m ? { ...m, start: Math.min(m.start, f.start), end: Math.max(m.end, f.end) } : { ...f });
  }
  return { region, nearbySites: [...merged.values()] };
}

function regionName(f: Feature): string {
  if (f.type === 'DNA binding') return 'the part that grips DNA';
  const d = f.description || f.type.toLowerCase();
  return `the "${d}" ${f.type === 'Region' ? 'region' : f.type.toLowerCase()}`;
}

const AM_PLAIN: Record<string, string> = {
  likely_pathogenic: 'likely to disrupt the protein',
  ambiguous: 'uncertain, could go either way',
  likely_benign: 'likely harmless',
};

const CLINVAR_PLAIN: Record<string, string> = {
  pathogenic: 'disease-causing', likely_pathogenic: 'likely disease-causing',
  uncertain_significance: 'of uncertain significance', likely_benign: 'likely harmless',
  benign: 'harmless', protective: 'protective (it can shield against a disease)', conflicting_interpretations_of_pathogenicity: 'disputed between labs',
};

export function explain(
  v: ProteinChange,
  proteinName: string,
  vep: VepResult,
  place: Placement,
  /** Position to show a reader, when the literature counts differently (e.g. sickle cell). */
  displayPos: number = v.pos,
): string[] {
  const out: string[] = [];
  out.push(
    `${v.gene} carries the instructions for <b>${proteinName}</b>. In this change, building block number ${displayPos}, ` +
    `${AA_NAME[v.ref]} (${CHARACTER[v.ref] ?? 'unusual'}), is swapped for ${AA_NAME[v.alt]} (${CHARACTER[v.alt] ?? 'unusual'}).`,
  );

  if (place.region) {
    out.push(`It sits inside ${regionName(place.region)} (positions ${place.region.start} to ${place.region.end}, shaded blue).`);
  } else {
    out.push('UniProt doesn\'t mark this position as part of a known functional region.');
  }
  for (const s of place.nearbySites) {
    const where = s.start === v.pos ? 'exactly at' : 'right next to';
    out.push(`It is ${where} a known ${s.type.toLowerCase()}${s.description ? ` (${s.description})` : ''}.`);
  }

  if (vep.alphaMissense) {
    const { score, cls } = vep.alphaMissense;
    out.push(
      `AlphaMissense, an AI that has scored almost every possible single-letter change in human proteins, ` +
      `rates this ${score.toFixed(2)} out of 1: ${AM_PLAIN[cls] ?? cls.replace(/_/g, ' ')}.`,
    );
  }

  if (vep.clinvar.length) {
    const labels = [...new Set(vep.clinvar.filter(c => c !== 'other' && c !== 'not_provided').map(c => CLINVAR_PLAIN[c] ?? c.replace(/_/g, ' ')))];
    out.push(`In ClinVar, where clinical labs share what they've found, it is recorded as ${labels.join(' / ')}.`);
  } else {
    out.push('ClinVar has no clinical reports for this exact change.');
  }

  // When the AI prediction and real-world clinical reports disagree, say so: that's a lesson in itself.
  const clinBad = vep.clinvar.some(c => c === 'pathogenic' || c === 'likely_pathogenic');
  const clinOk = vep.clinvar.some(c => c === 'benign' || c === 'likely_benign');
  const am = vep.alphaMissense?.cls;
  if ((am === 'likely_benign' && clinBad) || (am === 'likely_pathogenic' && clinOk && !clinBad)) {
    out.push('<b>The prediction and the clinical evidence disagree here.</b> AlphaMissense mostly judges whether a swap breaks ' +
      'the protein\'s shape or job. Some changes cause disease another way, for example by making proteins stick together, ' +
      'so real-world clinical reports win when the two clash.');
  }
  return out;
}
