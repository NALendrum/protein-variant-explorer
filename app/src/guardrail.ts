// ADR 0002's no-new-claim guardrail: a narration may only reword the facts
// it was given. This finds every claim-bearing token in a narration that the
// facts do not contain. Pure, deterministic, offline: no model call, so it
// gates any provider the same way (CONTEXT decision 15).
//
// It is a lexical check, not an understanding of the text. It catches the
// failure modes that matter most to a learner (an invented disease, a changed
// score or position, a swapped residue, a prediction called a measurement)
// and is deliberately strict: a false alarm falls back to the template text,
// a miss puts invented biology on screen. Known limit: a new claim in words
// it has no lexicon or pattern for (e.g. "the insulin pathway") passes.

import { AA3, AA_NAME } from './parse';

export type ClaimKind =
  | 'number' | 'gene' | 'residue' | 'disease' | 'database' | 'standing' | 'verdict';

export interface UnsupportedClaim {
  token: string;
  kind: ClaimKind;
}

const DATABASES = [
  'AlphaMissense', 'AlphaFold', 'ClinVar', 'ClinGen', 'UniProt', 'Ensembl', 'VEP', 'dbSNP',
  'gnomAD', 'COSMIC', 'OMIM', 'HGMD', 'PDB', 'PubMed',
];

/** Plain acronyms that name no gene or protein. Kept short on purpose. */
const NOT_GENES = new Set(['AI']);

const DISEASE_WORDS = [
  'sickle cell', 'cancer', 'cancers', 'tumour', 'tumours', 'tumor', 'tumors', 'syndrome', 'disease',
  'diseases', 'disorder', 'disorders', 'malaria', 'diabetes', 'anaemia', 'anemia', 'leukaemia', 'leukemia',
  'thalassaemia', 'thalassemia',
];
const DISEASE_SUFFIX = /\b[a-z]+(?:aemia|emia|oma|omas|osis|itis|pathy)\b/gi;

/** Words that give a claim the standing of an observation. */
const STANDING_WORDS = [
  'measured', 'measurement', 'measurements', 'measures', 'experimental', 'experimentally', 'proven',
  'proves', 'proved', 'confirmed', 'confirms', 'observed', 'demonstrated', 'demonstrates',
];

/** Longest first, so "likely benign" is read as one verdict, not a bare "benign". */
const VERDICTS = [
  'likely pathogenic', 'likely benign', 'uncertain significance', 'disease-causing', 'pathogenic',
  'benign', 'harmless', 'protective', 'damaging', 'deleterious', 'neutral',
];

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20,
};

/** Every spelling of an amino acid we recognise, mapped to its one-letter code. */
const RESIDUE_NAMES: Record<string, string> = {
  ...Object.fromEntries(Object.entries(AA_NAME).filter(([c]) => c !== '*').map(([c, n]) => [n, c])),
  'glutamic acid': 'E',
  'aspartic acid': 'D',
};
const THREE_TO_ONE: Record<string, string> = Object.fromEntries(
  Object.entries(AA3).filter(([c]) => c !== '*').map(([c, three]) => [three, c]),
);

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (list: string[], flags = 'gi') =>
  new RegExp(`\\b(?:${[...list].sort((a, b) => b.length - a.length).map(esc).join('|')})\\b`, flags);

const CHANGE = /\b(?:p\.)?([A-Z][a-z]{2}|[A-Z])(\d+)([A-Z][a-z]{2}|[A-Z])\b/g;
const GENE = /\b(?:[A-Z][A-Z0-9]+|\d+[A-Z][A-Z0-9]*)\b/g;
const NUMBER = /\b\d+(?:\.\d+)?\b/g;

/** Turns any fact input (an object, an array, a string) into one searchable text. */
function flatten(facts: unknown): string {
  if (facts === null || facts === undefined) return '';
  if (typeof facts === 'string' || typeof facts === 'number' || typeof facts === 'boolean') return String(facts);
  if (Array.isArray(facts)) return facts.map(flatten).join(' \n ');
  if (typeof facts === 'object') {
    return Object.entries(facts as Record<string, unknown>).map(([k, v]) => `${k} ${flatten(v)}`).join(' \n ');
  }
  return '';
}

function code(aa: string): string | undefined {
  return aa.length === 1 ? (AA3[aa] ? aa : undefined) : THREE_TO_ONE[aa];
}

/** Pulls each match out of `text`, blanking it so later passes do not see it again. */
function take(text: { s: string }, re: RegExp): RegExpMatchArray[] {
  const found = [...text.s.matchAll(re)];
  text.s = text.s.replace(re, m => ' '.repeat(m.length));
  return found;
}

