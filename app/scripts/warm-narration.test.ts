import { describe, expect, it } from 'vitest';
import { GALLERY } from '../src/gallery';
// @ts-expect-error plain .mjs script, no type declarations
import { IDS } from './warm-narration.mjs';

describe('warm-narration script', () => {
  it('warms exactly the gallery', () => {
    expect(IDS).toEqual(GALLERY.map(e => e.id));
  });
});
