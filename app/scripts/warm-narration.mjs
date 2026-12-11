// Warms the narration cache for every gallery entry, so visitors never wait
// on inference (#28). Run after a deploy, or after changing the model:
//
//   node scripts/warm-narration.mjs [https://protein-variant-explorer.nic-lendrum.workers.dev]
//
// It sends the site's own Origin: the Worker's server-side origin check is
// about stopping other sites' browsers, and this is us. Each id costs at most
// one model call (~23 neurons); cached ids cost none.

import { pathToFileURL } from 'node:url';

/** Kept equal to GALLERY's ids by scripts/warm-narration.test.ts. */
export const IDS = ['hbb-sickle', 'kras-g12v', 'hbb-hbc', 'tp53-r175h', 'braf-v600e'];

const SITE = 'https://protein-variant-explorer.nic-lendrum.workers.dev';

async function main(base = SITE) {
  let failed = 0;
  for (const id of IDS) {
    const res = await fetch(`${base}/api/narration?v=${id}`, { method: 'POST', headers: { Origin: SITE } });
    const body = await res.json().catch(() => ({}));
    const line = body.status === 'ok'
      ? `ok (${body.cached ? 'cached' : 'generated'})`
      : `${body.status ?? res.status} ${body.reason ?? ''} ${body.claims ? `flagged: ${body.claims.join(', ')}` : ''}`;
    if (body.status !== 'ok') failed++;
    console.log(`${id.padEnd(12)} ${line}`);
  }
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
