# ADR 0003: Three-tier runtime (client / Cloudflare Worker / Supabase)

Date: 2026-12-09
Status: Accepted (extends ADR 0001)

## Context
ADR 0001 chose a browser-only static app calling public APIs directly, and explicitly left the door open to "a small backend later" for caching, keys, or heavier analysis. Three later decisions walk through that door: AI narration needs an inference key kept off the client (decision 10 / ADR 0002); the animated morph needs pre-computed mutant structures stored somewhere (decision 11); and the hosting target is now Supabase + Cloudflare Workers (decision 8). We need to state, once, which job runs where, before the responsibilities smear across layers.

## Decision
Three tiers with clear ownership:

- **Client (browser, Vite + TypeScript):** Mol* rendering, the wild-type → mutant morph animation, variant parsing, and all UI. No secrets live here.
- **Cloudflare Worker (edge):** proxies the public APIs (Ensembl VEP, UniProt, AlphaFold DB) so keys stay server-side and we can add caching and smooth over CORS / rate limits; runs the AI narration inference call.
- **Supabase (data):** caches fetched API facts and generated narration keyed by variant; a storage bucket holds the pre-computed gallery mutant structures; a table holds the curated gallery list. The existing offline Python pre-compute script writes here.

## Consequences
- Secrets (inference key, any future API keys) never reach the browser.
- Repeat views are instant and cheap: facts and narration are cached per variant; gallery structures are served from storage, not recomputed.
- The app is no longer purely static — there is now an edge function and a database to deploy and keep healthy. This is a deliberate, bounded cost accepted for the AI and pre-compute features; a plain variant with no narration still works if the Worker is cold (the client can fall back to the template explanation from decision 4's machinery, which still exists).
- Free search remains fully functional without any pre-computed data via the schematic swap (decision 11), so the Supabase tier is an accelerator, not a hard dependency for the long tail.

## Amendment (2026-12-11)
For v1 of AI narration, the per-variant narration cache lives in **Cloudflare Workers KV**, not Supabase: no Supabase project exists yet, and KV is one binding on the Worker that already exists, so there is no second service to keep healthy. Narration is generated for gallery variants only. Supabase remains the intended home for the gallery structures, the gallery table and a fact cache, and returns when those move out of the static `public/` folder. The three-tier split itself is unchanged.
