import { describe, expect, it } from 'vitest';
import {
  chargeChange, chargeVerdict, compareCaption, compareCardHtml, compareHeaderHtml, compareHref,
  comparePartners, readComparePair,
} from './compare';
import { GALLERY } from './gallery';
import { MORPH_BEATS } from './morph';
import type { VariantFacts } from './variant-facts';

const byId = (id: string) => GALLERY.find(e => e.id === id)!;
const sickle = () => byId('hbb-sickle');
const hbc = () => byId('hbb-hbc');

describe('readComparePair: which two changes, and whether they can be compared (#34)', () => {
  it('takes two gallery changes at the same position, top then bottom', () => {
    const r = readComparePair('HBB E7V', 'HBB E7K');
    expect(r.ok && [r.pair.top.id, r.pair.bottom.id]).toEqual(['hbb-sickle', 'hbb-hbc']);
  });

  it('accepts the spellings a learner types (historical numbering, any case)', () => {
    const r = readComparePair('hbb e6v', 'HBB p.Glu6Lys');
    expect(r.ok && r.pair.bottom.id).toBe('hbb-hbc');
  });

  it('says so, instead of rendering, when the positions differ', () => {
    const r = readComparePair('HBB E7V', 'KRAS G12V');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toMatch(/same (building block|position)/i);
  });

  it('refuses a change that is not in the gallery (no pre-computed morph)', () => {
    const r = readComparePair('HBB E7V', 'HBB E7Q');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toContain('HBB E7Q');
    expect(!r.ok && r.message).toMatch(/gallery/i);
  });

  it('refuses a change compared with itself', () => {
    const r = readComparePair('HBB E7V', 'HBB E6V');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toMatch(/same change/i);
  });
});

describe('chargeChange: what a swap does to the charge, from the residues', () => {
  it.each([
    ['E', 'V', 'lost'], ['E', 'K', 'flipped'], ['E', 'D', 'kept'],
    ['V', 'E', 'gained'], ['G', 'V', 'none'], ['R', 'H', 'kept'],
  ] as const)('%s -> %s is %s', (ref, alt, want) => {
    expect(chargeChange(ref, alt)).toBe(want);
  });
});

describe('chargeVerdict', () => {
  const html = chargeVerdict({ top: sickle(), bottom: hbc() });

  it('names the shared starting residue and its charge', () => {
    expect(html).toMatch(/glutamate \(negatively charged\)/);
  });

  it('says sickle cell loses the charge and haemoglobin C flips it', () => {
    expect(html).toMatch(/Sickle cell[^.]*valine \(oily\)[^.]*charge is lost/);
    expect(html).toMatch(/Haemoglobin C[^.]*lysine \(positively charged\)[^.]*charge is flipped/);
  });

  it('makes no claim beyond the residues (no disease, no mechanism)', () => {
    expect(html).not.toMatch(/disease|anaemia|fibre|sickling|stick/i);
  });
});

describe('compareCaption: one slider, both stories', () => {
  it("gives each frame its own entry's caption, labelled by position on screen", () => {
    const c = compareCaption(1, { top: sickle(), bottom: hbc() });
    expect(c).toContain(`Top, Sickle cell: ${MORPH_BEATS[2].caption}`);
    expect(c).toContain('Bottom, Haemoglobin C: Lysine now sits at building block 6');
  });
});

describe('comparePartners and compareHref: the way in from the gallery', () => {
  it('pairs sickle cell and haemoglobin C, both ways', () => {
    expect(comparePartners(sickle()).map(e => e.id)).toEqual(['hbb-hbc']);
    expect(comparePartners(hbc()).map(e => e.id)).toEqual(['hbb-sickle']);
  });

  it('has no partner for a change alone at its position', () => {
    expect(comparePartners(byId('kras-g12v'))).toEqual([]);
  });

  it('links to the tool page with v and vs', () => {
    expect(compareHref(sickle(), hbc())).toBe('?v=HBB%20E7V&vs=HBB%20E7K');
  });
});

describe('compareHeaderHtml', () => {
  it('states the shared position in both numberings when they differ', () => {
    const h = compareHeaderHtml({ top: sickle(), bottom: hbc() });
    expect(h).toContain('Sickle cell');
    expect(h).toContain('Haemoglobin C');
    expect(h).toMatch(/building block 6[^.]*7 in the databases/);
  });

  it('says the cell-scale zoom is not part of the comparison', () => {
    expect(compareHeaderHtml({ top: sickle(), bottom: hbc() })).toMatch(/zoom[^.]*cell[^.]*sickle cell/i);
  });
});

describe('compareCardHtml: one card per change, as in prototype C', () => {
  const facts = {
    variant: { gene: 'HBB', ref: 'E', pos: 7, alt: 'V', hgvs: 'HBB:p.Glu7Val', label: 'E7V' },
    vep: {
      consequence: 'missense_variant', uniprot: 'P68871', proteinPos: 7, aminoAcids: 'E/V',
      alphaMissense: { score: 0.2234, cls: 'likely_benign' }, clinvar: ['pathogenic', 'protective'], rsid: 'rs334',
    },
    proteinName: 'Hemoglobin subunit beta',
    placement: { nearbySites: [] },
    features: [],
  } as VariantFacts;

  it('labels which frame it belongs to and names the change', () => {
    const html = compareCardHtml(sickle(), 'top', { ok: true, facts });
    expect(html).toMatch(/Top view/);
    expect(html).toContain('Sickle cell');
    expect(html).toContain('HBB p.Glu6Val');
  });

  it('shows the swap with each residue\u2019s character', () => {
    expect(compareCardHtml(sickle(), 'top', { ok: true, facts })).toMatch(/[Gg]lutamate \(negatively charged\) → valine \(oily\)/);
  });

  it('shows the live AlphaMissense and ClinVar values, with the score as a prediction', () => {
    const html = compareCardHtml(sickle(), 'top', { ok: true, facts });
    expect(html).toContain('0.223');
    expect(html).toMatch(/likely benign/);
    expect(html).toMatch(/pathogenic, protective/);
    expect(html).toMatch(/prediction/i);
  });

  it('gives each card its own narration slot and heading ids', () => {
    const top = compareCardHtml(sickle(), 'top', { ok: true, facts });
    const bottom = compareCardHtml(hbc(), 'bottom', { ok: true, facts });
    expect(top).toContain('id="narration-top"');
    expect(bottom).toContain('id="narration-bottom"');
    expect(top).not.toContain('id="narration-bottom"');
  });

  it('says plainly when its facts could not be fetched, and keeps the change it is about', () => {
    const html = compareCardHtml(hbc(), 'bottom', { ok: false, error: new TypeError('Failed to fetch') });
    expect(html).toContain('Haemoglobin C');
    expect(html).toMatch(/couldn.t fetch/i);
    expect(html).not.toContain('narration-bottom');
  });

  it('shows the swap before the facts arrive', () => {
    const html = compareCardHtml(sickle(), 'top', undefined);
    expect(html).toMatch(/valine \(oily\)/);
    expect(html).toMatch(/Fetching/);
  });
});
