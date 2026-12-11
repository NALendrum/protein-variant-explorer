import { describe, expect, it } from 'vitest';
import { GALLERY } from './gallery';

/**
 * The tool lives at /explore/ (CONTEXT decision 22). A structure path that
 * forgets that resolves to /explore/structures/... and 404s, which surfaced
 * as Mol*'s opaque "Invalid data cell".
 */
describe('gallery structure paths', () => {
  const withStructures = GALLERY.filter(e => e.structures);

  it('has at least one entry with pre-computed structures', () => {
    expect(withStructures.length).toBeGreaterThan(0);
  });

  it('resolves out of /explore/ to the shared structures folder', () => {
    for (const e of withStructures) {
      for (const p of Object.values(e.structures!)) {
        if (typeof p !== 'string') continue;
        expect(p.startsWith('../structures/')).toBe(true);
      }
    }
  });

  it('resolves to a top-level /structures/ URL from the tool page', () => {
    for (const e of withStructures) {
      const url = new URL(e.structures!.morph, 'https://example.test/explore/');
      expect(url.pathname).toBe(`/structures/${e.structures!.morph.split('/').pop()}`);
    }
  });
});
