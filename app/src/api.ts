// Thin wrappers around the public services we build on.
// Every service here allows direct browser calls (CORS), so no backend is needed.

import type { ProteinChange } from './parse';

/** The fetch to use; injectable so tests run offline. Called bare, never as a method, so the global keeps its `this`. */
export type Fetch = typeof fetch;

async function getJson<T>(url: string, what: string, fetchImpl: Fetch = fetch): Promise<T> {
  const res = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json()).error ?? ''; } catch { /* ignore */ }
    throw new Error(`${what} could not answer (${res.status}). ${detail}`.trim());
  }
  return res.json() as Promise<T>;
}

export interface VepResult {
  consequence: string; // e.g. missense_variant
  uniprot: string; // canonical UniProt accession, e.g. P04637
  proteinPos: number;
  aminoAcids: string; // e.g. R/H
  alphaMissense?: { score: number; cls: string };
  clinvar: string[]; // e.g. ['pathogenic', 'likely_pathogenic']
  rsid?: string;
}

/** Ensembl VEP: what does this change do, which protein is it on, and what do AlphaMissense and ClinVar say? */
export async function fetchVep(v: ProteinChange, fetchImpl: Fetch = fetch): Promise<VepResult> {
  const url = `https://rest.ensembl.org/vep/human/hgvs/${encodeURIComponent(v.hgvs)}` +
    '?content-type=application/json&canonical=1&uniprot=1&AlphaMissense=1';
  const data = await getJson<any[]>(url, 'Ensembl VEP', fetchImpl);
  const hit = data[0];
  const tc = (hit.transcript_consequences ?? []).find((t: any) => t.canonical === 1)
    ?? hit.transcript_consequences?.[0];
  if (!tc) throw new Error('Ensembl found no protein-coding effect for this change.');
  const uniprot = (tc.swissprot?.[0] ?? tc.uniprot_isoform?.[0] ?? '').split(/[.-]/)[0];
  if (!uniprot) throw new Error('Ensembl did not link this gene to a reviewed UniProt protein.');

  // ClinVar verdicts come along as "colocated variants"; keep the ones for our exact DNA letter.
  // VEP gives our allele on the gene's own strand, but ClinVar alleles are on the genome's forward
  // strand, so for genes read "backwards" (strand -1) we flip the letter (A<->T, C<->G).
  const flip: Record<string, string> = { A: 'T', T: 'A', C: 'G', G: 'C' };
  const allele = tc.strand === -1
    ? String(tc.variant_allele).split('').reverse().map(b => flip[b] ?? b).join('')
    : tc.variant_allele;
  const clinvar = new Set<string>();
  let rsid: string | undefined;
  for (const cv of hit.colocated_variants ?? []) {
    if (!cv.clin_sig_allele) continue;
    rsid = rsid ?? cv.id;
    for (const part of String(cv.clin_sig_allele).split(';')) {
      const [a, sig] = part.split(':');
      if (a === allele && sig) sig.split('/').forEach(s => clinvar.add(s));
    }
  }

  return {
    consequence: tc.consequence_terms?.[0] ?? hit.most_severe_consequence,
    uniprot,
    proteinPos: tc.protein_start,
    aminoAcids: tc.amino_acids,
    alphaMissense: tc.alphamissense
      ? { score: tc.alphamissense.am_pathogenicity, cls: tc.alphamissense.am_class }
      : undefined,
    clinvar: [...clinvar],
    rsid,
  };
}

export interface AlphaFoldEntry {
  cifUrl: string;
  sequence: string;
  sequenceStart: number;
  description: string;
  globalPlddt: number;
}

/** AlphaFold DB: where is the predicted 3D model for this protein? */
export async function fetchAlphaFold(uniprot: string, fetchImpl: Fetch = fetch): Promise<AlphaFoldEntry> {
  const data = await getJson<any[]>(`https://alphafold.ebi.ac.uk/api/prediction/${uniprot}`, 'AlphaFold DB', fetchImpl);
  const e = data.find(d => d.uniprotAccession === uniprot) ?? data[0];
  return {
    cifUrl: e.bcifUrl ?? e.cifUrl,
    sequence: e.sequence,
    sequenceStart: e.sequenceStart ?? 1,
    description: e.uniprotDescription,
    globalPlddt: e.globalMetricValue,
  };
}

export interface Feature { type: string; start: number; end: number; description: string }

const FEATURE_FIELDS = ['ft_domain', 'ft_dna_bind', 'ft_act_site', 'ft_binding', 'ft_site',
  'ft_zn_fing', 'ft_motif', 'ft_region'].join(',');

/** UniProt: which parts of the protein are known to matter? */
export async function fetchFeatures(
  uniprot: string, fetchImpl: Fetch = fetch,
): Promise<{ functionText?: string; proteinName?: string; features: Feature[] }> {
  const data = await getJson<any>(
    `https://rest.uniprot.org/uniprotkb/${uniprot}.json?fields=${FEATURE_FIELDS},cc_function,protein_name`, 'UniProt', fetchImpl);
  const features: Feature[] = (data.features ?? []).map((f: any) => ({
    type: f.type, start: f.location.start.value, end: f.location.end.value, description: f.description ?? '',
  }));
  const fn = (data.comments ?? []).find((c: any) => c.commentType === 'FUNCTION');
  return {
    functionText: fn?.texts?.[0]?.value,
    proteinName: data.proteinDescription?.recommendedName?.fullName?.value,
    features,
  };
}
