// Ties the code to the Cloudflare deploy config (wrangler.jsonc). Every other
// test exercises behaviour with fakes; nothing catches config drift that would
// pass locally yet break the real Workers build/deploy:
//   - the Worker renamed, so its own site origin no longer matches cors.ts
//   - a binding (AI / KV / ASSETS) dropped that the Worker reads at runtime
//   - the KV namespace id left as a placeholder
//   - the assets directory pointing somewhere `vite build` does not write
// These are read-only assertions over committed config, so they run in CI as a
// regression fence (new test file; no source change — no TDD red needed).
//
// Config is read with Vite's `?raw` import (typed by vite/client) rather than
// node:fs, because this tsconfig does not pull in @types/node.

import { describe, expect, it } from 'vitest';
import { ALLOWED_ORIGINS } from './cors';
import type { Env } from './index';
import wranglerRaw from '../wrangler.jsonc?raw';

/** Strip // line comments outside strings so JSON.parse can read a .jsonc file. */
function parseJsonc(text: string): unknown {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === '\\') { out += text[++i] ?? ''; continue; }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; continue; }
    out += ch;
  }
  return JSON.parse(out);
}

const wrangler = parseJsonc(wranglerRaw) as {
  name: string;
  main: string;
  compatibility_date: string;
  assets?: { directory?: string; binding?: string };
  ai?: { binding?: string };
  kv_namespaces?: { binding: string; id: string }[];
};

describe('wrangler.jsonc deploy config', () => {
  it('names the Worker and points main at the Worker entry', () => {
    // index.ts imported above resolves, so this just pins main to it.
    expect(wrangler.name).toBe('protein-variant-explorer');
    expect(wrangler.main).toBe('worker/index.ts');
  });

  it('serves the built site from ./dist (where `vite build` writes)', () => {
    expect(wrangler.assets?.directory).toBe('./dist');
    expect(wrangler.assets?.binding).toBe('ASSETS');
  });

  it('declares every binding the Worker reads from Env', () => {
    // Keep wrangler.jsonc and the Env interface in step: a binding the code
    // reads but the config omits is undefined at the edge, not a build error.
    const bindings = new Set<string>([
      wrangler.assets?.binding ?? '',
      wrangler.ai?.binding ?? '',
      ...(wrangler.kv_namespaces ?? []).map(n => n.binding),
    ]);
    for (const key of ['ASSETS', 'AI', 'NARRATION'] satisfies (keyof Env)[]) {
      expect(bindings).toContain(key);
    }
  });

  it('binds a real KV namespace, not a placeholder id', () => {
    const narration = (wrangler.kv_namespaces ?? []).find(n => n.binding === 'NARRATION');
    expect(narration).toBeDefined();
    // A Cloudflare KV id is 32 lowercase hex characters; a placeholder is not.
    expect(narration?.id).toMatch(/^[0-9a-f]{32}$/);
  });

  it('pins a sane compatibility_date', () => {
    expect(wrangler.compatibility_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(Date.parse(wrangler.compatibility_date))).toBe(false);
  });

  it('keeps cors.ts production origin in step with the Worker name', () => {
    // The deployed site is https://<name>.<account>.workers.dev and calls its
    // own /api/ with that Origin. If the Worker is renamed without updating
    // ALLOWED_ORIGINS, the live app's same-origin POST gets a 403 from itself.
    const prod = ALLOWED_ORIGINS.filter(o => o.endsWith('.workers.dev'));
    expect(prod).toHaveLength(1);
    expect(prod[0]).toBe(`https://${wrangler.name}.nic-lendrum.workers.dev`);
  });
});
