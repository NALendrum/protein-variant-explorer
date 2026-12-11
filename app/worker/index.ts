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

import { corsHeaders, isAllowedOrigin } from './cors';

export interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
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

    // The narration endpoint itself lands here next (ADR 0003): fact-grounded,
    // labelled, cached per variant.
    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  },
};