interface FactIndex {
  text: string;
  numbers: number[];
  genes: Set<string>;
  residues: Set<string>;
  verdicts: Set<string>;
}

function indexFacts(facts: unknown): FactIndex {
  const raw = flatten(facts).replace(/_/g, ' ');
  const t = { s: raw };
  const residues = new Set<string>();
  for (const m of take(t, CHANGE)) {
    for (const aa of [m[1], m[3]]) { const c = code(aa); if (c) residues.add(c); }
  }
  take(t, words(DATABASES));
  for (const m of raw.matchAll(words(Object.keys(RESIDUE_NAMES)))) residues.add(RESIDUE_NAMES[m[0].toLowerCase()]);
  for (const m of raw.matchAll(words(Object.keys(THREE_TO_ONE), 'g'))) residues.add(THREE_TO_ONE[m[0]]);
  const genes = new Set(take(t, GENE).map(m => m[0].toLowerCase()));
  const verdicts = new Set(take(t, words(VERDICTS)).map(m => m[0].toLowerCase()));
  // Numbers come from the raw text too: "p.Glu7Val" carries a 7.
  const numbers = [...raw.matchAll(NUMBER)].map(m => Number(m[0]));
  return { text: raw.toLowerCase(), numbers, genes, residues, verdicts };
}

/** A narration's number is supported by a fact that equals it, or rounds to it. */
function numberSupported(token: string, facts: number[]): boolean {
  const n = Number(token);
  const dp = token.includes('.') ? token.split('.')[1].length : 0;
  return facts.some(f => f === n || (dp > 0 && Number(f.toFixed(dp)) === n));
}

/**
 * Every claim-bearing token in `narration` that `facts` does not contain, in
 * the order found, each reported once.
 *
 * @param facts the structured facts the narration was generated from (any JSON shape)
 * @param narration the candidate text
 */
export function unsupportedClaims(facts: unknown, narration: string): UnsupportedClaim[] {
  const f = indexFacts(facts);
  const out: UnsupportedClaim[] = [];
  const seen = new Set<string>();
  const flag = (token: string, kind: ClaimKind) => {
    const key = `${kind}:${token.toLowerCase()}`;
    if (!seen.has(key)) { seen.add(key); out.push({ token, kind }); }
  };
  const t = { s: narration };

  // Order matters: each pass blanks what it consumed, so "E6V" is not also
  // read as a gene, and "TP53" does not leak a 53 into the number pass.
  for (const m of take(t, CHANGE)) {
    for (const aa of [m[1], m[3]]) if (!f.residues.has(code(aa) ?? '?')) flag(aa, 'residue');
    if (!numberSupported(m[2], f.numbers)) flag(m[2], 'number');
  }
  for (const m of take(t, words(DATABASES))) {
    if (!f.text.includes(m[0].toLowerCase())) flag(m[0], 'database');
  }
  for (const m of take(t, GENE)) {
    if (!NOT_GENES.has(m[0]) && !f.genes.has(m[0].toLowerCase())) flag(m[0], 'gene');
  }
  for (const m of [...take(t, words(DISEASE_WORDS)), ...take(t, DISEASE_SUFFIX)]) {
    if (!f.text.includes(m[0].toLowerCase())) flag(m[0], 'disease');
  }
  for (const m of take(t, words(Object.keys(RESIDUE_NAMES)))) {
    if (!f.residues.has(RESIDUE_NAMES[m[0].toLowerCase()])) flag(m[0], 'residue');
  }
  // Three-letter codes only when capitalised: "his" is an English word, "His" histidine.
  for (const m of take(t, words(Object.keys(THREE_TO_ONE), 'g'))) {
    if (!f.residues.has(THREE_TO_ONE[m[0]])) flag(m[0], 'residue');
  }
  for (const m of take(t, words(STANDING_WORDS))) {
    if (!f.text.includes(m[0].toLowerCase())) flag(m[0], 'standing');
  }
  for (const m of take(t, words(VERDICTS))) {
    if (!f.verdicts.has(m[0].toLowerCase())) flag(m[0], 'verdict');
  }
  for (const m of take(t, words(Object.keys(NUMBER_WORDS)))) {
    if (!numberSupported(String(NUMBER_WORDS[m[0].toLowerCase()]), f.numbers)) flag(m[0], 'number');
  }
  for (const m of take(t, NUMBER)) {
    if (!numberSupported(m[0], f.numbers)) flag(m[0], 'number');
  }
  return out;
}
