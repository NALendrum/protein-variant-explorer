import { describe, expect, it } from 'vitest';
import type { Feature } from './api';
import { placeOnProtein } from './explain';

// UniProt P01116 as fetched 2026-12-11: three undescribed binding sites just after G12.
const KRAS: Feature[] = [
  { type: 'Binding site', start: 13, end: 13, description: '' },
  { type: 'Binding site', start: 14, end: 14, description: '' },
  { type: 'Binding site', start: 15, end: 15, description: '' },
];

describe('placeOnProtein nearby sites (#31)', () => {
  it('merges identical nearby sites into one, spanning their positions', () => {
    expect(placeOnProtein(12, KRAS).nearbySites).toEqual([
      { type: 'Binding site', start: 13, end: 15, description: '' },
    ]);
  });

  it('keeps sites that differ in type or description apart', () => {
    const f: Feature[] = [
      { type: 'Binding site', start: 13, end: 13, description: 'GTP' },
      { type: 'Binding site', start: 14, end: 14, description: 'Mg(2+)' },
      { type: 'Active site', start: 12, end: 12, description: '' },
    ];
    expect(placeOnProtein(12, f).nearbySites).toHaveLength(3);
  });
});
