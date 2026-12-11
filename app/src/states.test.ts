import { describe, expect, it } from 'vitest';
import { emptyStateHtml, friendlyError, loadingHtml } from './states';

describe('friendlyError', () => {
  it('turns a parse failure into advice, not jargon', () => {
    const e = friendlyError(new Error('Try the form GENE CHANGE, for example "TP53 R175H".'));
    expect(e.title).toBe('That variant didn\u2019t parse');
    expect(e.hint).toContain('TP53 R175H');
  });

  it('explains a network failure without blaming the user', () => {
    const e = friendlyError(new TypeError('Failed to fetch'));
    expect(e.title).toBe('A data service didn\u2019t answer');
    expect(e.hint.toLowerCase()).toContain('connection');
  });

  it('passes through a service message that is already human', () => {
    const e = friendlyError(new Error('Ensembl VEP could not answer (503).'));
    expect(e.title).toBe('A data service didn\u2019t answer');
    expect(e.hint).toContain('Ensembl VEP could not answer (503).');
  });

  it('keeps the wrong-position message, which is already a lesson', () => {
    const msg = "Position 6 in HBB's main protein isn't glutamate. Check the numbering.";
    const e = friendlyError(new Error(msg));
    expect(e.hint).toContain(msg);
  });

  it('never returns an empty title or hint', () => {
    for (const err of [new Error(''), new Error('x'), new TypeError('weird')]) {
      const e = friendlyError(err);
      expect(e.title.length).toBeGreaterThan(3);
      expect(e.hint.length).toBeGreaterThan(3);
    }
  });
});

describe('loadingHtml', () => {
  it('names the step so the wait reads as progress', () => {
    expect(loadingHtml('Asking Ensembl about HBB E7V\u2026')).toContain('Asking Ensembl');
  });

  it('is marked busy for assistive tech', () => {
    expect(loadingHtml('x')).toContain('aria-busy="true"');
  });
});

describe('emptyStateHtml', () => {
  it('invites a gallery click rather than presenting a blank pane', () => {
    const html = emptyStateHtml();
    expect(html).toContain('gallery');
    expect(html.length).toBeGreaterThan(50);
  });
});
