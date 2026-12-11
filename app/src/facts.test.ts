import { describe, expect, it } from 'vitest';
import type { VepResult } from './api';
import { narrationFacts } from './facts';
import { heroEntry } from './gallery';
import { unsupportedClaims } from './guardrail';
import { parseVariant } from './parse';

const vep: VepResult = {
  consequence: 'missense_variant', uniprot: 'P68871', proteinPos: 7, aminoAcids: 'E/V',
  alphaMissense: { score: 0.2234, cls: 'likely_benign' },
  clinvar: ['other', 'pathogenic', 'protective', 'not_provided'], rsid: 'rs334',
};
const place = { region: { type: 'Domain', start: 3, end: 147, description: 'Globin' }, nearbySites: [] };

describe('narrationFacts: the only input a narration model sees (ADR 0002)', () => {
  const f = narrationFacts(heroEntry(), parseVariant(heroEntry().query), vep, 'Hemoglobin subunit beta', place);

  it('names the variant the way the page does, in display numbering', () => {
    expect(f.variant).toBe('HBB p.Glu6Val');
    expect(f.position).toBe(6);
  });

  it('carries both residues with their character', () => {
    expect(f.from).toEqual({ residue: 'glutamate', character: 'negatively charged' });
    expect(f.to).toEqual({ residue: 'valine', character: 'oily' });
  });

  it('labels the AlphaMissense score as a prediction', () => {
    expect(f.alphaMissense).toEqual({ score: 0.223, class: 'likely benign', standing: 'prediction' });
  });

  it('keeps only real ClinVar verdicts, in words', () => {
    expect(f.clinvar).toEqual(['pathogenic', 'protective']);
  });

  it('says the shape is a prediction, and gives the region', () => {
    expect(f.structure).toBe('AlphaFold prediction');
    expect(f.region).toEqual({ name: 'Globin', start: 3, end: 147 });
  });

  it('gives a faithful sentence nothing to flag', () => {
    const s = 'In HBB p.Glu6Val, glutamate becomes valine at position 6. AlphaMissense predicts 0.22, likely benign; ClinVar lists pathogenic and protective.';
    expect(unsupportedClaims(f, s)).toEqual([]);
  });
});
