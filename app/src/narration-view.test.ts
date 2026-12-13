import { describe, expect, it } from 'vitest';
import { fetchNarration, narrationHtml } from './narration-view';

describe('narrationHtml (#29)', () => {
  it('shows the text with a visible AI-worded tag that is read with it', () => {
    const html = narrationHtml({ status: 'ok', narration: 'Plain words.', model: '@cf/m', cached: true });
    expect(html).toContain('AI-worded');
    expect(html).toContain('Plain words.');
    // The tag sits inside the labelled region, so a screen reader meets it first.
    expect(html).toMatch(/<section[^>]*aria-labelledby="narration-h"[\s\S]*id="narration-h"[\s\S]*AI-worded[\s\S]*Plain words\./);
  });

  it('escapes model output: it is text, never markup', () => {
    const html = narrationHtml({ status: 'ok', narration: '<img src=x onerror=alert(1)> & co', model: 'm', cached: false });
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; co');
  });

  it('says out loud when there is no narration, and that nothing else is missing', () => {
    for (const reason of ['quota', 'guardrail', 'model-error', 'facts-error', 'network'] as const) {
      const html = narrationHtml({ status: 'unavailable', reason });
      expect(html).toMatch(/no AI-worded summary/i);
      expect(html).toMatch(/explanation above is complete/i);
    }
  });

  it('explains a guardrail refusal honestly', () => {
    expect(narrationHtml({ status: 'unavailable', reason: 'guardrail' })).toMatch(/added something the facts don.t say/i);
  });
});

describe('fetchNarration (#29)', () => {
  const ok = { status: 'ok', narration: 'Words.', model: 'm', cached: true };
  const respond = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

  it('POSTs the gallery id to the Worker beside the tool page', async () => {
    let seen: Request | undefined;
    const f = async (input: RequestInfo | URL, init?: RequestInit) => { seen = new Request(input, init); return new Response(JSON.stringify(ok)); };
    expect(await fetchNarration('hbb-sickle', 'https://site.test/explore/?v=x', f)).toEqual(ok);
    expect(seen!.method).toBe('POST');
    expect(seen!.url).toBe('https://site.test/api/narration?v=hbb-sickle');
  });

  it('passes an unavailable answer through', async () => {
    expect(await fetchNarration('x', 'https://s.test/explore/', respond({ status: 'unavailable', reason: 'quota' })))
      .toEqual({ status: 'unavailable', reason: 'quota' });
  });

  it('turns no Worker, a 404 or a broken body into a stated "network" fallback', async () => {
    const base = 'https://s.test/explore/';
    expect(await fetchNarration('x', base, async () => { throw new TypeError('Failed to fetch'); })).toEqual({ status: 'unavailable', reason: 'network' });
    expect(await fetchNarration('x', base, respond({ status: 'unknown-variant' }, 404))).toEqual({ status: 'unavailable', reason: 'network' });
    expect(await fetchNarration('x', base, async () => new Response('<html>'))).toEqual({ status: 'unavailable', reason: 'network' });
  });
});

describe('narrationHtml in a comparison (#34)', () => {
  it('takes an id suffix so two narrations on one page keep unique ids', () => {
    const html = narrationHtml({ status: 'ok', narration: 'W.', model: 'm', cached: true }, '-top');
    expect(html).toContain('aria-labelledby="narration-h-top"');
    expect(html).toContain('id="narration-h-top"');
  });
});
