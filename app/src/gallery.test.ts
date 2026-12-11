import { describe, expect, it } from 'vitest';
import { GALLERY, beatsFor, findGalleryEntry, heroEntry, morphOnlyNote, numberingNote, zoomsToCell } from './gallery';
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

describe('Story vs Morph entries (#22)', () => {
  const kras = () => GALLERY.find(e => e.id === 'kras-g12v')!;

  it('only sickle cell is the Story', () => {
    expect(GALLERY.filter(e => e.kind === 'story').map(e => e.id)).toEqual(['hbb-sickle']);
  });

  it('only a Story zooms past the molecule', () => {
    expect(zoomsToCell(heroEntry())).toBe(true);
    expect(zoomsToCell(kras())).toBe(false);
  });

  it('every entry with structures is a Story or a Morph entry', () => {
    for (const e of GALLERY.filter(e => e.structures)) expect(['story', 'morph']).toContain(e.kind);
  });

  it('a Morph entry says on screen that the zoom is sickle-cell only', () => {
    expect(morphOnlyNote(kras())).toMatch(/sickle cell/i);
    expect(morphOnlyNote(kras())).toMatch(/no cell/i);
    expect(morphOnlyNote(heroEntry())).toBe('');
  });

  it('every entry with a morph has its own beat captions', () => {
    for (const e of GALLERY.filter(e => e.structures)) expect(beatsFor(e).length).toBeGreaterThan(0);
  });

  it("a Morph entry's captions never borrow the sickle cell story", () => {
    const text = beatsFor(kras()).map(b => b.caption).join(' ');
    expect(text).not.toMatch(/haemoglobin|fibre|red blood cell|glutamate/i);
    expect(text).toMatch(/glycine/i);
    expect(text).toMatch(/valine/i);
  });
});

describe('KRAS G12V, the first Morph entry', () => {
  const kras = () => GALLERY.find(e => e.id === 'kras-g12v');

  it('is in the gallery, right after the hero', () => {
    expect(GALLERY[1].id).toBe('kras-g12v');
  });

  it('queries Ensembl as KRAS:p.Gly12Val (no off-by-one for KRAS)', () => {
    expect(parseVariant(kras()!.query).hgvs).toBe('KRAS:p.Gly12Val');
    expect(kras()!.historicalPos).toBeUndefined();
  });

  it('shows the literature label and carries its dbSNP id', () => {
    expect(kras()!.displayLabel).toBe('KRAS p.Gly12Val');
    expect(kras()!.rsid).toBe('rs121913529');
  });

  it('points at the pre-computed G12V morph', () => {
    expect(kras()!.structures).toEqual({
      wt: '../structures/AF-P01116-F1-wt.pdb',
      mutant: '../structures/AF-P01116-F1-G12V.pdb',
      morph: '../structures/AF-P01116-F1-G12V-morph.pdb',
      frames: 9,
    });
  });

  it('is found by the spellings a learner types', () => {
    expect(findGalleryEntry('KRAS G12V')?.id).toBe('kras-g12v');
    expect(findGalleryEntry('kras p.gly12val')?.id).toBe('kras-g12v');
  });
});
