import { describe, expect, it } from 'vitest';
import { GALLERY, findGalleryEntry, heroEntry, numberingNote } from './gallery';
import { parseVariant } from './parse';

describe('gallery', () => {
  it('has the sickle cell hero as its first entry', () => {
    expect(GALLERY[0].id).toBe('hbb-sickle');
    expect(heroEntry().id).toBe('hbb-sickle');
  });

  it('every entry parses into a valid protein change', () => {
    for (const e of GALLERY) expect(() => parseVariant(e.query)).not.toThrow();
  });
});

describe('the sickle cell hero', () => {
  const hero = heroEntry();

  it('queries Ensembl with the numbering that works (Glu7Val, not Glu6Val)', () => {
    // Research #4: HBB:p.Glu6Val returns HTTP 400; residue 6 is Pro.
    expect(parseVariant(hero.query).hgvs).toBe('HBB:p.Glu7Val');
  });

  it('shows people the historical name', () => {
    expect(hero.title).toBe('Sickle cell');
    expect(hero.displayLabel).toBe('HBB p.Glu6Val');
  });

  it('carries its dbSNP id', () => {
    expect(hero.rsid).toBe('rs334');
  });

  it('states both numberings so the off-by-one is explicit', () => {
    const note = numberingNote(hero);
    expect(note).toContain('Glu6Val');
    expect(note).toContain('Glu7Val');
  });
});

describe('findGalleryEntry', () => {
  it('finds the hero by its own query', () => {
    expect(findGalleryEntry('HBB E7V')?.id).toBe('hbb-sickle');
  });

  it('finds the hero by the historical numbering people actually type', () => {
    // "HBB E6V" would 400 at Ensembl; it must land on the hero instead.
    expect(findGalleryEntry('HBB E6V')?.id).toBe('hbb-sickle');
  });

  it('ignores case and extra whitespace', () => {
    expect(findGalleryEntry('  hbb e6v  ')?.id).toBe('hbb-sickle');
  });

  it('accepts three-letter notation', () => {
    expect(findGalleryEntry('HBB p.Glu6Val')?.id).toBe('hbb-sickle');
  });

  it('returns undefined for a variant it does not curate', () => {
    expect(findGalleryEntry('BRCA1 C61G')).toBeUndefined();
  });
});
