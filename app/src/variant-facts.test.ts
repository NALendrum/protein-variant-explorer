import { describe, expect, it } from 'vitest';
import { findGalleryEntry, heroEntry } from './gallery';
import { parseVariant } from './parse';
import {
  NotMissenseError, fetchVariantFacts, fetchVariantFactsPair, variantNarrationFacts,
} from './variant-facts';

// Canned answers, shaped like the real services' JSON that api.ts reads.
const vepHbb = [{
  most_severe_consequence: 'missense_variant',
  colocated_variants: [{ id: 'rs334', clin_sig_allele: 'A:pathogenic;A:protective' }],
  transcript_consequences: [{
    canonical: 1, consequence_terms: ['missense_variant'], swissprot: ['P68871.185'],
    protein_start: 7, amino_acids: 'E/V', strand: -1, variant_allele: 'T',
    alphamissense: { am_pathogenicity: 0.2234, am_class: 'likely_benign' },
  }],
}];
const vepKras = [{
  most_severe_consequence: 'missense_variant',
  transcript_consequences: [{
    canonical: 1, consequence_terms: ['missense_variant'], swissprot: ['P01116.1'],
    protein_start: 12, amino_acids: 'G/V', strand: -1, variant_allele: 'A',
  }],
}];
const vepStop = [{
  most_severe_consequence: 'stop_gained',
  transcript_consequences: [{
    canonical: 1, consequence_terms: ['stop_gained'], swissprot: ['P04637.1'],
    protein_start: 196, amino_acids: 'R/*', strand: -1, variant_allele: 'A',
  }],
}];
const uniprotHbb = {
  proteinDescription: { recommendedName: { fullName: { value: 'Hemoglobin subunit beta' } } },
  comments: [{ commentType: 'FUNCTION', texts: [{ value: 'Involved in oxygen transport.' }] }],
  features: [
    { type: 'Domain', location: { start: { value: 3 }, end: { value: 147 } }, description: 'Globin' },
    { type: 'Binding site', location: { start: { value: 8 }, end: { value: 8 } }, description: '' },
  ],
};
const alphaFoldHbb = [{
  uniprotAccession: 'P68871', bcifUrl: 'https://alphafold.ebi.ac.uk/files/AF-P68871-F1-model_v4.bcif',
  sequence: 'MVHLTPEEKSAVTALWGKV', sequenceStart: 1, uniprotDescription: 'Hemoglobin beta (AlphaFold)', globalMetricValue: 97.2,
}];

type Routes = Record<string, unknown | number>;

/**
 * A fetch that answers from canned JSON by URL substring; a number is an HTTP
 * error status. The last matching route wins, so spread-in overrides apply.
 */
function fakeFetch(routes: Routes) {
  const calls: string[] = [];
  const f = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const key = Object.keys(routes).reverse().find(k => url.includes(k));
    if (!key) return new Response(JSON.stringify({ error: 'no route' }), { status: 404 });
    const body = routes[key];
    if (typeof body === 'number') return new Response(JSON.stringify({ error: 'down' }), { status: body });
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  return { f, calls };
}

const hbbRoutes: Routes = {
  'rest.ensembl.org/vep/human/hgvs/HBB': vepHbb,
  'rest.uniprot.org/uniprotkb/P68871.json': uniprotHbb,
  'alphafold.ebi.ac.uk/api/prediction/P68871': alphaFoldHbb,
};

