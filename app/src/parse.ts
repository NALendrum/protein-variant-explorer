// Turns what a learner types ("TP53 R175H", "TP53 p.Arg175His", "HBB E7V")
// into a structured protein change.

export const AA3: Record<string, string> = {
  A: 'Ala', R: 'Arg', N: 'Asn', D: 'Asp', C: 'Cys', Q: 'Gln', E: 'Glu', G: 'Gly',
  H: 'His', I: 'Ile', L: 'Leu', K: 'Lys', M: 'Met', F: 'Phe', P: 'Pro', S: 'Ser',
  T: 'Thr', W: 'Trp', Y: 'Tyr', V: 'Val', '*': 'Ter',
};

export const AA_NAME: Record<string, string> = {
  A: 'alanine', R: 'arginine', N: 'asparagine', D: 'aspartate', C: 'cysteine',
  Q: 'glutamine', E: 'glutamate', G: 'glycine', H: 'histidine', I: 'isoleucine',
  L: 'leucine', K: 'lysine', M: 'methionine', F: 'phenylalanine', P: 'proline',
  S: 'serine', T: 'threonine', W: 'tryptophan', Y: 'tyrosine', V: 'valine', '*': 'a stop signal',
};

const AA1 = Object.fromEntries(Object.entries(AA3).map(([one, three]) => [three.toUpperCase(), one]));

export interface ProteinChange {
  gene: string;
  ref: string; // one-letter code
  pos: number;
  alt: string; // one-letter code, '*' for stop
  hgvs: string; // e.g. TP53:p.Arg175His, for Ensembl VEP
  label: string; // e.g. R175H
}

function toOne(aa: string): string | undefined {
  const up = aa.toUpperCase();
  if (up.length === 1) return AA3[up] ? up : undefined;
  if (up === 'X' || up === 'STOP') return '*';
  return AA1[up];
}

export function parseVariant(input: string): ProteinChange {
  const m = input.trim().match(/^([A-Za-z0-9-]+)[\s:]+(?:p\.)?\(?([A-Za-z]{1,3})(\d+)([A-Za-z]{1,3}|\*)\)?$/);
  if (!m) {
    throw new Error('Try the form GENE CHANGE, for example "TP53 R175H" or "TP53 p.Arg175His".');
  }
  const [, geneRaw, refRaw, posRaw, altRaw] = m;
  const ref = toOne(refRaw);
  const alt = toOne(altRaw);
  if (!ref || !alt) throw new Error(`I couldn't read "${refRaw}" or "${altRaw}" as an amino acid.`);
  const gene = geneRaw.toUpperCase();
  const pos = Number(posRaw);
  return {
    gene, ref, pos, alt,
    hgvs: `${gene}:p.${AA3[ref]}${pos}${AA3[alt]}`,
    label: `${ref}${pos}${alt === '*' ? '*' : alt}`,
  };
}
