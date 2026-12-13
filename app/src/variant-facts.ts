// One live fact loader (#32): the page, the Worker's narration and the
// comparison view all fetch a variant's facts the same way, here, so they
// cannot drift apart.

import {
  fetchAlphaFold, fetchFeatures, fetchVep,
  type AlphaFoldEntry, type Feature, type Fetch, type VepResult,
} from './api';
import { placeOnProtein, type Placement } from './explain';
import { narrationFacts, type NarrationFacts } from './facts';
import type { GalleryEntry } from './gallery';
import { parseVariant, type ProteinChange } from './parse';

export interface VariantFactsOptions {
  /** Fetch the AlphaFold DB entry. A Worker passes false: AlphaFold DB answers it 403. */
  alphaFold?: boolean;
  /** Defaults to the global fetch; tests inject a fake. */
  fetch?: Fetch;
  /** Told when the slow part after VEP starts, so the page can say what it is waiting for. */
  onProteinLookup?: (vep: VepResult) => void;
}

export interface VariantFacts {
  variant: ProteinChange;
  vep: VepResult;
  /** UniProt's recommended name, else AlphaFold's description, else the gene. */
  proteinName: string;
  placement: Placement;
  features: Feature[];
  functionText?: string;
  /** Present only when AlphaFold DB was asked. */
  alphaFold?: AlphaFoldEntry;
}

/** VEP says this is not a single-letter swap: there is no swap to place on the protein. */
export class NotMissenseError extends Error {
  constructor(readonly variant: ProteinChange, readonly vep: VepResult) {
    super(`Ensembl classifies ${variant.gene} ${variant.label} as ${vep.consequence.replace(/_/g, ' ')}, not a single-letter swap.`);
    this.name = 'NotMissenseError';
  }
}

const isEntry = (x: GalleryEntry | ProteinChange): x is GalleryEntry => 'query' in x;

/** A gallery entry (by its Ensembl query) or an already-parsed free search. */
export async function fetchVariantFacts(
  input: GalleryEntry | ProteinChange, opts: VariantFactsOptions = {},
): Promise<VariantFacts> {
  // Held in a local and called bare: calling the global fetch as a method of
  // `opts` is an "Illegal invocation" in browsers and Workers.
  const fetchImpl: Fetch = opts.fetch ?? fetch;
  const variant = isEntry(input) ? parseVariant(input.query) : input;
  const vep = await fetchVep(variant, fetchImpl);
  if (vep.consequence !== 'missense_variant') throw new NotMissenseError(variant, vep);

  opts.onProteinLookup?.(vep);
  const [uni, alphaFold] = await Promise.all([
    fetchFeatures(vep.uniprot, fetchImpl),
    opts.alphaFold === false ? Promise.resolve(undefined) : fetchAlphaFold(vep.uniprot, fetchImpl),
  ]);
  return {
    variant,
    vep,
    proteinName: uni.proteinName ?? alphaFold?.description ?? variant.gene,
    placement: placeOnProtein(variant.pos, uni.features),
    features: uni.features,
    functionText: uni.functionText,
    alphaFold,
  };
}

/** The narration model's whole input (ADR 0002), from the same facts the page shows. */
export function variantNarrationFacts(entry: GalleryEntry, facts: VariantFacts): NarrationFacts {
  return narrationFacts(entry, facts.variant, facts.vep, facts.proteinName, facts.placement);
}

export type VariantFactsOutcome = { ok: true; facts: VariantFacts } | { ok: false; error: Error };

/** Loads two variants side by side; one failing does not blank the other (comparison view, #34). */
export async function fetchVariantFactsPair(
  a: GalleryEntry | ProteinChange, b: GalleryEntry | ProteinChange, opts: VariantFactsOptions = {},
): Promise<[VariantFactsOutcome, VariantFactsOutcome]> {
  const settled = await Promise.allSettled([fetchVariantFacts(a, opts), fetchVariantFacts(b, opts)]);
  const outcome = (s: PromiseSettledResult<VariantFacts>): VariantFactsOutcome => s.status === 'fulfilled'
    ? { ok: true, facts: s.value }
    : { ok: false, error: s.reason instanceof Error ? s.reason : new Error(String(s.reason)) };
  return [outcome(settled[0]), outcome(settled[1])];
}
