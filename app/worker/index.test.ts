import { describe, expect, it, vi } from 'vitest';
import worker, { type Env } from './index';

const SITE = 'https://protein-variant-explorer.nic-lendrum.workers.dev';

function env() {
  const run = vi.fn(async () => ({ response: 'unused' }));
  const e: Env = {
    ASSETS: { fetch: async () => new Response('asset') },
    AI: { run },
    NARRATION: { get: async () => null, put: async () => {} },
  };
  return { e, run };
}
const req = (path: string, init: RequestInit & { origin?: string } = {}) =>
  new Request(`${SITE}${path}`, { ...init, headers: { ...(init.origin ? { Origin: init.origin } : {}) } });

describe('/api/narration routing (#28)', () => {
  it('refuses another origin before any inference', async () => {
    const { e, run } = env();
    const res = await worker.fetch(req('/api/narration?v=hbb-sickle', { method: 'POST', origin: 'https://evil.example' }), e);
    expect(res.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses a request with no origin at all', async () => {
    const { e, run } = env();
    expect((await worker.fetch(req('/api/narration?v=hbb-sickle', { method: 'POST' }), e)).status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });

  it('only answers POST', async () => {
    const { e } = env();
    expect((await worker.fetch(req('/api/narration?v=hbb-sickle', { method: 'GET', origin: SITE }), e)).status).toBe(405);
  });

  it('404s a variant outside the gallery, with CORS headers for our origin', async () => {
    const { e, run } = env();
    const res = await worker.fetch(req('/api/narration?v=nope', { method: 'POST', origin: SITE }), e);
    expect(res.status).toBe(404);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(SITE);
    expect(run).not.toHaveBeenCalled();
  });

  it('serves a cached narration as JSON', async () => {
    const { e, run } = env();
    e.NARRATION.get = async () => 'Cached words.';
    const res = await worker.fetch(req('/api/narration?v=hbb-sickle', { method: 'POST', origin: SITE }), e);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'ok', narration: 'Cached words.', cached: true });
    expect(run).not.toHaveBeenCalled();
  });

  it('still hands everything outside /api/ to the static assets', async () => {
    const { e } = env();
    expect(await (await worker.fetch(req('/explore/'), e)).text()).toBe('asset');
  });
});
