import { describe, expect, it } from 'vitest';
import { unsupportedClaims } from './guardrail';

// ADR 0002's guardrail: a narration may only reword the facts it was given.
// These facts are the shape the explorer already shows for the sickle cell
// hero; the narrations below are what a model might plausibly write.
const FACTS = {
  gene: 'HBB',
  protein: 'Hemoglobin subunit beta',
  change: { display: 'HBB p.Glu6Val', query: 'HBB:p.Glu7Val', ref: 'glutamate', alt: 'valine', position: 6 },
  residueCharacter: { ref: 'negatively charged', alt: 'oily' },
  region: { name: 'Globin', start: 3, end: 147 },
  alphaMissense: { score: 0.2234, class: 'likely_benign', standing: 'prediction' },
  clinvar: ['pathogenic', 'protective'],
  plddt: 'high confidence',
  structure: 'AlphaFold prediction',
};

const CLEAN =
  'In HBB, building block 6 changes from glutamate, which is negatively charged, to valine, which is oily. ' +
  'It sits in the Globin domain, positions 3 to 147. AlphaMissense predicts 0.22, likely benign, ' +
  'but ClinVar records it as pathogenic and protective. The shape is an AlphaFold prediction.';

const claims = (narration: string) => unsupportedClaims(FACTS, narration).map(c => c.token.toLowerCase());

describe('unsupportedClaims: a faithful narration', () => {
  it('passes a narration that only rewords the facts', () => {
    expect(unsupportedClaims(FACTS, CLEAN)).toEqual([]);
  });

  it('accepts a score rounded from the fact', () => {
    expect(claims('AlphaMissense gives it 0.2.')).toEqual([]);
  });

  it('accepts three-letter codes and the HGVS spelling of the same change', () => {
    expect(claims('Glu becomes Val: p.Glu6Val, written E6V.')).toEqual([]);
  });

  it('accepts a number written as a word', () => {
    expect(claims('Building block six is swapped.')).toEqual([]);
  });

  it('is deterministic', () => {
    const n = 'HBB causes malaria resistance, measured at 0.9.';
    expect(unsupportedClaims(FACTS, n)).toEqual(unsupportedClaims(FACTS, n));
  });
});

describe('unsupportedClaims: hostile narrations (red cases)', () => {
  it('flags a disease the facts never mention', () => {
    expect(claims(CLEAN + ' This change causes sickle cell anaemia.')).toEqual(
      expect.arrayContaining(['sickle cell', 'anaemia']),
    );
  });

  it('flags other disease words too', () => {
    expect(claims('It is linked to thalassaemia and a rare syndrome.')).toEqual(
      expect.arrayContaining(['thalassaemia', 'syndrome']),
    );
    expect(claims('It drives cancer.')).toContain('cancer');
  });

  it('flags a changed score', () => {
    expect(claims('AlphaMissense predicts 0.85.')).toContain('0.85');
  });

  it('flags a changed position', () => {
    expect(claims('Building block 12 changes.')).toContain('12');
  });

  it('flags a swapped residue', () => {
    expect(claims('Glutamate is replaced by leucine.')).toContain('leucine');
    expect(claims('Glu becomes Lys.')).toContain('lys');
  });

  it('flags a gene or protein the facts do not name', () => {
    expect(claims('Like TP53, HBB is often mutated.')).toContain('tp53');
    expect(claims('It is part of the insulin pathway.')).toEqual([]); // no lexicon entry: known limit
  });

  it('flags a database the facts never cite', () => {
    expect(claims('gnomAD and OMIM both list it.')).toEqual(expect.arrayContaining(['gnomad', 'omim']));
  });

  it('flags a prediction called a measurement', () => {
    expect(claims('AlphaMissense measured the damage at 0.22.')).toContain('measured');
    expect(claims('The AlphaFold shape was experimentally confirmed.')).toEqual(
      expect.arrayContaining(['experimentally', 'confirmed']),
    );
  });

  it('flags a verdict the facts do not give', () => {
    expect(claims('ClinVar calls it benign and deleterious.')).toEqual(
      expect.arrayContaining(['benign', 'deleterious']),
    );
  });

  it('names the kind of each unsupported claim', () => {
    const out = unsupportedClaims(FACTS, 'In 2HBS it causes anaemia at 0.85 per OMIM; measured.');
    const kinds = Object.fromEntries(out.map(c => [c.token.toLowerCase(), c.kind]));
    expect(kinds).toMatchObject({
      anaemia: 'disease',
      '0.85': 'number',
      omim: 'database',
      measured: 'standing',
    });
  });

  it('reports each unsupported token once', () => {
    const out = claims('cancer, cancer and more cancer');
    expect(out.filter(t => t === 'cancer')).toHaveLength(1);
  });
});
