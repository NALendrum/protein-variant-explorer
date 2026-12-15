// Guards the `previews` block in wrangler.jsonc. Workers Builds refuses to
// build a non-production branch without it, and `wrangler deploy --dry-run`
// (the local gate) never reads it, so only this test catches:
//   - the block removed, or a binding the Worker reads missing from it
//   - the preview KV id left as Cloudflare's <REPLACE_ME> placeholder
//   - previews pointed at the production KV namespace (shared narration cache)
//
// Config is read with Vite's `?raw` import, as in deploy-config.test.ts.

import { describe, expect, it } from 'vitest';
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

type KvBinding = { binding: string; id: string };

const wrangler = parseJsonc(wranglerRaw) as {
  ai?: { binding?: string };
  kv_namespaces?: KvBinding[];
  previews?: { ai?: { binding?: string }; kv_namespaces?: KvBinding[] };
};

const KV_ID = /^[0-9a-f]{32}$/;
const prodKv = (name: string) => wrangler.kv_namespaces?.find((k) => k.binding === name);
const previewKv = (name: string) => wrangler.previews?.kv_namespaces?.find((k) => k.binding === name);

describe('wrangler.jsonc previews block', () => {
  it('exists, so Workers Builds can build non-production branches', () => {
    expect(wrangler.previews).toBeDefined();
  });

  it('declares the same AI binding as production', () => {
    expect(wrangler.previews?.ai?.binding).toBe(wrangler.ai?.binding);
  });

  it('declares every production KV binding', () => {
    for (const kv of wrangler.kv_namespaces ?? []) {
      expect(previewKv(kv.binding), `preview binding ${kv.binding}`).toBeDefined();
    }
  });

  it('gives NARRATION a real namespace id, not a placeholder', () => {
    expect(previewKv('NARRATION')?.id).toMatch(KV_ID);
  });

  it('keeps previews off the production narration cache', () => {
    expect(previewKv('NARRATION')?.id).not.toBe(prodKv('NARRATION')?.id);
  });
});