describe('fetchVariantFacts: one live fact loader (#32)', () => {
  it('calls VEP for the entry query, then UniProt and AlphaFold for the protein VEP names', async () => {
    const { f, calls } = fakeFetch(hbbRoutes);
    await fetchVariantFacts(heroEntry(), { fetch: f });
    expect(calls).toHaveLength(3);
    expect(calls[0]).toContain(`rest.ensembl.org/vep/human/hgvs/${encodeURIComponent('HBB:p.Glu7Val')}`);
    expect(calls[0]).toContain('AlphaMissense=1');
    expect(calls.slice(1)).toContain('https://alphafold.ebi.ac.uk/api/prediction/P68871');
    expect(calls.slice(1).some(u => u.startsWith('https://rest.uniprot.org/uniprotkb/P68871.json?fields='))).toBe(true);
  });

  it('returns everything the page renders', async () => {
    const { f } = fakeFetch(hbbRoutes);
    const facts = await fetchVariantFacts(heroEntry(), { fetch: f });
    expect(facts.variant).toEqual(parseVariant('HBB E7V'));
    expect(facts.vep).toMatchObject({ uniprot: 'P68871', consequence: 'missense_variant', rsid: 'rs334' });
    expect(facts.vep.clinvar.sort()).toEqual(['pathogenic', 'protective']);
    expect(facts.features).toHaveLength(2);
    expect(facts.functionText).toBe('Involved in oxygen transport.');
    expect(facts.alphaFold).toMatchObject({ cifUrl: alphaFoldHbb[0].bcifUrl, globalPlddt: 97.2, sequenceStart: 1 });
    expect(facts.placement.region).toMatchObject({ type: 'Domain', description: 'Globin', start: 3, end: 147 });
    expect(facts.placement.nearbySites).toEqual([{ type: 'Binding site', start: 8, end: 8, description: '' }]);
  });

  it('skips AlphaFold DB entirely when alphaFold is false (it 403s a Worker)', async () => {
    const { f, calls } = fakeFetch({ ...hbbRoutes, 'alphafold.ebi.ac.uk': 403 });
    const facts = await fetchVariantFacts(heroEntry(), { fetch: f, alphaFold: false });
    expect(calls.some(u => u.includes('alphafold'))).toBe(false);
    expect(calls).toHaveLength(2);
    expect(facts.alphaFold).toBeUndefined();
  });

  describe('protein name', () => {
    it('prefers the UniProt recommended name', async () => {
      const { f } = fakeFetch(hbbRoutes);
      expect((await fetchVariantFacts(heroEntry(), { fetch: f })).proteinName).toBe('Hemoglobin subunit beta');
    });

    it("falls back to AlphaFold's description when UniProt has no recommended name", async () => {
      const { f } = fakeFetch({ ...hbbRoutes, 'rest.uniprot.org': { features: [] } });
      expect((await fetchVariantFacts(heroEntry(), { fetch: f })).proteinName).toBe('Hemoglobin beta (AlphaFold)');
    });

    it('falls back to the gene when neither names it', async () => {
      const { f } = fakeFetch({ ...hbbRoutes, 'rest.uniprot.org': { features: [] } });
      expect((await fetchVariantFacts(heroEntry(), { fetch: f, alphaFold: false })).proteinName).toBe('HBB');
    });
  });

  it('takes a free-search ProteinChange as well as a gallery entry', async () => {
    const { f, calls } = fakeFetch(hbbRoutes);
    const facts = await fetchVariantFacts(parseVariant('HBB E7V'), { fetch: f });
    expect(calls[0]).toContain(encodeURIComponent('HBB:p.Glu7Val'));
    expect(facts.proteinName).toBe('Hemoglobin subunit beta');
  });

  it('stops after VEP for a change that is not a missense swap, keeping what VEP said', async () => {
    const { f, calls } = fakeFetch({ 'rest.ensembl.org': vepStop });
    const err = await fetchVariantFacts(parseVariant('TP53 R196*'), { fetch: f }).catch(e => e);
    expect(err).toBeInstanceOf(NotMissenseError);
    expect(err.vep.consequence).toBe('stop_gained');
    expect(calls).toHaveLength(1);
  });

  it('passes the VEP error message through untouched, so the page can rewrite it', async () => {
    const f = (async () => new Response(JSON.stringify({ error: 'Reference amino acid does not match input sequence' }), { status: 400 })) as typeof fetch;
    await expect(fetchVariantFacts(heroEntry(), { fetch: f })).rejects.toThrow(/does not match input sequence/);
  });
});

describe('variantNarrationFacts', () => {
  it('builds the narration facts from the loaded facts, in display numbering', async () => {
    const { f } = fakeFetch(hbbRoutes);
    const facts = await fetchVariantFacts(heroEntry(), { fetch: f, alphaFold: false });
    const n = variantNarrationFacts(heroEntry(), facts);
    expect(n).toMatchObject({
      variant: 'HBB p.Glu6Val', gene: 'HBB', protein: 'Hemoglobin subunit beta', position: 6,
      from: { residue: 'glutamate' }, to: { residue: 'valine' },
      region: { name: 'Globin', start: 3, end: 147 },
      nearbySites: ['binding site'],
      alphaMissense: { score: 0.223, class: 'likely benign', standing: 'prediction' },
      structure: 'AlphaFold prediction',
    });
    expect([...n.clinvar].sort()).toEqual(['pathogenic', 'protective']);
  });
});

describe('fetchVariantFactsPair: one failing variant does not blank the other', () => {
  it('returns facts for the one that loaded and the error for the one that did not', async () => {
    const kras = findGalleryEntry('KRAS G12V')!;
    const { f } = fakeFetch({ ...hbbRoutes, 'vep/human/hgvs/KRAS': 503 });
    const [a, b] = await fetchVariantFactsPair(heroEntry(), kras, { fetch: f });
    expect(a.ok).toBe(true);
    if (a.ok) expect(a.facts.proteinName).toBe('Hemoglobin subunit beta');
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.error.message).toMatch(/Ensembl VEP could not answer \(503\)/);
  });

  it('passes the options to both loads', async () => {
    const { f, calls } = fakeFetch({ ...hbbRoutes, 'vep/human/hgvs/KRAS': vepKras, 'uniprotkb/P01116': { features: [] } });
    const [a, b] = await fetchVariantFactsPair(heroEntry(), findGalleryEntry('KRAS G12V')!, { fetch: f, alphaFold: false });
    expect(a.ok && b.ok).toBe(true);
    expect(calls.some(u => u.includes('alphafold'))).toBe(false);
  });
});
