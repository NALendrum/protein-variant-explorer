// The Worker: serves the built site, and owns the metered `/api/*` surface.
//
// Static assets are handled by Cloudflare before this code runs (see the
// `assets` block in wrangler.jsonc), so `fetch` only sees requests that did
// not match a file. Anything outside `/api/` is handed back to the assets
// binding, which keeps the single-page app working.
//
// `/api/*` is origin-locked: it will eventually spend a Workers AI quota
// (ADR 0003), and an open wildcard would let any site on the internet spend
// it for us.

import { fetchFeatures, fetchVep } from '../src/api';
import { placeOnProtein } from '../src/explain';
import { narrationFacts } from '../src/facts';
import type { GalleryEntry } from '../src/gallery';
import { parseVariant } from '../src/parse';
import { corsHeaders, isAllowedOrigin } from './cors';
import { type KvStore, narrate, workersAiModel } from './narration';

export interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  AI: { run(model: string, input: unknown): Promise<unknown> };
  NARRATION: KvStore;
}

/** The same facts the page shows, fetched from the same public services. */
async function loadFacts(entry: GalleryEntry) {
  const v = parseVariant(entry.query);
  const vep = await fetchVep(v);
  // UniProt, not AlphaFold DB, for the protein's name: AlphaFold DB answers
  // 403 to requests from a Worker.
  const uni = await fetchFeatures(vep.uniprot);
  return narrationFacts(entry, v, vep, uni.proteinName ?? v.gene, placeOnProtein(v.pos, uni.features));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    const origin = request.headers.get('Origin');
    const cors = corsHeaders(origin);

    // Preflight. An unlisted origin gets no allow header, so the browser
    // blocks the real request before it is ever sent.
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: isAllowedOrigin(origin) ? 204 : 403, headers: cors });
    }

    // A browser honours CORS, but a script does not: check on the server too,
    // or the quota is protected only against well-behaved callers.
    if (!isAllowedOrigin(origin)) {
      return new Response(JSON.stringify({ error: 'This API is not open to other sites.' }), {
        status: 403,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });

    if (url.pathname === '/api/narration') {
      // POST, because browsers send Origin on a same-origin POST but not on a GET.
      if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405);
      const result = await narrate(url.searchParams.get('v') ?? '', {
        model: workersAiModel(env.AI),
        kv: env.NARRATION,
        loadFacts,
      });
      return json(result, result.status === 'unknown-variant' ? 404 : 200);
    }

    return json({ error: 'Not found' }, 404);
  },
};
