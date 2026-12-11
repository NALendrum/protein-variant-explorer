// Who may call this Worker's API.
//
// Public read-only data services (RCSB, Ensembl, UniProt, AlphaFold) answer
// `Access-Control-Allow-Origin: *`, and that is correct for them: the data is
// public and anonymous, so a wildcard gives away nothing a plain URL does not.
//
// Our `/api/*` is different. It spends a metered Workers AI quota, so an open
// wildcard would let any site on the internet run inference on our account.
// We therefore match the Origin against an explicit list and echo back only
// that exact origin, never `*`.

export const ALLOWED_ORIGINS: readonly string[] = [
  'https://protein-variant-explorer.nic-lendrum.workers.dev',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

/**
 * Exact-match only. Substring or `endsWith` checks are the classic hole here:
 * `https://our-site.example.evil.com` ends with nothing useful, but it does
 * *contain* our origin, and a sloppy check would wave it through.
 */
export function isAllowedOrigin(origin: string | null | undefined): boolean {
  if (!origin) return false;
  return ALLOWED_ORIGINS.includes(origin);
}

export function corsHeaders(origin: string | null | undefined): Record<string, string> {
  // `Vary: Origin` always, so a shared cache can never hand one site the
  // response that was authorised for another.
  const headers: Record<string, string> = { Vary: 'Origin' };
  if (isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin as string;
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return headers;
}
